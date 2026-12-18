// SkillSwap Campus - website tools the agent network may call.
// Each tool returns { ok, ... } and never invents data: facts come from SITE_DATA.
(function () {
  const D = window.SITE_DATA;
  const bookingsKey = "skillswap_bookings_v1";
  const load = () => JSON.parse(localStorage.getItem(bookingsKey) || "[]");
  const save = (b) => localStorage.setItem(bookingsKey, JSON.stringify(b));
  const code = () => "SS-" + Math.random().toString(36).slice(2, 6).toUpperCase();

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
      if (!l) return { ok: false, reason: `No listing with id ${listing_id}.` };
      const taken = load().some(b => b.listing_id === listing_id && b.slot === slot && b.status === "active");
      const offered = !slot || l.slots.some(s => s.toLowerCase().includes(String(slot).toLowerCase()));
      return { ok: true, listing_id, title: l.title, offered_slot: offered, already_booked: taken, available: offered && !taken, slots: l.slots };
    },
    place_booking: ({ listing_id, slot, name } = {}) => {
      const l = D.listings.find(x => x.id === listing_id);
      if (!l) return { ok: false, reason: `No listing with id ${listing_id}.` };
      if (!slot || !name) return { ok: false, reason: "A slot and the visitor's name are required to book." };
      const b = load(); const rec = { code: code(), listing_id, title: l.title, slot, name, status: "active" };
      b.push(rec); save(b);
      return { ok: true, booking: rec };
    },
    look_up_booking: ({ booking_code } = {}) => {
      const rec = load().find(b => b.code === booking_code);
      return rec ? { ok: true, booking: rec } : { ok: false, reason: `No booking with code ${booking_code}.` };
    },
    cancel_booking: ({ booking_code } = {}) => {
      const b = load(); const rec = b.find(x => x.code === booking_code);
      if (!rec) return { ok: false, reason: `No booking with code ${booking_code}.` };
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
    ["check_availability", "Check whether a listing offers a slot and whether it is already booked.", { listing_id: str, slot: str }, ["listing_id"]],
    ["place_booking", "Create a booking. Requires listing_id, slot and the visitor's name. Asks the visitor to confirm first.", { listing_id: str, slot: str, name: str }, ["listing_id", "slot", "name"]],
    ["look_up_booking", "Find a booking by its code (e.g. SS-AB12).", { booking_code: str }, ["booking_code"]],
    ["cancel_booking", "Cancel a booking by its code. Asks the visitor to confirm first.", { booking_code: str }, ["booking_code"]]
  ].map(([name, description, properties, required]) => ({
    type: "function",
    function: { name: "website_" + name, description, parameters: { type: "object", properties, required } }
  }));

  window.SITE_ACTIONS = { tools, schemas };
})();
