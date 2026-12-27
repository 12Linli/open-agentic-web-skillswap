#!/usr/bin/env node
// SkillSwap Campus - offline evaluation harness.
//
//   node tests/eval.mjs [--out results.json]
//
// Node standard library only; no network, no API key, repeatable. It loads
// the real site-data.js / site-actions.js / runtime/runtime.js in a vm with
// DOM + localStorage shims (confirm() auto-approves) and exercises the demo
// planner, the website tools, and the runtime's intent<->parameter guardrail.
//
// Error-origin classification (important):
//   deterministic_program   - behaviour of this repo's own code. A failure
//                             here is a program bug, full stop.
//   simulated_llm_tool_call - hand-written wrong tool arguments fed through
//                             the guardrail to prove it blocks them. These
//                             are NOT measurements of any real LLM.
//   real_llm                - NOT EVALUATED by this harness: no LLM endpoint
//                             is called, so no LLM error rate is claimed.
//                             See README "Evaluation" for how to add one.
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function freshEnv(opts = {}) {
  const store = new Map();
  const confirms = []; // every confirmation message shown, in order
  let writes = 0;      // localStorage writes to the bookings key
  let failNextWrite = false;
  const window = {
    confirm: (message) => {
      confirms.push(String(message));
      return opts.confirm ? opts.confirm(String(message), api) : true;
    },
  };
  const ctx = vm.createContext({
    window, console,
    localStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => {
        if (k === "skillswap_bookings_v1") {
          writes++;
          if (failNextWrite) { failNextWrite = false; throw new Error("simulated storage failure"); }
        }
        store.set(k, String(v));
      },
    },
    document: { addEventListener() {}, querySelector: () => null },
  });
  for (const f of ["site-data.js", "site-actions.js", "runtime/runtime.js"])
    vm.runInContext(fs.readFileSync(path.join(root, f), "utf8"), ctx, { filename: f });
  const api = {
    window,
    tools: window.SITE_ACTIONS.tools,
    actions: window.SITE_ACTIONS,
    runtime: window.SkillSwapRuntime,
    bookings: () => JSON.parse(store.get("skillswap_bookings_v1") || "[]"),
    // Test-only instrumentation: confirmation log, write counter, fault
    // injection, and direct store edits simulating another tab/actor.
    confirms,
    writes: () => writes,
    resetCounters: () => { confirms.length = 0; writes = 0; },
    failNextWrite: () => { failNextWrite = true; },
    mutateBookings: (fn) => {
      const list = JSON.parse(store.get("skillswap_bookings_v1") || "[]");
      fn(list);
      store.set("skillswap_bookings_v1", JSON.stringify(list));
    },
  };
  return api;
}

const cases = [];
function check(id, category, errorOrigin, description, fn) {
  cases.push({ id, category, error_origin: errorOrigin, description, fn });
}
function expect(cond, detail) {
  if (!cond) throw new Error(detail || "expectation failed");
  return detail;
}
const codeOf = (reply) => (String(reply).match(/SS-[A-Z0-9]{4}/) || [])[0];

// ---------- Deterministic program behaviour ----------
check("demo_sample_query_books_requested_slot", "slot_selection", "deterministic_program",
  "Sample query 'tomorrow 10:00-12:00' books that sub-range, not the listing's first/full slot", async () => {
  const e = freshEnv();
  const reply = await e.runtime.demoReply("Book the group study room B2 for tomorrow 10:00-12:00. I'm Sam Chen.");
  const b = e.bookings();
  expect(b.length === 1 && b[0].slot === "tomorrow 10:00-12:00" && b[0].listing_id === "SP-301",
    `bookings=${JSON.stringify(b)} reply=${reply}`);
  return `booked slot=${b[0].slot} code=${b[0].code}`;
});

check("demo_books_second_offered_slot_when_asked", "slot_selection", "deterministic_program",
  "Asking for Wed (the second offered slot) does not silently book Mon (the first)", async () => {
  const e = freshEnv();
  await e.runtime.demoReply("Book SK-101 on Wed 10:00-12:00. I'm Sam Chen.");
  const b = e.bookings();
  expect(b.length === 1 && b[0].slot === "wed 10:00-12:00", `bookings=${JSON.stringify(b)}`);
  return `booked slot=${b[0].slot}`;
});

