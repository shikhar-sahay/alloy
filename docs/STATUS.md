# Current status and handoff

## Repository state

| Milestone | Status | Delivered |
| --- | --- | --- |
| [M0-01](ROADMAP.md#m0-01--repository-initialization-product-specification-and-project-governance) | Complete | Canonical product and engineering documents, 171 feature IDs across 16 categories, M0–M9 roadmap, 11 planned investigations, and repository governance. Initialization commit `97f49afb5d37c80bfda20bbdd3f7b514806962a1` was pushed to `origin/main`. |
| [M0-02](ROADMAP.md#m0-02--repository-presentation-documentation-refinement-and-brand-direction) | Complete | Redesigned [README](../README.md), preliminary [banner](assets/branding/hero.svg) and [symbol](assets/branding/symbol.svg), documentation audit, approved [design direction](DESIGN.md), incremental development protocol, and refreshed M1 handoff. |
| [ALLOY-M1-01](ROADMAP.md#alloy-m1-01--manifest-v3-technical-feasibility-and-audio-architecture-spikes) | Complete | [MV3 experiment](../experiments/mv3-media-spike/README.md), browser harness with measured audio output, and [findings](findings/ALLOY-M1-01.md). |
| [ALLOY-M2](ROADMAP.md#m2--engineering-foundation) | Complete, with human checks pending | The first production version of the extension: popup, side panel, discovery, playback and per-tab volume, with tests and CI. |
| [ALLOY-M2-02](findings/ALLOY-M2-02.md) | Complete within verified scope | Independent audit, playback and seeking fixes, wider speed controls, artwork defaults, interface refinement, and M3 download scope. |

Version 0.2.0 builds to `dist/` and loads in Chrome. [30 of 171 features](FEATURES.md#implementation-record) have production code. The implementation record marks 25 Tested and five Implemented with part of the evidence missing. The other 141 are planned. All existing IDs are retained. The M1 experiment stays separate from the product.

## What works

- Find audio and video in the current tab, or in all tabs once the user allows site access.
- Play, pause, seek within the player's actual range, skip, request 0.1×–16× speeds, open Picture-in-Picture and jump to the tab.
- Control each tab's volume separately after turning it on there, with one mute and a master level.
- Return to normal sound on stop, tab close, failure, or when the tab goes to another site.
- Settings for skip length, starting volume, theme, artwork, site access and reset. Eligible artwork starts enabled for new and unset preferences.

## Measured limits

| Objective | Recorded output in Linux CI | Met |
| --- | --- | --- |
| Added delay under 50 ms | 78 ms at the baseline and 72 ms on the passing M2-02 production rerun | No |
| Start gap under 100 ms | 130–150 ms at the baseline and 100–140 ms on the passing M2-02 production rerun | No |
| Restoration in every tested ending | Yes | Yes |
| No streams left behind | None after 10 restarts, or with several sessions | Yes |
| Idle use | The worker sleeps after 29 s, even with a tab captured and the panel open | Yes |

These measurements use a virtual speaker. No production audio graph optimization was made. The [audio findings](findings/ALLOY-M2-02.md#audio-and-performance) record the unchanged methodology and protection plan.

## Limits of the evidence

- Public YouTube and Shorts checks covered play, pause and resume in one sample each. Broad site compatibility, real-site seeking and speed changes, and sustained feed navigation remain open.
- Chrome for Testing 116.0.5845.96 passed a Windows smoke test for discovery, play, pause, seeking and rate on a loopback fixture. Native capture, shortcuts, docking and the full test suite remain unverified on 116.
- Physical devices, native macOS rendering, Chrome's permission prompt, screen readers, long sessions, Incognito and tab discard still need coverage. [Manual checks](TESTING.md#checks-that-need-a-person)

## Decisions for the maintainers

1. Review the M4 protection model before exposing amplification, bass, treble, or advanced processing.
2. Agree the release browser and hardware matrix after fuller minimum-version and manual testing.
3. Choose a software license and a private security contact.

## Next step

M3 needs its own assignment. It has not been started.

1. Read [AGENTS.md](../AGENTS.md), the [M2-02 audit](findings/ALLOY-M2-02.md), [Architecture](ARCHITECTURE.md) and the [implementation record](FEATURES.md#implementation-record).
2. Run focused manual confirmation of the build and record new compatibility evidence.
3. Build on the established interfaces: the message contracts in `src/core/messaging.ts`, the state in `src/core/model.ts`, the capability model, and the components in `src/ui/components/`. Coordinate changes to them.
4. Complete [M3](ROADMAP.md#m3--core-media-centre) group play, pause and mute (MED-006 to 008), eligible previous and next (MED-011), activity indicators (MED-017), and update handling (INT-008). Deliver the [authorized direct-download slice](ROADMAP.md#m3-direct-media-contract) alongside those controls. Preserve optional permissions, validation and the test gates.
