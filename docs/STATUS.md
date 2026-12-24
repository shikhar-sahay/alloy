# Current status and handoff

## Repository state

| Milestone | Status | Delivered |
| --- | --- | --- |
| [M0-01](ROADMAP.md#m0-01--repository-initialization-product-specification-and-project-governance) | Complete | Canonical product and engineering documents, 171 feature IDs across 16 categories, M0–M9 roadmap, 11 planned investigations, and repository governance. Initialization commit `97f49afb5d37c80bfda20bbdd3f7b514806962a1` was pushed to `origin/main`. |
| [M0-02](ROADMAP.md#m0-02--repository-presentation-documentation-refinement-and-brand-direction) | Complete | Redesigned [README](../README.md), preliminary [banner](assets/branding/hero.svg) and [symbol](assets/branding/symbol.svg), documentation audit, approved [design direction](DESIGN.md), incremental development protocol, and refreshed M1 handoff. |
| [ALLOY-M1-01](ROADMAP.md#alloy-m1-01--manifest-v3-technical-feasibility-and-audio-architecture-spikes) | Complete | [MV3 experiment](../experiments/mv3-media-spike/README.md), browser harness with measured audio output, and [findings](findings/ALLOY-M1-01.md). |
| [ALLOY-M2](ROADMAP.md#m2--engineering-foundation) | Complete, with human checks pending | The first production version of the extension: popup, side panel, discovery, playback and per-tab volume, with tests and CI. |
| [ALLOY-M2-02](findings/ALLOY-M2-02.md) | Complete within verified scope | Independent audit, playback and seeking fixes, wider speed controls, artwork defaults, interface refinement, and M3 download scope. |
| [ALLOY-M3](findings/ALLOY-M3.md) | Complete within verified scope | Group playback and mute, track buttons, activity states, update handling, and direct MP4 and WebM downloads. |
| [ALLOY-M3-02](findings/ALLOY-M3-02.md) | Complete within verified scope | Group and track state reconciliation, credentialless direct-file saves, bounded history, Windows and Chrome 116 verification, and the M4 handoff. |

Version 0.3.0 builds to `dist/` and loads in Chrome. [44 of 171 features](FEATURES.md#implementation-record) have production code. The implementation record marks 39 Tested and five Implemented with part of the evidence or scope missing. The other 127 are planned. All existing IDs are retained. The M1 experiment stays separate from the product.

## What works

- Find audio and video in the current tab, or in all tabs once the user allows site access.
- Play, pause, seek within the player's actual range, skip, request 0.1×–16× speeds, open Picture-in-Picture and jump to the tab.
- Pause, resume, play and mute several tabs together, with an outcome for each. Previous and next where a site offers them, once turned on.
- Save a loaded same-origin MP4 or WebM video up to 64 MiB, with progress, cancel, safe names and an optional kept list.
- Control each tab's volume separately after turning it on there, with one mute and a master level.
- Return to normal sound on stop, tab close, failure, or when the tab goes to another site.
- Settings for skip length, track buttons, starting volume, theme, artwork, site and download access, and reset.

## Measured limits

| Objective | Recorded output on Linux | Met |
| --- | --- | --- |
| Added delay under 50 ms | 75 ms on the fetched M3 baseline and 79 ms on the M3-02 production checkpoint | No |
| Start gap under 100 ms | 120–140 ms on the fetched M3 baseline and 100–160 ms on the M3-02 production checkpoint | No |
| Restoration in every tested ending | Yes, including an extension update | Yes |
| No streams left behind | None after 10 restarts, or with several sessions | Yes |
| Idle use | The worker sleeps after 29 s, measured in M2. An open Downloads view asks Chrome for progress only while a file is being saved | Yes |

These measurements use a virtual speaker. M3 did not change the audio engine.

## Limits of the evidence

- M3-02 verified owned direct files on Windows Chromium 153 and group playback on two public Wikimedia media documents. YouTube, Shorts, public queues, and native macOS are still open. [Audit evidence](findings/ALLOY-M3-02.md#windows-and-public-media)
- Public YouTube and Shorts checks in M2-02 covered play, pause and resume in one sample each. Broad site compatibility remains open.
- Chrome 116.0.5845.96 passed a Windows smoke test in M2-02 for discovery, play, pause, seeking and rate.
- The M3-02 Chrome 116 smoke passed group and track fixtures and a WebM save. That test build could not decode the H.264 fixture. Native minimum-version capture and dialogs remain open.
- Physical devices, native macOS rendering, the site-access prompt, screen readers, long sessions, Incognito and tab discard still need coverage. [Manual checks](TESTING.md#checks-that-need-a-person)

## Decisions for the maintainers

1. Keep the maintainer approvals in [ADR-017 to ADR-020](DECISIONS.md#adr-017--group-actions-name-their-targets-and-report-each-outcome). Track commands remain off by default and downloads are provisionally approved within the narrower direct-file boundary.
2. Review the M4 protection model before exposing amplification, bass, treble, or advanced processing.
3. Agree the release browser and hardware matrix after fuller minimum-version and manual testing.
4. Choose a software license and a private security contact.

## Next step

M4 needs its own assignment. It has not been started.

1. Read [AGENTS.md](../AGENTS.md), the [M3-02 audit and handoff](findings/ALLOY-M3-02.md), the [M4 protection plan](findings/ALLOY-M2-02.md#m4-protection-plan) and the [architecture](ARCHITECTURE.md).
2. Review the listed compatibility gaps and preserve regression coverage.
3. Build the limiter and its worst-case tests before any gain above 100%. Channel inserts and the master stage in `src/offscreen/engine.ts` are prepared for it.
4. Audio focus and ducking will also silence tabs. Give them their own reason next to `mutedTogether` instead of reusing it, so that no owner undoes another's mute.
5. Keep the [direct-file boundary](DECISIONS.md#adr-019--save-direct-files-through-chrome-and-check-what-arrives) unchanged until M6 reviews wider eligibility.