check("demo_no_slot_asks_instead_of_defaulting", "slot_selection", "deterministic_program",
  "No slot named -> planner asks, books nothing; follow-up slot completes the pending booking", async () => {
  const e = freshEnv();
  const r1 = await e.runtime.demoReply("Book SK-101. I'm Sam Chen.");
  expect(e.bookings().length === 0 && /which slot/i.test(r1), `r1=${r1} bookings=${JSON.stringify(e.bookings())}`);
  const r2 = await e.runtime.demoReply("Wed 10:00-12:00");
  const b = e.bookings();
  expect(b.length === 1 && b[0].slot === "wed 10:00-12:00" && b[0].name === "Sam Chen", `r2=${r2} bookings=${JSON.stringify(b)}`);
  return "asked first, then booked wed 10:00-12:00 after follow-up";
});

check("multiturn_modify_pending_slot", "multi_turn_modification", "deterministic_program",
  "Pending booking: Mon requested, corrected to Wed, then name supplied -> Wed is booked", async () => {
  const e = freshEnv();
  await e.runtime.demoReply("Book SK-101 on Mon 14:00-16:00.");
  const r2 = await e.runtime.demoReply("Actually Wed 10:00-12:00 instead.");
  expect(/wed 10:00-12:00/.test(r2) && e.bookings().length === 0, `r2=${r2}`);
  await e.runtime.demoReply("I'm Sam Chen.");
  const b = e.bookings();
  expect(b.length === 1 && b[0].slot === "wed 10:00-12:00", `bookings=${JSON.stringify(b)}`);
  return "correction superseded original slot";
});

check("availability_subrange_inside_window", "availability", "deterministic_program",
  "Sub-range inside a daily window is offered; a range spilling past closing is not", async () => {
  const e = freshEnv();
  const inside = e.tools.check_availability({ listing_id: "SP-301", slot: "tomorrow 10:00-12:00" });
  const outside = e.tools.check_availability({ listing_id: "SP-301", slot: "tomorrow 21:00-23:00" });
  expect(inside.offered_slot && inside.available && inside.matched_offered_slot === "daily 08:00-22:00", JSON.stringify(inside));
  expect(!outside.offered_slot && !outside.available, JSON.stringify(outside));
  return "inside=available, 21:00-23:00 not offered";
});

check("place_booking_rejects_unoffered_slot", "pre_booking_recheck", "deterministic_program",
  "place_booking itself rejects slots that were never offered (incl. invalid times)", async () => {
  const e = freshEnv();
  const a = e.tools.place_booking({ listing_id: "SK-101", slot: "Fri 10:00-11:00", name: "Sam Chen" });
  const b = e.tools.place_booking({ listing_id: "SK-101", slot: "Wed 99:00-100:00", name: "Sam Chen" });
  expect(!a.ok && a.reason_code === "slot_not_offered", JSON.stringify(a));
  expect(!b.ok && b.reason_code === "slot_not_offered", JSON.stringify(b));
  expect(e.bookings().length === 0, "no booking should be stored");
  return "both rejected with slot_not_offered, nothing stored";
});

check("place_booking_rejects_double_and_overlap", "pre_booking_recheck", "deterministic_program",
  "Same slot and overlapping sub-range are rejected; adjacent slot is allowed", async () => {
  const e = freshEnv();
  const first = e.tools.place_booking({ listing_id: "SP-301", slot: "tomorrow 10:00-12:00", name: "Sam Chen" });
  const same = e.tools.place_booking({ listing_id: "SP-301", slot: "tomorrow 10:00-12:00", name: "Other Person" });
  const overlap = e.tools.place_booking({ listing_id: "SP-301", slot: "tomorrow 11:00-13:00", name: "Other Person" });
  const adjacent = e.tools.place_booking({ listing_id: "SP-301", slot: "tomorrow 12:00-14:00", name: "Other Person" });
  expect(first.ok, JSON.stringify(first));
  expect(!same.ok && same.reason_code === "slot_already_booked", JSON.stringify(same));
  expect(!overlap.ok && overlap.reason_code === "slot_already_booked", JSON.stringify(overlap));
  expect(adjacent.ok, JSON.stringify(adjacent));
  return "double + overlap rejected, adjacent accepted";
});

