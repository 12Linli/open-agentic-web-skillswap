# Contributing

Thanks for helping improve SkillSwap Campus. This is a static, dependency-free
site: plain HTML/CSS/JS, no build step, no packages to install.

## Run it

```sh
python3 -m http.server 8000   # then open http://localhost:8000
```

## Run the evaluation before and after your change

```sh
node tests/eval.mjs           # structured JSON, exit 1 on any failure
node tests/eval.mjs --out results.json
```

The harness is offline (Node standard library only, no network, no API key)
and loads the real `site-data.js`, `site-actions.js` and
`runtime/runtime.js` with DOM/`localStorage` shims. A change is ready when
the suite passes; if you fix a bug, add a case that failed before your fix.

## Adding an evaluation case

Add a `check(...)` block in `tests/eval.mjs` with:

- a stable `id` and a one-line `description` of the expected behaviour;
- a `category` (e.g. `slot_selection`, `dynamic_state`, `cancellation`);
- an honest `error_origin`:
  - `deterministic_program` for this repo's own code - a failure is a bug;
  - `simulated_llm_tool_call` for hand-written wrong tool arguments fed
    through the runtime guardrail. These prove the guardrail blocks bad
    arguments; they say nothing about any real model's error rate.
- assertions against stored state (bookings), not only reply text.

Never report simulated cases as real LLM results. Real-model evaluation
requires running the scenarios through the BYOK runtime against an actual
endpoint and recording the model, endpoint and date with the numbers.

## Ground rules

- **Never invent data.** Facts come from `site-data.js` via the tools in
  `site-actions.js`; the assistant must not fabricate listings, slots,
  prices or booking codes.
- **Never substitute a slot.** Book only the slot the visitor asked for; if
  they named none, ask. `place_booking` re-checks availability at booking
  time - an earlier `check_availability` result is never sufficient, because
  state may have changed in between.
- **Keep the manifest conforming.** Tool names in `agent-manifest.json`
  (`actions.agentTools`, `actions.effects`) and the function schemas in
  `site-actions.js` must stay aligned with the implemented tools; the eval
  suite checks this. Irreversible tools (`place_booking`, `cancel_booking`)
  keep their confirm step in the runtime.
- **Keys stay local.** The BYOK LLM key lives only in the visitor's browser
  `localStorage`; never commit keys or send them anywhere else.
- Keep it dependency-free and readable; match the existing style.

## License

By contributing you agree your contributions are licensed under the MIT
license (see `README.md`).
