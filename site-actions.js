// SkillSwap Campus - website tools the agent network may call.
// Each tool returns { ok, ... } and never invents data: facts come from SITE_DATA.
//
// Slot model (dateless, by design): a slot is "<day> <HH:MM-HH:MM>" or a bare
// day spec such as "weekends". Day specs: mon..sun (full names accepted),
// daily, weekends, mon-fri, tomorrow. A requested sub-range inside an offered
// window is offered (e.g. "tomorrow 10:00-12:00" inside "daily 08:00-22:00").
// "tomorrow" has no known weekday here, so it only matches "daily" windows.
// Overlapping active bookings on day-compatible specs conflict; place_booking
// re-checks availability immediately before writing (never trust an earlier
// check_availability result - state may have changed in between).
(function () {
  const D = window.SITE_DATA;
  const bookingsKey = "skillswap_bookings_v1";
  const load = () => JSON.parse(localStorage.getItem(bookingsKey) || "[]");
  const save = (b) => localStorage.setItem(bookingsKey, JSON.stringify(b));
  const code = () => "SS-" + Math.random().toString(36).slice(2, 6).toUpperCase();

  const DAY_ALIASES = {
    monday: "mon", tuesday: "tue", wednesday: "wed", thursday: "thu",
    friday: "fri", saturday: "sat", sunday: "sun",
    mon: "mon", tue: "tue", tues: "tue", wed: "wed", thu: "thu", thur: "thu",
    thurs: "thu", fri: "fri", sat: "sat", sun: "sun",
    daily: "daily", everyday: "daily", weekends: "weekends", weekend: "weekends",
    "mon-fri": "mon-fri", weekdays: "mon-fri", weekday: "mon-fri",
    tomorrow: "tomorrow"
  };
  const WEEKDAYS = ["mon", "tue", "wed", "thu", "fri"];

  // Parse "<day> HH:MM-HH:MM" / "HH:MM-HH:MM" / "<day>" into parts, or null
  // when the text carries neither a recognisable day nor a valid time range.
  function parseSlot(raw) {
    if (typeof raw !== "string") return null;
    const s = raw.trim().toLowerCase().replace(/[–—]/g, "-").replace(/\s+/g, " ");
    if (!s) return null;
    const time = s.match(/(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})/);
    let start = null, end = null, range = null;
    if (time) {
      start = Number(time[1]) * 60 + Number(time[2]);
      end = Number(time[3]) * 60 + Number(time[4]);
      const valid = Number(time[1]) <= 23 && Number(time[3]) <= 24 &&
        Number(time[2]) <= 59 && Number(time[4]) <= 59 && end > start;
      if (!valid) return null;
      range = `${String(time[1]).padStart(2, "0")}:${time[2]}-${String(time[3]).padStart(2, "0")}:${time[4]}`;
    }
    let day = null;
    for (const token of s.replace(/(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})/, " ").split(/[^a-z-]+/).filter(Boolean)) {
      if (DAY_ALIASES[token]) { day = DAY_ALIASES[token]; break; }
    }
    if (!day && !range) return null;
    return { day, start, end, range, normalized: [day, range].filter(Boolean).join(" ") };
  }

  // Is a booking on `reqDay` covered by an offered window on `offeredDay`?
  function dayCovered(offeredDay, reqDay) {
    if (!offeredDay || !reqDay) return offeredDay === reqDay;
    if (offeredDay === reqDay) return true;
    if (offeredDay === "daily") return true; // includes tomorrow / any weekday
    if (offeredDay === "weekends") return reqDay === "sat" || reqDay === "sun";
    if (offeredDay === "mon-fri") return WEEKDAYS.includes(reqDay);
    return false;
  }

  // Could two bookings (dateless model) fall on the same day? Conservative:
  // "daily"/"tomorrow" are compatible with everything except that tomorrow is
  // not known to be a weekend/weekday, so it only clashes with daily/tomorrow.
  function daysClash(a, b) {
    if (!a || !b) return a === b;
    if (a === b) return true;
    if (a === "daily" || b === "daily") return true;
    if (a === "tomorrow" || b === "tomorrow") return false; // other is a named day; unknown
    if (a === "weekends") return b === "sat" || b === "sun";
    if (b === "weekends") return a === "sat" || a === "sun";
    if (a === "mon-fri") return WEEKDAYS.includes(b);
    if (b === "mon-fri") return WEEKDAYS.includes(a);
    return false;
  }

  // Which offered slot (if any) covers the requested slot?
  function offeredMatch(listing, req) {
    if (!req) return null;
    for (const offeredRaw of listing.slots) {
      const offered = parseSlot(offeredRaw);
      if (!offered) continue;
      if (offered.normalized === req.normalized) return offeredRaw;
      if (!dayCovered(offered.day, req.day)) continue;
      if (offered.range && req.range && req.start >= offered.start && req.end <= offered.end) return offeredRaw;
      if (!offered.range && !req.range) return offeredRaw;
    }
    return null;
  }

  function slotsConflict(aRaw, bRaw) {
    const a = parseSlot(aRaw), b = parseSlot(bRaw);
    if (!a || !b) return String(aRaw).trim().toLowerCase() === String(bRaw).trim().toLowerCase();
    if (!daysClash(a.day, b.day)) return false;
    if (!a.range || !b.range) return true; // a bare day spec blocks that day
    return a.start < b.end && b.start < a.end;
  }

  // `excludeCode` is internal-only (used by rescheduleBooking so a booking
  // being moved does not conflict with itself). It is deliberately not
  // reachable from the public check_availability / place_booking tools:
  // ordinary booking must never ignore an existing conflict.
  function availability(listing, slot, excludeCode = null, bookings = null) {
    const req = parseSlot(slot);
    const matched = slot ? offeredMatch(listing, req) : null;
    const conflict = slot
      ? (bookings || load()).find(b => b.listing_id === listing.id && b.status === "active" &&
          b.code !== excludeCode && slotsConflict(b.slot, slot))
      : null;
    return {
      offered_slot: Boolean(matched),
      matched_offered_slot: matched,
      normalized_slot: req ? req.normalized : null,
      already_booked: Boolean(conflict),
      conflicting_booking_code: conflict ? conflict.code : null,
      available: Boolean(matched) && !conflict
    };
  }

  // ---- Intent <-> parameter consistency (deterministic guardrail) ----
  // Extracts the LATEST explicit listing id / day / time range / name /
  // booking code mentioned in the visitor's own words, so a multi-turn
  // correction ("actually Wed 10:00-12:00 instead") supersedes the earlier
  // mention. A tool call whose arguments disagree with that intent - or a
  // booking attempted when the visitor never named a slot at all - is a
  // mismatch and must not execute silently. This checks transcription
  // fidelity only; it says nothing about any LLM's reasoning quality.
  function extractIntent(text) {
    const t = String(text || "");
    const last = (re, map) => {
      let m, found = null;
      const r = new RegExp(re.source, re.flags.includes("g") ? re.flags : re.flags + "g");
      while ((m = r.exec(t)) !== null) found = map ? map(m) : m[1];
      return found;
    };
    const dayWord = "(monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun|daily|weekends?|weekdays?|tomorrow)";
    return {
      listing_id: last(/\b([A-Z]{2}-\d{3})\b/i, m => m[1].toUpperCase()),
      day: last(new RegExp("\\b" + dayWord + "\\b", "i"), m => DAY_ALIASES[m[1].toLowerCase()]),
      range: last(/(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})/,
        m => `${m[1].padStart(2, "0")}:${m[2]}-${m[3].padStart(2, "0")}:${m[4]}`),
      name: last(/(?:[Ii]'m|[Ii] am|[Mm]y name is)\s+([A-Z][a-z]+(?: [A-Z][a-z]+)?)/),
      booking_code: last(/\b(SS-[A-Z0-9]{4})\b/i, m => m[1].toUpperCase())
    };
  }

  function validateBookingIntent({ text, listing_id, slot, name } = {}) {
    const intent = extractIntent(text);
    const mismatches = [];
    const argSlot = parseSlot(slot);
    if (intent.listing_id && listing_id && intent.listing_id !== String(listing_id).toUpperCase())
      mismatches.push({ field: "listing_id", intent: intent.listing_id, got: listing_id });
    if (!intent.day && !intent.range)
      mismatches.push({ field: "slot", intent: null, got: slot || null, problem: "underspecified_intent: visitor never named a day or time; ask instead of defaulting" });
    if (intent.range && (!argSlot || argSlot.range !== intent.range))
      mismatches.push({ field: "slot_time", intent: intent.range, got: argSlot ? argSlot.range : slot || null });
    if (intent.day && (!argSlot || argSlot.day !== intent.day))
      mismatches.push({ field: "slot_day", intent: intent.day, got: argSlot ? argSlot.day : slot || null });
    if (intent.name && name && intent.name.toLowerCase() !== String(name).trim().toLowerCase())
      mismatches.push({ field: "name", intent: intent.name, got: name });
    return { ok: mismatches.length === 0, intent, mismatches };
  }

  function validateCancelIntent({ text, booking_code } = {}) {
    const intent = extractIntent(text);
    const mismatches = [];
    if (intent.booking_code && booking_code && intent.booking_code !== String(booking_code).toUpperCase())
      mismatches.push({ field: "booking_code", intent: intent.booking_code, got: booking_code });
    return { ok: mismatches.length === 0, intent, mismatches };
  }

  // Reschedule intent: the booking code and the target slot must match the
  // visitor's latest explicit mention (same latest-wins rule as booking).
  function validateRescheduleIntent({ text, booking_code, slot } = {}) {
    const intent = extractIntent(text);
    const mismatches = [];
    const argSlot = parseSlot(slot);
    if (intent.booking_code && booking_code && intent.booking_code !== String(booking_code).toUpperCase())
      mismatches.push({ field: "booking_code", intent: intent.booking_code, got: booking_code });
    if (!intent.day && !intent.range)
      mismatches.push({ field: "slot", intent: null, got: slot || null, problem: "underspecified_intent: visitor never named a new day or time; ask instead of defaulting" });
    if (intent.range && (!argSlot || argSlot.range !== intent.range))
      mismatches.push({ field: "slot_time", intent: intent.range, got: argSlot ? argSlot.range : slot || null });
    if (intent.day && (!argSlot || argSlot.day !== intent.day))
      mismatches.push({ field: "slot_day", intent: intent.day, got: argSlot ? argSlot.day : slot || null });
    return { ok: mismatches.length === 0, intent, mismatches };
  }

  // ---- Atomic reschedule (demo-internal; not a public agent tool) ----
  // Moving a booking must succeed as a whole or leave the original booking
  // untouched. The old demo flow cancelled first and rebooked second, so
  // declining (or failing) the second step lost the booking entirely.
  // Here: validate intent + original + target, ask ONCE with old and new
  // shown together, then re-read the latest stored state, re-check the
  // original is still active and unchanged, re-check availability against
  // current bookings (excluding only the booking being moved), build the
  // full new state in memory, and persist it with a single storage write.
  // Declining, a changed/cancelled original, a newly taken target, or a
  // failed write all leave the stored state exactly as it was; a booking
  // cancelled by someone else meanwhile is never silently restored.
  // Boundary: one localStorage write is not a cross-tab or multi-user
  // database transaction - two tabs racing can still overwrite each other.
  function rescheduleBooking({ booking_code, slot, text, confirm } = {}) {
    if (text !== undefined && text !== null && String(text).trim()) {
      const v = validateRescheduleIntent({ text, booking_code, slot });
      if (!v.ok) return { ok: false, reason_code: "intent_param_mismatch", mismatches: v.mismatches,
        reason: "Refused: the reschedule arguments do not match the visitor's stated intent. Ask the visitor instead of substituting another booking or slot." };
    }
    const before = load();
    const original = before.find(b => b.code === booking_code);
    if (!original) return { ok: false, reason_code: "booking_not_found", reason: `No booking with code ${booking_code}.` };
    if (original.status === "cancelled")
      return { ok: false, reason_code: "already_cancelled", reason: `Booking ${booking_code} is already cancelled.`, booking: original };
    const listing = D.listings.find(x => x.id === original.listing_id);
    if (!listing) return { ok: false, reason_code: "listing_not_found", reason: `No listing with id ${original.listing_id}.`, booking: original };
    const req = parseSlot(slot);
    if (!req || !req.range)
      return { ok: false, reason_code: "slot_not_offered", reason: `"${slot}" is not a valid slot for ${listing.title}. Offered: ${listing.slots.join(", ")}.`, booking: original, slots: listing.slots };
    // Idempotent no-op: moving to the slot it already has changes nothing.
    if (req.normalized === original.slot)
      return { ok: true, unchanged: true, booking: original, previous_booking: original,
        reason: `Booking ${original.code} is already at "${original.slot}"; nothing changed.` };
    const pre = availability(listing, slot, original.code, before);
    if (!pre.offered_slot)
      return { ok: false, reason_code: "slot_not_offered", reason: `"${slot}" is not an offered slot for ${listing.title}. Offered: ${listing.slots.join(", ")}.`, booking: original, slots: listing.slots };
    if (pre.already_booked)
      return { ok: false, reason_code: "slot_already_booked", reason: `"${pre.normalized_slot}" for ${listing.title} is already booked (${pre.conflicting_booking_code}).`, booking: original, conflicting_booking_code: pre.conflicting_booking_code, slots: listing.slots };

    const confirmFn = typeof confirm === "function" ? confirm : window.confirm;
    const message = `Move this booking?\n` +
      `Current: ${original.code} - "${original.title}" at "${original.slot}" for ${original.name}.\n` +
      `New: "${pre.normalized_slot}" (same listing and name; the old code is cancelled and a new code is issued).\n` +
      `Nothing changes unless you confirm the whole move.`;
    let agreed = false;
    try { agreed = Boolean(confirmFn && confirmFn(message)); } catch (e) { agreed = false; }
    if (!agreed)
      return { ok: false, reason_code: "reschedule_declined", booking: original,
        reason: `Reschedule declined; booking ${original.code} is unchanged at "${original.slot}".` };

    // Re-read after confirmation: never write from the pre-confirm snapshot.
    const latest = load();
    const current = latest.find(b => b.code === booking_code);
    if (!current || current.status === "cancelled")
      return { ok: false, reason_code: "booking_changed", booking: current || original,
        reason: `Booking ${booking_code} was cancelled while confirming, so it was not moved or restored.` };
    if (current.listing_id !== original.listing_id || current.slot !== original.slot ||
        current.name !== original.name || current.title !== original.title)
      return { ok: false, reason_code: "booking_changed", booking: current,
        reason: `Booking ${booking_code} changed while confirming; review the current booking before moving it.` };
    const recheck = availability(listing, slot, current.code, latest);
    if (!recheck.offered_slot)
      return { ok: false, reason_code: "slot_not_offered", booking: current, slots: listing.slots,
        reason: `"${slot}" is not an offered slot for ${listing.title}. Your original booking is unchanged.` };
    if (recheck.already_booked)
      return { ok: false, reason_code: "slot_already_booked", booking: current, slots: listing.slots,
        conflicting_booking_code: recheck.conflicting_booking_code,
        reason: `"${recheck.normalized_slot}" for ${listing.title} was just booked (${recheck.conflicting_booking_code}). Your original booking is unchanged.` };

    let newCode = code();
    while (latest.some(b => b.code === newCode)) newCode = code();
    const moved = { code: newCode, listing_id: current.listing_id, title: current.title,
      slot: recheck.normalized_slot, name: current.name, status: "active" };
    const next = latest.map(b => b.code === current.code ? { ...b, status: "cancelled" } : b);
    next.push(moved);
    try {
      save(next); // the one and only write
    } catch (e) {
      return { ok: false, reason_code: "storage_write_failed", booking: current,
        reason: `The move could not be saved (${String(e && e.message || e)}); booking ${current.code} is unchanged at "${current.slot}".` };
    }
    return { ok: true, booking: moved, previous_booking: { ...current, status: "cancelled" } };
  }

  const tools = {
    get_site_state: () => ({ ok: true, site_name: D.site_name, tagline: D.tagline, contact: D.contact, listing_count: D.listings.length, kinds: [...new Set(D.listings.map(l => l.kind))] }),
    get_policies: () => ({ ok: true, policies: D.policies }),
    search_listings: ({ query = "", kind = "" } = {}) => {
      const q = query.toLowerCase();
      const hits = D.listings.filter(l =>
        (!kind || l.kind === kind) &&
        (!q || l.title.toLowerCase().includes(q) || l.tags.some(t => t.includes(q)) || l.provider.toLowerCase().includes(q)));
      return { ok: true, count: hits.length, listings: hits };
    },
    check_availability: ({ listing_id, slot } = {}) => {
      const l = D.listings.find(x => x.id === listing_id);
      if (!l) return { ok: false, reason_code: "listing_not_found", reason: `No listing with id ${listing_id}.` };
      return { ok: true, listing_id, title: l.title, slots: l.slots, ...availability(l, slot) };
    },
    place_booking: ({ listing_id, slot, name } = {}) => {
      const l = D.listings.find(x => x.id === listing_id);
      if (!l) return { ok: false, reason_code: "listing_not_found", reason: `No listing with id ${listing_id}.` };
      if (!slot || !name || !String(name).trim())
        return { ok: false, reason_code: "missing_params", reason: "A slot and the visitor's name are required to book." };
      // Pre-booking recheck against current state, not an earlier check.
      const a = availability(l, slot);
      if (!a.offered_slot)
        return { ok: false, reason_code: "slot_not_offered", reason: `"${slot}" is not an offered slot for ${l.title}. Offered: ${l.slots.join(", ")}.`, slots: l.slots };
      if (a.already_booked)
        return { ok: false, reason_code: "slot_already_booked", reason: `"${a.normalized_slot}" for ${l.title} is already booked (${a.conflicting_booking_code}).`, conflicting_booking_code: a.conflicting_booking_code, slots: l.slots };
      const b = load();
      const rec = { code: code(), listing_id, title: l.title, slot: a.normalized_slot, name: String(name).trim(), status: "active" };
      b.push(rec); save(b);
      return { ok: true, booking: rec };
    },
    look_up_booking: ({ booking_code } = {}) => {
      const rec = load().find(b => b.code === booking_code);
      return rec ? { ok: true, booking: rec } : { ok: false, reason_code: "booking_not_found", reason: `No booking with code ${booking_code}.` };
    },
    cancel_booking: ({ booking_code } = {}) => {
      const b = load(); const rec = b.find(x => x.code === booking_code);
      if (!rec) return { ok: false, reason_code: "booking_not_found", reason: `No booking with code ${booking_code}.` };
      if (rec.status === "cancelled")
        return { ok: false, reason_code: "already_cancelled", reason: `Booking ${booking_code} is already cancelled.`, booking: rec };
      rec.status = "cancelled"; save(b);
      return { ok: true, booking: rec };
    }
  };

  // Function-calling schemas exposed to the runtime / LLM.
  const str = { type: "string" };
  const schemas = [
    ["get_site_state", "Overview of the site: name, contact, listing counts.", {}, []],
    ["get_policies", "Borrowing, booking, tutoring and conduct policies.", {}, []],
    ["search_listings", "Search listings by free-text query and/or kind (tutoring|gear|space).", { query: str, kind: str }, []],
    ["check_availability", "Check whether a listing offers a slot and whether it is already booked. A sub-range inside an offered window (e.g. 'tomorrow 10:00-12:00' inside 'daily 08:00-22:00') counts as offered.", { listing_id: str, slot: str }, ["listing_id"]],
    ["place_booking", "Create a booking. Requires listing_id, slot and the visitor's name. The slot must be one the visitor actually asked for and is re-checked for availability at booking time; never substitute a different slot. Asks the visitor to confirm first.", { listing_id: str, slot: str, name: str }, ["listing_id", "slot", "name"]],
    ["look_up_booking", "Find a booking by its code (e.g. SS-AB12).", { booking_code: str }, ["booking_code"]],
    ["cancel_booking", "Cancel a booking by its code. Asks the visitor to confirm first.", { booking_code: str }, ["booking_code"]]
  ].map(([name, description, properties, required]) => ({
    type: "function",
    function: { name: "website_" + name, description, parameters: { type: "object", properties, required } }
  }));

  window.SITE_ACTIONS = {
    tools, schemas,
    // Deterministic helpers shared by the runtime guardrail and offline eval.
    validateBookingIntent, validateCancelIntent, validateRescheduleIntent, extractIntent,
    // Demo-internal atomic reschedule. Not in `tools`/`schemas`/the manifest,
    // so the BYOK model path cannot call it (and gets no reschedule guarantee).
    rescheduleBooking,
    _internals: { parseSlot, offeredMatch, slotsConflict, availability }
  };
})();