check("dynamic_state_change_between_check_and_book", "dynamic_state", "deterministic_program",
  "Availability checked, slot taken by someone else, then booking re-checks and refuses", async () => {
  const e = freshEnv();
  const check1 = e.tools.check_availability({ listing_id: "SK-101", slot: "Wed 10:00-12:00" });
  expect(check1.available, JSON.stringify(check1));
  const other = e.tools.place_booking({ listing_id: "SK-101", slot: "Wed 10:00-12:00", name: "Other Person" });
  expect(other.ok, JSON.stringify(other));
  const stale = e.tools.place_booking({ listing_id: "SK-101", slot: "Wed 10:00-12:00", name: "Sam Chen" });
  expect(!stale.ok && stale.reason_code === "slot_already_booked" &&
    stale.conflicting_booking_code === other.booking.code, JSON.stringify(stale));
  const check2 = e.tools.check_availability({ listing_id: "SK-101", slot: "Wed 10:00-12:00" });
  expect(check2.already_booked && !check2.available, JSON.stringify(check2));
  return "stale check did not lead to a double booking";
});

check("cancel_frees_slot_double_cancel_structured", "cancellation", "deterministic_program",
  "Cancelling frees the slot for rebooking; cancelling twice / unknown code are structured errors", async () => {
  const e = freshEnv();
  const b = e.tools.place_booking({ listing_id: "SK-101", slot: "Wed 10:00-12:00", name: "Sam Chen" }).booking;
  const c1 = e.tools.cancel_booking({ booking_code: b.code });
  expect(c1.ok && c1.booking.status === "cancelled", JSON.stringify(c1));
  const rebook = e.tools.place_booking({ listing_id: "SK-101", slot: "Wed 10:00-12:00", name: "Other Person" });
  expect(rebook.ok, JSON.stringify(rebook));
  const c2 = e.tools.cancel_booking({ booking_code: b.code });
  expect(!c2.ok && c2.reason_code === "already_cancelled", JSON.stringify(c2));
  const unknown = e.tools.cancel_booking({ booking_code: "SS-ZZZZ" });
  expect(!unknown.ok && unknown.reason_code === "booking_not_found", JSON.stringify(unknown));
  return "slot freed and rebooked; double-cancel + unknown code rejected";
});

check("demo_change_booking_moves_slot", "multi_turn_modification", "deterministic_program",
  "Change an existing booking to a new slot: old code cancelled, new code issued", async () => {
  const e = freshEnv();
  const r1 = await e.runtime.demoReply("Book the group study room B2 for tomorrow 10:00-12:00. I'm Sam Chen.");
  const oldCode = codeOf(r1);
  const r2 = await e.runtime.demoReply(`Change my booking ${oldCode} to tomorrow 14:00-16:00.`);
  const newCode = codeOf(r2.replace(oldCode, ""));
  const oldB = e.tools.look_up_booking({ booking_code: oldCode }).booking;
  const newB = e.tools.look_up_booking({ booking_code: newCode }).booking;
  expect(oldB.status === "cancelled" && newB.status === "active" && newB.slot === "tomorrow 14:00-16:00",
    `r2=${r2} old=${JSON.stringify(oldB)} new=${JSON.stringify(newB)}`);
  return `moved ${oldCode} -> ${newCode} at tomorrow 14:00-16:00`;
});

