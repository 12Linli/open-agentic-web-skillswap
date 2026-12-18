// SkillSwap Campus - minimal in-browser runtime for the published agent network.
// Loads agent-manifest.json + the network definition, then runs the front agent
// as an OpenAI-compatible function-calling loop against a user-configured (BYOK)
// endpoint. With no key configured it falls back to a deterministic demo planner
// that still exercises the real website tools, so the site works for judges as-is.
(function () {
  const $ = (s) => document.querySelector(s);
  const cfgKey = "skillswap_llm_cfg_v1";
  const cfg = () => JSON.parse(localStorage.getItem(cfgKey) || "{}");
  const state = { network: null, history: [] };

  function expand(str, defs) {
    return String(str || "").replace(/\{(\w+)\}/g, (_, k) => (defs[k] !== undefined ? expand(defs[k], defs) : `{${k}}`));
  }

  function addMsg(role, text) {
    const box = $("#chat-log"); const div = document.createElement("div");
    div.className = "msg " + role; div.textContent = text; box.appendChild(div);
    box.scrollTop = box.scrollHeight;
  }

  const IRREVERSIBLE = { place_booking: "Place this booking?", cancel_booking: "Cancel this booking?" };
  async function callTool(name, args) {
    const short = name.replace(/^website_/, "");
    const fn = window.SITE_ACTIONS.tools[short];
    if (!fn) return { ok: false, reason: `Unknown tool ${name}` };
    if (IRREVERSIBLE[short] && !window.confirm(IRREVERSIBLE[short] + " " + JSON.stringify(args || {}))) {
      return { ok: false, reason: "Cancelled by the visitor before it ran." };
    }
    try { return await fn(args || {}); } catch (e) { return { ok: false, reason: String(e) }; }
  }

  // ---- Demo planner (no LLM key): keyword routing over the real tools. ----
  async function demoReply(text) {
    const t = text.toLowerCase();
    if (/(cancel)/.test(t)) {
      const code = (text.match(/SS-[A-Z0-9]{4}/i) || [])[0];
      if (!code) return "Tell me the booking code (it looks like SS-AB12) and I will cancel it.";
      const r = await callTool("website_cancel_booking", { booking_code: code.toUpperCase() });
      return r.ok ? `Cancelled booking ${r.booking.code} (${r.booking.title}).` : r.reason;
    }
    if (/(book|reserve)/.test(t)) {
      const l = window.SITE_DATA.listings.find(x => t.includes(x.id.toLowerCase()) || t.includes(x.title.toLowerCase().split(" (")[0]));
      const name = (text.match(/I'm ([A-Z][a-z]+(?: [A-Z][a-z]+)?)/) || [])[1];
      if (!l) return "Which listing should I book? Give me its id (e.g. SP-301) or exact title, a slot, and your name.";
      if (!name) return `I can book "${l.title}". What name should I put on the booking?`;
      const slot = l.slots[0];
      const r = await callTool("website_place_booking", { listing_id: l.id, slot, name });
      return r.ok ? `Booked "${r.booking.title}" for slot "${r.booking.slot}". Your booking code is ${r.booking.code}.` : r.reason;
    }
    if (/(polic|rule|borrow|credit)/.test(t)) {
      const r = await callTool("website_get_policies", {});
      return Object.entries(r.policies).map(([k, v]) => `${k}: ${v}`).join("\n");
    }
    const kind = /(tutor|learn|teach)/.test(t) ? "tutoring" : /(camera|gear|borrow|tent|projector)/.test(t) ? "gear" : /(room|space|pod|study|maker)/.test(t) ? "space" : "";
    const words = t.replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter(w => w.length > 3);
    let hits = [];
    for (const w of words) { const r = await callTool("website_search_listings", { query: w, kind }); if (r.count) { hits = r.listings; break; } }
    if (!hits.length) { const r = await callTool("website_search_listings", { kind }); hits = r.listings; }
    if (!hits.length) return "I found nothing matching that. Try asking about Python tutoring, the camera kit, or study room B2.";
    return "Here is what I found:\n" + hits.map(l => `- [${l.id}] ${l.title} — ${l.provider}; slots: ${l.slots.join(", ")}`).join("\n");
  }

  // ---- LLM loop (BYOK, OpenAI-compatible chat completions). ----
  async function llmReply(text) {
    const c = cfg(); const net = state.network;
    const agent = net.tools[0];
    const defs = (net.commondefs && net.commondefs.replacement_strings) || {};
    const system = expand(agent.instructions, defs);
    state.history.push({ role: "user", content: text });
    const messages = [{ role: "system", content: system }, ...state.history];
    for (let step = 0; step < (net.max_steps || 8); step++) {
      const res = await fetch(c.base_url.replace(/\/$/, "") + "/chat/completions", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + c.api_key },
        body: JSON.stringify({ model: c.model, messages, tools: window.SITE_ACTIONS.schemas, tool_choice: "auto" })
      });
      if (!res.ok) throw new Error("LLM endpoint returned " + res.status);
      const data = await res.json();
      const msg = data.choices[0].message;
      messages.push(msg);
      if (!msg.tool_calls || !msg.tool_calls.length) {
        state.history.push({ role: "assistant", content: msg.content || "" });
        return msg.content || "(no reply)";
      }
      for (const tc of msg.tool_calls) {
        const out = await callTool(tc.function.name, JSON.parse(tc.function.arguments || "{}"));
        messages.push({ role: "tool", tool_call_id: tc.id, content: JSON.stringify(out) });
      }
    }
    return "I hit my step limit - please try a narrower request.";
  }

  async function onSend() {
    const input = $("#chat-input"); const text = input.value.trim();
    if (!text) return; input.value = "";
    addMsg("user", text);
    try {
      const c = cfg();
      const reply = c.api_key ? await llmReply(text) : await demoReply(text);
      addMsg("assistant", reply);
    } catch (e) { addMsg("assistant", "Error: " + e.message); }
  }

  async function init() {
    const manifest = await (await fetch("agent-manifest.json")).json();
    const netPath = manifest.networks[0].hocon;
    state.network = await (await fetch(netPath)).json();
    document.title = manifest.brand;
    const list = $("#listings");
    for (const l of window.SITE_DATA.listings) {
      const li = document.createElement("li");
      li.innerHTML = `<strong>[${l.id}] ${l.title}</strong> - ${l.provider}<br><small>${l.kind} - slots: ${l.slots.join(", ")}</small>`;
      list.appendChild(li);
    }
    const samples = $("#samples");
    for (const q of state.network.metadata.sample_queries) {
      const b = document.createElement("button"); b.textContent = q;
      b.onclick = () => { $("#chat-input").value = q; onSend(); };
      samples.appendChild(b);
    }
    const c = cfg();
    $("#cfg-base").value = c.base_url || manifest.llm_router.base_url;
    $("#cfg-model").value = c.model || state.network.llm_config.model_name;
    $("#cfg-key").value = c.api_key || "";
    $("#cfg-save").onclick = () => {
      localStorage.setItem(cfgKey, JSON.stringify({ base_url: $("#cfg-base").value.trim(), model: $("#cfg-model").value.trim(), api_key: $("#cfg-key").value.trim() }));
      addMsg("assistant", "LLM settings saved locally in your browser. Keys never leave this device except to the endpoint you chose.");
    };
    $("#chat-send").onclick = onSend;
    $("#chat-input").addEventListener("keydown", (e) => { if (e.key === "Enter") onSend(); });
    addMsg("assistant", `Welcome to ${window.SITE_DATA.site_name}. Ask me about tutoring, gear loans or study spaces - or tap a sample question. (Demo mode: add your own LLM key in the settings panel for full agent reasoning.)`);
  }
  document.addEventListener("DOMContentLoaded", init);
})();
