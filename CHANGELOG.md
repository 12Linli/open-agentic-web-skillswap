# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/). No release has been
tagged yet; entries below are dated by when they landed on `main`.

## [Unreleased]

### Fixed

- Atomic reschedule in the demo planner. The old flow cancelled the
  original booking first and rebooked second, so declining or failing the
  second step lost the booking. A move now validates intent, the original
  booking and the target slot, asks once with old and new shown together,
  re-reads and re-checks state after confirmation (excluding only the
  booking being moved from conflict detection), and persists the whole
  change in a single storage write. Decline, write failure, an original
  cancelled meanwhile, or a target taken meanwhile all keep the original
  booking; moving to the same slot is an idempotent no-op.
- Discovery path: added `.nojekyll` so GitHub Pages serves
  `.well-known/agent-network.json` instead of Jekyll dropping the
  dot-directory (it returned 404 live while present in the repo). Locally
  verified under a simulated project sub-path; live re-verification is
  pending the next Pages deploy from `main`.
- README: removed the CI badge (the workflow is not active on GitHub yet),
  corrected the deployment checklist, and documented the reschedule
  guarantee and its boundaries (demo-internal only; no equivalent claim
  for the BYOK model path; no public MCP facade).

### Added

- Nine reschedule evaluation cases (26 total; the original 17 keep their
  meaning), with injectable confirmation, storage failure, and
  during-confirmation state changes, asserting return values, persisted
  state, and confirmation/write counts.
- `tests/check-static-site.mjs`: offline discovery-chain check under a
  simulated Pages project sub-path (relative manifest/network resolution,
  JSON parsing, name/front-agent agreement, `.nojekyll` presence).
- `LICENSE` (MIT), matching the license already declared in the README.
- CI workflow definition (`.github/workflows/ci.yml`): validates the JSON
  manifests, runs the static-site check and the offline evaluation on push
  and pull request. Prepared locally; not yet added on GitHub, so no CI
  run or badge is claimed.
- Issue templates (bug report, feature request) and a pull request template.
- This changelog, in preparation for a first tagged release.

## 2026-12-26

### Fixed

- Slot selection: book the slot the visitor actually asked for, never a
  default/first slot; underspecified requests ask instead of defaulting.
- Pre-booking verification: availability is re-checked at booking time, so
  un-offered, double-booked, and overlapping slots are rejected even if an
  earlier check passed.

### Added

- Offline, deterministic evaluation harness (`tests/eval.mjs`, Node standard
  library only): 17/17 cases passing, split between deterministic-program
  cases and simulated-LLM-tool-call guardrail cases (the latter say nothing
  about any real model's error rate).
- `CONTRIBUTING.md` with ground rules and evaluation guidance.

## 2026-12-18

### Added

- `website_*` toolbox entries so the reference runtime loads the network.
- Stage 1 conformance fixes: agent-check marks, irreversible effects with a
  confirm step, and per-tool schemas.

## 2026-12-09

### Added

- Initial SkillSwap Campus site: agent manifest, network definition, browser
  runtime, and website tools, following the Open Agentic Web MVP
  specification.