check("demo_change_to_taken_slot_keeps_original", "dynamic_state", "deterministic_program",
  "Moving to an already-booked slot is refused and the original booking stays active", async () => {
  const e = freshEnv();
  const r1 = await e.runtime.demoReply("Book the group study room B2 for tomorrow 10:00-12:00. I'm Sam Chen.");
  const code = codeOf(r1);
  e.tools.place_booking({ listing_id: "SP-301", slot: "tomorrow 14:00-16:00", name: "Other Person" });
  const r2 = await e.runtime.demoReply(`Change my booking ${code} to tomorrow 14:00-16:00.`);
  const orig = e.tools.look_up_booking({ booking_code: code }).booking;
  expect(/unchanged/.test(r2) && orig.status === "active" && orig.slot === "tomorrow 10:00-12:00",
    `r2=${r2} orig=${JSON.stringify(orig)}`);
  return "refused move, original booking intact";
});

// ---------- Atomic reschedule (whole move or original untouched) ----------
function bookedRoom(e, slot = "tomorrow 10:00-12:00", name = "Sam Chen") {
  const r = e.tools.place_booking({ listing_id: "SP-301", slot, name });
  expect(r.ok, JSON.stringify(r));
  e.resetCounters();
  return r.booking;
}

check("reschedule_single_confirm_single_write", "reschedule_atomicity", "deterministic_program",
  "Normal move: one confirmation showing old + new, one storage write, old code cancelled, new code active, same person/listing", async () => {
  const e = freshEnv();
  const old = bookedRoom(e);
  const r = e.actions.rescheduleBooking({ booking_code: old.code, slot: "tomorrow 14:00-16:00",
    text: `Change my booking ${old.code} to tomorrow 14:00-16:00.` });
  expect(r.ok && r.booking.status === "active" && r.booking.slot === "tomorrow 14:00-16:00" &&
    r.booking.code !== old.code && r.booking.name === "Sam Chen" && r.booking.listing_id === "SP-301",
    JSON.stringify(r));
  expect(r.previous_booking.code === old.code && r.previous_booking.status === "cancelled", JSON.stringify(r));
  const stored = e.bookings();
  expect(stored.length === 2 && stored.find(b => b.code === old.code).status === "cancelled" &&
    stored.find(b => b.code === r.booking.code).status === "active", JSON.stringify(stored));
  expect(e.confirms.length === 1 && e.confirms[0].includes(old.code) &&
    e.confirms[0].includes("tomorrow 10:00-12:00") && e.confirms[0].includes("tomorrow 14:00-16:00"),
    `confirms=${JSON.stringify(e.confirms)}`);
  expect(e.writes() === 1, `writes=${e.writes()}`);
  return `moved ${old.code} -> ${r.booking.code}, 1 confirm, 1 write`;
});

check("reschedule_decline_keeps_original", "reschedule_atomicity", "deterministic_program",
  "Declining the single move confirmation writes nothing and keeps the original active (old cancel-then-rebook flow lost it)", async () => {
  const e = freshEnv({ confirm: () => false });
  const old = bookedRoom(e);
  const reply = await e.runtime.demoReply(`Change my booking ${old.code} to tomorrow 14:00-16:00.`);
  const stored = e.bookings();
  expect(/unchanged/.test(reply), `reply=${reply}`);
  expect(stored.length === 1 && stored[0].code === old.code && stored[0].status === "active" &&
    stored[0].slot === "tomorrow 10:00-12:00", JSON.stringify(stored));
  expect(e.confirms.length === 1 && e.writes() === 0, `confirms=${e.confirms.length} writes=${e.writes()}`);
  return "declined once, 0 writes, original active";
});

check("reschedule_write_failure_keeps_original", "reschedule_atomicity", "deterministic_program",
  "Storage write failure: no premature cancel, no false success, original stays active", async () => {
  const e = freshEnv();
  const old = bookedRoom(e);
  e.failNextWrite();
  const r = e.actions.rescheduleBooking({ booking_code: old.code, slot: "tomorrow 14:00-16:00" });
  const stored = e.bookings();
  expect(!r.ok && r.reason_code === "storage_write_failed", JSON.stringify(r));
  expect(stored.length === 1 && stored[0].status === "active" && stored[0].slot === "tomorrow 10:00-12:00",
    JSON.stringify(stored));
  expect(e.writes() === 1, `writes=${e.writes()}`);
  return "write failed once, original intact, failure reported";
});

