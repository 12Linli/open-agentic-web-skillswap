# SkillSwap Campus - an agentified website for the Open Agentic Web Challenge

[![CI](https://github.com/12Linli/open-agentic-web-skillswap/actions/workflows/ci.yml/badge.svg)](https://github.com/12Linli/open-agentic-web-skillswap/actions/workflows/ci.yml)

**Challenge:** [Open Agentic Web Challenge](https://cognizant-agenticweb.devpost.com/) (Cognizant x MIT NANDA x Mozilla Otari x AWS), Devpost.
**Deadline:** January 11, 2027, 16:00 UTC. **Prizes:** $5,000 / $3,000 / $2,000 cash + Otari credits.

## The idea
SkillSwap Campus is a student-run exchange for tutoring swaps, gear loans and
study spaces. This repo "agentifies" it following the
[Open Agentic Web MVP specification](https://github.com/cognizant-ai-labs/agentic-web/blob/main/docs/worldwide_agentic_web_mvp_spec.md)
(MVP Profile 0.3), so any conforming agent - not just this page's chat box -
can discover the site, read its capabilities, and book a slot.

## What's in the box (spec conformance)
- `agent-manifest.json` - site manifest: networks, front agent, peer policy, deployment metadata.
- `skillswap_campus.network.json` - resolved, data-only Neuro SAN-style network definition
  (authoring source: `skillswap_campus.hocon`).
- `.well-known/agent-network.json` - discovery pointer to the manifest + network.
- `runtime/runtime.js` - self-contained browser runtime: loads the network, runs the
  front agent as an OpenAI-compatible function-calling loop (BYOK), and dispatches
  calls to the website tools. No key? It falls back to a deterministic demo planner
  over the same tools so judges can exercise the site immediately.
- `site-actions.js` - the website tools (`search_listings`, `check_availability`,
  `place_booking`, `cancel_booking`, ...). All facts come from `site-data.js`;
  the assistant is grounded and never invents listings, slots or booking codes.
- `agent-mcp.json`, `links.json` - MCP facade declaration (static bundle) and link registry.
- `index.html` - human interface: listings, sample queries, chat, and an LLM
  configuration panel (keys stay in the visitor's browser).

## Run it
Serve the folder over HTTP, e.g. `python3 -m http.server 8000`, then open
`http://localhost:8000`. For public judging, enable GitHub Pages on this repo
(Settings -> Pages -> deploy from `main`, root) or any static host.

## Evaluation (offline, deterministic)

```sh
node tests/eval.mjs                 # structured JSON to stdout, exit 1 on any failure
node tests/eval.mjs --out results.json
```

Node standard library only - no network, no API key, repeatable. The harness
loads the real `site-data.js` / `site-actions.js` / `runtime/runtime.js` with
DOM + `localStorage` shims and covers: booking the slot the visitor actually
asked for (never a default/first slot), intent<->parameter consistency
(latest mention wins, so multi-turn corrections count), pre-booking
availability recheck (un-offered, double-booked and overlapping slots are
rejected at booking time, not just at check time), dynamic state changes
between check and book, cancellation freeing a slot, multi-turn pending
booking modification, moving an existing booking, and manifest/schema
conformance. Each case is tagged with an `error_origin`:

- `deterministic_program` - this repo's own code; a failure is a program bug.
- `simulated_llm_tool_call` - hand-written wrong tool arguments proving the
  runtime guardrail refuses them. **Not** a measurement of any real LLM.
- Real LLM behaviour is `not_evaluated` by this harness: no LLM endpoint is
  called, so no LLM error rate is claimed. To evaluate a model, run the same
  scenarios through the BYOK runtime against a real endpoint and record the
  model, endpoint and date alongside the results - do not merge those numbers
  into the offline summary.

Slot model note: slots are dateless (`"<day> HH:MM-HH:MM"`). A sub-range
inside an offered window is bookable (e.g. `tomorrow 10:00-12:00` inside
`daily 08:00-22:00`); `tomorrow` has no known weekday, so it only matches
`daily` windows. Overlapping active bookings on day-compatible specs
conflict. See `CONTRIBUTING.md` for how to add cases.

## Status / submission checklist
- [x] Spec-conforming manifest + network definition (validated against the official example structure)
- [x] Browser runtime + interface + BYOK configuration
- [x] Website tools unit-tested locally (search/availability/book/lookup/cancel)
- [x] Offline evaluation harness (`node tests/eval.mjs`, 17 cases: slot selection, intent consistency, recheck, dynamic state, cancel, multi-turn)
- [ ] Public deployment (GitHub Pages) - enable in repo settings
- [ ] Devpost registration + submission form (needs a free Devpost account)
- [ ] Demo video < 2 min on YouTube, narrated by the entrant (rules: not AI generated) + screenshots

## License
MIT
