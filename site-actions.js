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

  function availability(listing, slot) {
    const req = parseSlot(slot);
    const matched = slot ? offeredMatch(listing, req) : null;
    const conflict = slot
      ? load().find(b => b.listing_id === listing.id && b.status === "active" && slotsConflict(b.slot, slot))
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
    validateBookingIntent, validateCancelIntent, extractIntent,
    _internals: { parseSlot, offeredMatch, slotsConflict, availability }
  };
})();