check("reschedule_original_cancelled_during_confirm", "reschedule_atomicity", "deterministic_program",
  "Original cancelled by someone else during confirmation: move aborts, booking is not restored, nothing new is created", async () => {
  const e = freshEnv({ confirm: (msg, env) => {
    env.mutateBookings(list => { list[0].status = "cancelled"; });
    return true;
  }});
  const old = bookedRoom(e);
  const r = e.actions.rescheduleBooking({ booking_code: old.code, slot: "tomorrow 14:00-16:00" });
  const stored = e.bookings();
  expect(!r.ok && r.reason_code === "booking_changed", JSON.stringify(r));
  expect(stored.length === 1 && stored[0].status === "cancelled", JSON.stringify(stored));
  expect(e.writes() === 0, `writes=${e.writes()}`);
  return "externally cancelled original left cancelled, no resurrection";
});

check("reschedule_target_taken_during_confirm", "reschedule_atomicity", "deterministic_program",
  "Target slot taken by someone else during confirmation: recheck refuses, original stays active", async () => {
  const e = freshEnv({ confirm: (msg, env) => {
    env.mutateBookings(list => list.push({ code: "SS-OTHR", listing_id: "SP-301",
      title: list[0].title, slot: "tomorrow 14:00-16:00", name: "Other Person", status: "active" }));
    return true;
  }});
  const old = bookedRoom(e);
  const r = e.actions.rescheduleBooking({ booking_code: old.code, slot: "tomorrow 14:00-16:00" });
  const stored = e.bookings();
  expect(!r.ok && r.reason_code === "slot_already_booked" && r.conflicting_booking_code === "SS-OTHR",
    JSON.stringify(r));
  expect(stored.find(b => b.code === old.code).status === "active" &&
    stored.filter(b => b.name === "Sam Chen").length === 1, JSON.stringify(stored));
  expect(e.writes() === 0, `writes=${e.writes()}`);
  return "post-confirm recheck caught the new conflict, original intact";
});

check("reschedule_invalid_slot_no_confirm_no_write", "reschedule_atomicity", "deterministic_program",
  "Invalid / un-offered target slots are refused before any confirmation or write", async () => {
  const e = freshEnv();
  const old = bookedRoom(e);
  for (const slot of ["tomorrow 99:00-100:00", "tomorrow 21:00-23:00", "tomorrow"]) {
    const r = e.actions.rescheduleBooking({ booking_code: old.code, slot });
    expect(!r.ok && r.reason_code === "slot_not_offered", `${slot}: ${JSON.stringify(r)}`);
  }
  const stored = e.bookings();
  expect(stored.length === 1 && stored[0].status === "active", JSON.stringify(stored));
  expect(e.confirms.length === 0 && e.writes() === 0, `confirms=${e.confirms.length} writes=${e.writes()}`);
  return "3 invalid targets refused pre-confirm, original intact";
});

check("reschedule_same_slot_idempotent", "reschedule_atomicity", "deterministic_program",
  "Moving to the same normalized slot is an idempotent no-op: same code, no confirmation, no write", async () => {
  const e = freshEnv();
  const old = bookedRoom(e);
  const r = e.actions.rescheduleBooking({ booking_code: old.code, slot: "Tomorrow 10:00-12:00" });
  const stored = e.bookings();
  expect(r.ok && r.unchanged && r.booking.code === old.code && r.booking.status === "active", JSON.stringify(r));
  expect(stored.length === 1 && e.confirms.length === 0 && e.writes() === 0,
    `stored=${JSON.stringify(stored)} confirms=${e.confirms.length} writes=${e.writes()}`);
  return "same slot: unchanged, 0 confirms, 0 writes";
});

check("reschedule_self_overlap_succeeds", "reschedule_atomicity", "deterministic_program",
  "10:00-12:00 -> 11:00-13:00 overlaps only the booking being moved, so it succeeds", async () => {
  const e = freshEnv();
  const old = bookedRoom(e);
  const r = e.actions.rescheduleBooking({ booking_code: old.code, slot: "tomorrow 11:00-13:00" });
  expect(r.ok && r.booking.slot === "tomorrow 11:00-13:00" && r.booking.status === "active", JSON.stringify(r));
  expect(e.bookings().find(b => b.code === old.code).status === "cancelled", JSON.stringify(e.bookings()));
  expect(e.writes() === 1, `writes=${e.writes()}`);
  return "self-overlap excluded only for the moved booking";
});

