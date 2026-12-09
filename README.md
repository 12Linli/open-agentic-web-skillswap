# SkillSwap Campus - an agentified website for the Open Agentic Web Challenge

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

## Status / submission checklist
- [x] Spec-conforming manifest + network definition (validated against the official example structure)
- [x] Browser runtime + interface + BYOK configuration
- [x] Website tools unit-tested locally (search/availability/book/lookup/cancel)
- [ ] Public deployment (GitHub Pages) - enable in repo settings
- [ ] Devpost registration + submission form (needs a free Devpost account)
- [ ] Demo video < 2 min on YouTube, narrated by the entrant (rules: not AI generated) + screenshots

## License
MIT
