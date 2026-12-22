# Current status and handoff

## Repository state

| Milestone | Status | Delivered |
| --- | --- | --- |
| [M0-01](ROADMAP.md#m0-01--repository-initialization-product-specification-and-project-governance) | Complete | Canonical product and engineering documents, 171 feature IDs across 16 categories, M0–M9 roadmap, 11 planned investigations, and repository governance. Initialization commit `97f49afb5d37c80bfda20bbdd3f7b514806962a1` was pushed to `origin/main`. |
| [M0-02](ROADMAP.md#m0-02--repository-presentation-documentation-refinement-and-brand-direction) | Complete | Redesigned [README](../README.md), preliminary [banner](assets/branding/hero.svg) and [symbol](assets/branding/symbol.svg), documentation audit, approved [design direction](DESIGN.md), incremental development protocol, and refreshed M1 handoff. |
| [ALLOY-M1-01](ROADMAP.md#alloy-m1-01--manifest-v3-technical-feasibility-and-audio-architecture-spikes) | Complete | [MV3 experiment](../experiments/mv3-media-spike/README.md), browser harness with measured audio output, and [findings](findings/ALLOY-M1-01.md). |

The repository contains documentation, static SVG assets and one experiment. The production extension has not been started. The [catalogue](FEATURES.md) retains all 171 features with Planned implementation status. There is no hosted CI workflow, so all checks are run locally.

ALLOY-M1-01 started from `8a04cdc` and was committed directly to `main`, as its assignment authorized.

**ALLOY-M2 is assigned and started.** Its first part, closing M1 and settling ADR-010 to ADR-012, is done. No production code exists yet. The copy of the M2 brief supplied to the agent ended partway through section 8.3, so the later sections are needed before building the user interface or judging completion.

## What M1-01 established

Tested in Chrome for Testing 159 on Linux with a virtual audio device.

- Independent volume across tabs works. Three captured tabs held separate gain and mute, and ordinary audio returned after every ending tested.
- The user must activate each tab once. A mixer for all tabs without activation is not possible.
- Processing continues while the service worker sleeps, and state is recovered on wake.
- Native tab mute does not silence a captured tab.
- Chrome continues capture when a tab moves to another site. Alloy will stop it, and can detect the move with `activeTab` alone.
- Capture adds 66 to 80 ms of delay and a gap of 0.1 to 0.2 s at the start. The provisional M2 objectives of 50 ms and 0.1 s are not met in the test environment.
- Audio with no media element can be captured but not played, paused or seeked.

## Limits of the evidence

- Volume, mute, restoration, several tabs and synchronization passed for a human tester on Windows with stock Chrome. macOS, physical Linux devices, Bluetooth and switching devices are untested.
- Clipping, output device changes, permission prompts and long sessions are untested.
- Downloads, text tracks, segmented streams, Document PiP and automatic PiP were reviewed from documentation only.
- The assignment referred to `ALLOY-M1-UI-DIRECTION.md` and `ALLOY-M1-EXPERIMENT-MATRIX.md`. Neither was supplied, so [DESIGN.md](DESIGN.md) and [FEASIBILITY.md](FEASIBILITY.md) were used. Compare them with the findings if they exist.

## Decisions and open questions

- [ADR-008](DECISIONS.md#adr-008--compact-system-font-first-design-direction) and [ADR-009](DECISIONS.md#adr-009--incremental-validation-and-collaboration) remain the accepted design direction and workflow.
- [ADR-004](DECISIONS.md#adr-004--coordinated-mv3-contexts-and-local-state), [ADR-005](DECISIONS.md#adr-005--capture-backed-processing-for-eligible-audio) and [ADR-007](DECISIONS.md#adr-007--native-media-controls-and-floating-playback) now have supporting evidence and are ready for review.
- [ADR-010](DECISIONS.md#adr-010--mute-captured-tabs-in-the-audio-graph), [ADR-011](DECISIONS.md#adr-011--permission-model-and-minimum-chrome-version) and [ADR-012](DECISIONS.md#adr-012--capture-across-navigation) are accepted by direction of the M2 assignment. The Chrome 116 minimum is provisional until that version is run.
- [ADR-006](DECISIONS.md#adr-006--build-ui-and-testing-candidates) stays open for M2.
- A software license and private security reporting channel remain maintainer decisions.

## Next step

Continue [M2](ROADMAP.md#m2--engineering-foundation).

1. Obtain the M2 brief from section 8.3 onward, including its exclusions, acceptance criteria and completion report.
2. Build the production foundation. Begin with [the architecture evidence](ARCHITECTURE.md#evidence-from-m1) and the [weaknesses found in review](findings/ALLOY-M1-01.md#review-before-m2). Treat the experiment as a reference, not as a base to extend.
3. Run the suite on Chrome 116, or raise the minimum version.
4. Complete the [remaining human checks](findings/ALLOY-M1-01.md#pending-human-verification).