check("reschedule_other_overlap_fails", "reschedule_atomicity", "deterministic_program",
  "Moving into another active booking's overlap fails; ordinary place_booking still cannot ignore conflicts", async () => {
  const e = freshEnv();
  const old = bookedRoom(e);
  const other = e.tools.place_booking({ listing_id: "SP-301", slot: "tomorrow 14:00-16:00", name: "Other Person" }).booking;
  e.resetCounters();
  const r = e.actions.rescheduleBooking({ booking_code: old.code, slot: "tomorrow 13:00-15:00" });
  expect(!r.ok && r.reason_code === "slot_already_booked" && r.conflicting_booking_code === other.code,
    JSON.stringify(r));
  expect(e.bookings().find(b => b.code === old.code).status === "active", JSON.stringify(e.bookings()));
  expect(e.confirms.length === 0 && e.writes() === 0, `confirms=${e.confirms.length} writes=${e.writes()}`);
  // The conflict exclusion must not leak into the public booking tool.
  const sneaky = e.tools.place_booking({ listing_id: "SP-301", slot: "tomorrow 11:00-13:00",
    name: "Sneaky", excludeCode: old.code, exclude_code: old.code });
  expect(!sneaky.ok && sneaky.reason_code === "slot_already_booked", JSON.stringify(sneaky));
  return "other-booking overlap refused; no public ignore-conflict parameter";
});

check("manifest_and_schemas_still_conform", "conformance", "deterministic_program",
  "Manifest agentTools/effects and function schemas still match the implemented tools", async () => {
  const e = freshEnv();
  const manifest = JSON.parse(fs.readFileSync(path.join(root, "agent-manifest.json"), "utf8"));
  const toolNames = Object.keys(e.tools).sort();
  expect(JSON.stringify([...manifest.actions.agentTools].sort()) === JSON.stringify(toolNames),
    `manifest=${manifest.actions.agentTools} tools=${toolNames}`);
  expect(manifest.actions.effects.place_booking === "irreversible" &&
    manifest.actions.effects.cancel_booking === "irreversible", JSON.stringify(manifest.actions.effects));
  const schemaNames = e.actions.schemas.map((s) => s.function.name).sort();
  expect(JSON.stringify(schemaNames) === JSON.stringify(toolNames.map((n) => "website_" + n)),
    `schemas=${schemaNames}`);
  return `${toolNames.length} tools, manifest + schemas aligned`;
});

