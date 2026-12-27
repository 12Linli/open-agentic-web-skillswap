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
  `.nojekyll` at the root keeps GitHub Pages from running Jekyll, which would
  otherwise drop the dot-directory from the published site (the discovery file
  404'd live while present in the repo; fixed locally, live re-verification
  pending the next Pages deploy from `main`).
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
`http://localhost:8000`. The site is also deployed on GitHub Pages from
`main` (project sub-path): https://12linli.github.io/open-agentic-web-skillswap/
Any static host works; keep `.nojekyll` and `.well-known/` in the artifact.

## Rescheduling a booking (atomic in the demo)
Moving a booking in the demo planner is all-or-nothing. It validates the
booking code, the original booking and the target slot against the
visitor's latest stated intent, then asks **once**, showing the current
booking and the new slot together. After confirmation it re-reads the
stored state, checks the original is still active and unchanged, re-checks
availability against the latest bookings (excluding only the booking being
moved, so 10:00-12:00 -> 11:00-13:00 works), builds the whole change in
memory, and persists it with a **single** `localStorage` write: old code
cancelled, new code active, same listing and name. Declining, an invalid
or newly taken target, an original cancelled meanwhile, or a failed write
all leave the original booking untouched - it is never cancelled first and
rebooked second, and a booking someone else cancelled is not restored.
Moving to the same slot is an idempotent no-op.

Boundaries, stated plainly: one `localStorage` write is not a cross-tab or
multi-user database transaction (two tabs racing can still overwrite each
other). Reschedule is a demo-internal function, not a public agent tool:
the BYOK model path only has `place_booking` / `cancel_booking`, so no
equivalent reschedule guarantee is claimed for a real LLM driving the
tools. There is no public MCP facade (`agent-mcp.json` says
`available: false`); this is a static bundle.

Try it manually (demo mode, no key): book with
"Book the group study room B2 for tomorrow 10:00-12:00. I'm Sam Chen.",
then "Change my booking SS-XXXX to tomorrow 14:00-16:00." (use the code
you were given) and **decline** the confirmation - the original booking
stays active. Repeat and confirm - one prompt shows old and new together,
and you get a new code with the old one cancelled.

## Evaluation (offline, deterministic)

```sh
node tests/eval.mjs                 # structured JSON to stdout, exit 1 on any failure
node tests/eval.mjs --out results.json
node tests/check-static-site.mjs    # discovery chain under a simulated Pages sub-path
```

Node standard library only - no network, no API key, repeatable. The harness
loads the real `site-data.js` / `site-actions.js` / `runtime/runtime.js` with
DOM + `localStorage` shims and covers: booking the slot the visitor actually
asked for (never a default/first slot), intent<->parameter consistency
(latest mention wins, so multi-turn corrections count), pre-booking
availability recheck (un-offered, double-booked and overlapping slots are
rejected at booking time, not just at check time), dynamic state changes
between check and book, cancellation freeing a slot, multi-turn pending
booking modification, atomic rescheduling (decline, write failure,
original cancelled or target taken during confirmation, invalid slot,
same-slot no-op, self-overlap vs other-booking overlap - with confirmation
and storage-write counts asserted), and manifest/schema conformance. The
static-site check resolves the discovery file's relative manifest/network
paths under a simulated project sub-path and verifies the JSON parses and
agrees; it never fetches the live site. Each eval case is tagged with an
`error_origin`, keeping three different things separate:

- `deterministic_program` - this repo's own code; a failure is a program bug.
- `simulated_llm_tool_call` - hand-written wrong tool arguments proving the
  runtime guardrail refuses them. **Not** a measurement of any real LLM.
- Real LLM behaviour: real LLM not evaluated by this harness
  (`not_evaluated`): no LLM endpoint is called, so no LLM error rate is
  claimed and the simulated pass rate is not model accuracy. To evaluate a model, run the same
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
- [x] Offline evaluation harness (`node tests/eval.mjs`, 26 cases: slot selection, intent consistency, recheck, dynamic state, cancel, multi-turn, atomic reschedule)
- [x] Public deployment (GitHub Pages from `main`): homepage, manifest and network definition verified live; `.well-known/agent-network.json` returned 404 live, `.nojekyll` fix prepared - live re-verification pending deploy
- [ ] CI workflow active on GitHub (definition prepared; not yet added - no badge until it runs)
- [ ] Devpost registration + submission form (needs a free Devpost account)
- [ ] Demo video < 2 min on YouTube, narrated by the entrant (rules: not AI generated) + screenshots

## License
MIT - see [LICENSE](LICENSE).
