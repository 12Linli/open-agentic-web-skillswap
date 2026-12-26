# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/). No release has been
tagged yet; entries below are dated by when they landed on `main`.

## [Unreleased]

### Added

- CI workflow (`.github/workflows/ci.yml`): validates the JSON manifests and
  runs the offline evaluation (`node tests/eval.mjs`) on every push and pull
  request.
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