// ---------- Simulated LLM tool calls through the guardrail ----------
// Hand-written wrong arguments. Passing means the deterministic guardrail
// blocked a (simulated) model error; it measures nothing about a real LLM.
async function simulatedCall(userText, tool, args) {
  const e = freshEnv();
  e.runtime._state.userTurns.push(userText);
  const out = await e.runtime.callTool(tool, args);
  return { e, out };
}
check("guardrail_blocks_wrong_slot_time", "intent_param_consistency", "simulated_llm_tool_call",
  "Visitor said 10:00-12:00, (simulated) call uses 08:00-22:00 -> refused, nothing booked", async () => {
  const { e, out } = await simulatedCall(
    "Book SP-301 for tomorrow 10:00-12:00. I'm Sam Chen.",
    "website_place_booking", { listing_id: "SP-301", slot: "daily 08:00-22:00", name: "Sam Chen" });
  expect(!out.ok && out.reason_code === "intent_param_mismatch" && e.bookings().length === 0, JSON.stringify(out));
  return `mismatches=${JSON.stringify(out.mismatches)}`;
});
check("guardrail_blocks_wrong_listing_and_name", "intent_param_consistency", "simulated_llm_tool_call",
  "Visitor named SK-101 / Sam Chen, (simulated) call uses SK-102 / someone else -> refused", async () => {
  const { e, out } = await simulatedCall(
    "Book SK-101 on Wed 10:00-12:00. I'm Sam Chen.",
    "website_place_booking", { listing_id: "SK-102", slot: "wed 10:00-12:00", name: "Alex Lee" });
  const fields = (out.mismatches || []).map((m) => m.field);
  expect(!out.ok && fields.includes("listing_id") && fields.includes("name") && e.bookings().length === 0,
    JSON.stringify(out));
  return `mismatch fields=${fields.join(",")}`;
});
check("guardrail_blocks_underspecified_default_slot", "intent_param_consistency", "simulated_llm_tool_call",
  "Visitor named no slot, (simulated) call defaults to the full window -> refused as underspecified", async () => {
  const { e, out } = await simulatedCall(
    "Book SP-301 please. I'm Sam Chen.",
    "website_place_booking", { listing_id: "SP-301", slot: "daily 08:00-22:00", name: "Sam Chen" });
  expect(!out.ok && out.reason_code === "intent_param_mismatch" && e.bookings().length === 0, JSON.stringify(out));
  return `mismatches=${JSON.stringify(out.mismatches)}`;
});
check("guardrail_blocks_wrong_cancel_code", "intent_param_consistency", "simulated_llm_tool_call",
  "Visitor said cancel SS-AB12, (simulated) call cancels SS-XY99 -> refused", async () => {
  const e = freshEnv();
  const b = e.tools.place_booking({ listing_id: "SK-101", slot: "Wed 10:00-12:00", name: "Sam Chen" }).booking;
  e.runtime._state.userTurns.push(`Cancel my booking ${b.code}.`);
  const out = await e.runtime.callTool("website_cancel_booking", { booking_code: "SS-XY99" });
  expect(!out.ok && out.reason_code === "intent_param_mismatch", JSON.stringify(out));
  expect(e.tools.look_up_booking({ booking_code: b.code }).booking.status === "active", "booking must stay active");
  return "wrong-code cancel refused, booking untouched";
});
check("guardrail_allows_faithful_call", "intent_param_consistency", "simulated_llm_tool_call",
  "Control: a (simulated) call that faithfully transcribes intent passes the guardrail and books", async () => {
  const { e, out } = await simulatedCall(
    "Book SP-301 for tomorrow 10:00-12:00. I'm Sam Chen.",
    "website_place_booking", { listing_id: "SP-301", slot: "tomorrow 10:00-12:00", name: "Sam Chen" });
  expect(out.ok && e.bookings().length === 1, JSON.stringify(out));
  return `booked ${out.booking.slot} ${out.booking.code}`;
});

// ---------- Runner: structured JSON to stdout (+ optional --out file) ----------
const results = [];
for (const c of cases) {
  try {
    const detail = await c.fn();
    results.push({ id: c.id, category: c.category, error_origin: c.error_origin,
      description: c.description, status: "pass", detail: String(detail || "") });
  } catch (err) {
    results.push({ id: c.id, category: c.category, error_origin: c.error_origin,
      description: c.description, status: "fail", detail: String(err && err.message || err) });
  }
}
const byOrigin = {};
for (const r of results) {
  byOrigin[r.error_origin] ||= { total: 0, pass: 0, fail: 0 };
  byOrigin[r.error_origin].total++;
  byOrigin[r.error_origin][r.status]++;
}
const report = {
  suite: "skillswap-offline-eval",
  runtime: `node ${process.version}`,
  network_calls: 0,
  summary: {
    total: results.length,
    pass: results.filter((r) => r.status === "pass").length,
    fail: results.filter((r) => r.status === "fail").length,
    by_error_origin: byOrigin,
  },
  llm_evaluation: {
    status: "not_evaluated",
    reason: "No real LLM endpoint was called by this offline harness; simulated tool calls only prove the deterministic guardrail blocks wrong arguments. No LLM error rate is claimed.",
  },
  cases: results,
};
const outIdx = process.argv.indexOf("--out");
if (outIdx !== -1 && process.argv[outIdx + 1])
  fs.writeFileSync(process.argv[outIdx + 1], JSON.stringify(report, null, 2) + "\n");
console.log(JSON.stringify(report, null, 2));
process.exit(report.summary.fail ? 1 : 0);
