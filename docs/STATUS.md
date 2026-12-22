# Current status and handoff

## Repository state

| Milestone | Status | Delivered |
| --- | --- | --- |
| [M0-01](ROADMAP.md#m0-01--repository-initialization-product-specification-and-project-governance) | Complete | Canonical product and engineering documents, 171 feature IDs across 16 categories, M0–M9 roadmap, 11 planned investigations, and repository governance. Initialization commit `97f49afb5d37c80bfda20bbdd3f7b514806962a1` was pushed to `origin/main`. |
| [M0-02](ROADMAP.md#m0-02--repository-presentation-documentation-refinement-and-brand-direction) | Complete | Redesigned [README](../README.md), preliminary [banner](assets/branding/hero.svg) and [symbol](assets/branding/symbol.svg), documentation audit, approved [design direction](DESIGN.md), incremental development protocol, and refreshed M1 handoff. |
| [ALLOY-M1-01](ROADMAP.md#alloy-m1-01--manifest-v3-technical-feasibility-and-audio-architecture-spikes) | Complete | [MV3 experiment](../experiments/mv3-media-spike/README.md), browser harness with measured audio output, and [findings](findings/ALLOY-M1-01.md). |
| [ALLOY-M2](ROADMAP.md#m2--engineering-foundation) | Complete, with human checks pending | The first production version of the extension: popup, side panel, discovery, playback and per-tab volume, with tests and CI. |

Version 0.2.0 builds to `dist/` and loads in Chrome. [30 of 171 features](FEATURES.md#implementation-record) have production code: 23 tested against their acceptance criterion and 7 implemented with part of the evidence missing. The other 141 are planned. No feature was removed or renumbered. The M1 experiment is unchanged apart from a naming fix in its harness, and stays separate from the product.

## What works

- Find audio and video in the current tab, or in all tabs once the user allows site access.
- Play, pause, seek, skip, change speed, open Picture-in-Picture and jump to the tab.
- Control each tab's volume separately after turning it on there, with one mute and a master level.
- Return to normal sound on stop, tab close, failure, or when the tab goes to another site.
- Settings for skip length, starting volume, theme, artwork, site access and reset.

## Measured limits

| Objective | Measured in Chrome 159 on Linux | Met |
| --- | --- | --- |
| Added delay under 50 ms | 71 ms in the M2 build. 66 to 81 ms in M1 | No |
| Start gap under 100 ms | 120 to 150 ms over 5 starts. M1 reached 200 ms | No |
| Restoration in every tested ending | Yes | Yes |
| No streams left behind | None after 10 restarts, or with several sessions | Yes |
| Idle use | The worker sleeps after 29 s, even with a tab captured and the panel open | Yes |

Chrome reports 32 ms of the delay as output latency of the device, so measure on real hardware first. Ideas to try: an `AudioWorklet` path, matching the device sample rate, and starting the graph from a warm stream.

## Limits of the evidence

- Shikhar's Windows checks covered the M1 experiment, not this build.
- Physical devices, Windows, macOS, real sites, Chrome's permission prompt and screen readers are untested with this build. See [the list](TESTING.md#checks-that-need-a-person).
- The manifest asks for Chrome 116, the oldest version whose documentation lists every API used. Only 159 has been run.
- Clipping, long sessions, incognito and tab discard are untested.

## Decisions for the maintainers

1. [ADR-015](DECISIONS.md#adr-015--artwork-is-off-until-the-user-turns-it-on): keep artwork off by default?
2. [ADR-013](DECISIONS.md#adr-013--shared-state-through-session-storage) and [ADR-014](DECISIONS.md#adr-014--no-amplification-without-a-limiter): chosen during M2, open to change.
3. The minimum Chrome version: test 116, or raise it.
4. A software license and a private security contact.

## Next step

M3 needs its own assignment. It has not been started.

1. Run the human checks on the M2 build. Record results here.
2. Read [AGENTS.md](../AGENTS.md), [Architecture](ARCHITECTURE.md) and the [implementation record](FEATURES.md#implementation-record).
3. Build on the established interfaces: the message contracts in `src/core/messaging.ts`, the state in `src/core/model.ts`, the capability model, and the components in `src/ui/components/`. Coordinate changes to them.
4. Most of [M3](ROADMAP.md#m3--core-media-centre) discovery and playback exists. What remains is group play, pause and mute (MED-006 to 008), previous and next (MED-011), activity indicators (MED-017), update handling (INT-008), and evidence from real sites.
