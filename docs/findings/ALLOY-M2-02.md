# ALLOY-M2-02 engineering audit

The review started from `cc90acf`, with Claude's production worker, media agent, capture engine, popup, side panel, and Linux CI. The baseline archive built on Windows and passed 53 unit and 21 integration tests. Both hosted baseline jobs passed. Windows checkout line endings caused the initial formatting check to fail. The repository now declares LF for text files so a fresh checkout matches Prettier.

## Findings and regression coverage

| Severity and scope | Reproduction and cause | Change and coverage |
| --- | --- | --- |
| High · Wrong player receives Play | Load the owned video feed with an inactive hidden player before the visible current player. At the baseline, Play left the intended element paused. The old rank treated equally playable paused elements as interchangeable and lost activity when the lead paused. | `core/sources.ts` ranks usable, visible and recently played elements, and `content/agent.ts` rotates target IDs when resources change. The popup prefers its current tab and allows manual selection. The portable suite checks both elements, two open tabs, repeated toggles, external changes and replacement through same-document navigation. |
| High · Timeline sends mid-drag and presents stale position | Hold the slider, then seek from the page. The baseline popup showed 4.5 s when the fixture reported 1 s. The timeline shared the volume fader's timed draft, which sent while the pointer was held and expired on a fixed timer. | `ui/components/source.tsx` keeps a local pointer preview until release and coalesces queued keyboard input. The agent clamps to actual seekable ranges and checks `seeked` and observed position within 0.35 s. The test checks native position, cross-surface reconciliation, click, drag, and keys. |
| High · Chrome minimum incompatibility | Chrome 116 lacks `URL.canParse`. The worker used it to authenticate messaging and recognize web origins, although the package declared 116. | `core/validate.ts` uses the URL constructor with failure handling. The sender and origin checks use the same parser. The manifest minimum stays 116. [API compatibility](https://caniuse.com/mdn-api_url_canparse_static) |
| Medium · Command and scan reconciliation | A scan or a delayed event can reach the registry after a command. Previously the reply recorded success without carrying the actual snapshot and an older scan could replace newer frame data. An agent's first report skipped its normal bookkeeping. | The worker records the command's attributed snapshot before replying and orders frame updates by observation time. Initial reports use the same deduplicated path as later ones. Detached shadow roots and elements are pruned. |
| Medium · Speed selection and refusal | The previous selector offered a small set of rates. Testing a site that resets a rate requires checking `playbackRate`, not the chosen option. | The compact disclosure offers 0.1×–16×, presets, decimal input and reset. It displays observed speed alongside a differing request. The Chromium fixture applied 0.1×, 0.25×, 1.5×, 4×, 16× and 1.37×. Its controlled reset from 8× to 2× was reflected in the UI. |
| Medium · Artwork and narrow controls | The v1 settings record stored artwork false for both the default and user choice. A narrow popup extension page could clip its right controls. | Update the schema, preserve stored artwork choices, and enable an unset preference. Use a safe source icon while an eligible image loads or after failure. Constrain popup width, enlarge the timeline hit area, compact the volume fader and test layout and focus. |
| Medium · Duplicate controls after source replacement | A test switching a video to a live stream showed an orphaned timeline next to the live label. The timeline and speed disclosure had identical sibling React keys. | Give each control its own key and bind both to the media target. The portable suite confirms the live panel removes its slider and an obsolete target cannot play the replacement. |

Both the wrong-target and held-seek regressions failed on the baseline build and passed on the corrected build. In an unauthenticated, isolated Chromium 153 profile, one public NASA YouTube video and one video opened from NASA's Shorts listing both changed actual media state on Alloy play, pause and resume. Real-site seeking, speed and repeated feed transitions remain outside that evidence. [YouTube sample](https://www.youtube.com/watch?v=ANjy2RcEeGs) · [Shorts source](https://www.youtube.com/@NASA/shorts)

## Security and lifecycle

- Production permissions, the explicit capture gesture, capture indicators, and cross-origin termination are unchanged. Worker authentication still checks the browser-supplied sender, and scripting rechecks access for each document-targeted action. Extension scripts are packaged, media titles render as text, and there is no audio recording or telemetry.
- An injected agent's late report is ignored once Chrome hides its tab address. The worker regression verifies that the report cannot repopulate media metadata for a hidden tab.
- Artwork opens an HTTPS image request initially to the media origin with no referrer. Chrome can follow a site's redirect, and the media site can see the request. Saved false values stay false because the v1 record cannot distinguish an old default from an intentional choice. Cross-site artwork providers, untrusted schemes and credential-bearing URLs are excluded by the artwork selector. See the [privacy specification](../PRIVACY.md#review-of-the-m2-build).
- Raw frames without stable target identity, closed shadow roots attached to an old host with no observable insertion, source substitutions without observable media events, full real-site autoplay variation, screen-reader use and physical output devices remain compatibility work. The portable suite uses ordinary owned media and narrowly scoped fixture grants.

## Minimum Chrome smoke test

Chrome for Testing 116.0.5845.96 ran in an isolated Windows profile with external DNS blocked and an owned loopback WebM fixture. The baseline did not discover the fixture and the runtime confirmed `URL.canParse` was absent. After switching to constructor-based URL parsing, Alloy discovered the fixture, played and paused it, sought to 2 seconds within tolerance and set 1.5×. The smoke test covered the service worker, page agent and side-panel page. Native capture, shortcuts, docking and a complete 116 suite still need verification. [Chrome for Testing](https://googlechromelabs.github.io/chrome-for-testing/)

## Interface verification

The portable suite renders the built extension and records a single playing source, a popup with multiple sources, an open speed control, the Overview and Mixer pages, light Settings, an empty state and the live source and access notice. The Linux suite exercises native capture, keyboard focus, and additional long-title and permission layouts. Use actual-media screenshots for the [README](../../README.md). The two curated Windows captures are the [popup](../assets/screenshots/m2-02-popup.png) and [side-panel Overview](../assets/screenshots/m2-02-overview.png). The [prior popup preview](../assets/screenshots/popup.png) used sample data for visual comparison.

## Audio and performance

The production graph is one lazily opened offscreen context with per-tab gain, a shared master and direct output. It already prepares the context before obtaining the stream ID, shares the context between active channels, ramps gain changes and releases the offscreen page when idle. No production gain level or capture timing policy changed.

The offline test renders two identical in-phase 0.75-peak tones through the current sum topology. Their combined float peak is 1.50 at unity master and 0.75 at half master. This establishes a possible overload even before any gain above 100%. It is a numerical graph test, independent of physical output or hearing.

| Recorded-output evidence | Added delay | Initial gap | Stop gap |
| --- | --- | --- | --- |
| Baseline `cc90acf`, CI | 78 ms | 130–150 ms | 40–50 ms |
| Playback checkpoint `ea19e7f`, CI | 75 ms | 130–140 ms | 30–40 ms |
| Artwork and compatibility checkpoint `6497269`, CI | 76 ms | 130–170 ms | 40–50 ms |
| Production checkpoint `2662fd1`, passing CI rerun | 72 ms | 100–140 ms | 0–50 ms |
| Provisional objective | Less than 50 ms | Less than 100 ms | |

These are the original PulseAudio null-sink browser tests, using paired tone onsets for delay and five starts and stops sampled in 10 ms frames for the gap. Differences between shared-runner samples do not establish a speedup. [Baseline run](https://github.com/shikhar-sahay/alloy/actions/runs/51122662864) · [Playback checkpoint run](https://github.com/shikhar-sahay/alloy/actions/runs/51295420503) · [Artwork checkpoint run](https://github.com/shikhar-sahay/alloy/actions/runs/51297531925)

The first production checkpoint run passed 34 of 35 tests. The failure was a 1000 Hz reading of −27.7 dBFS against −26.0 dBFS expected in the three-tab capture test. The unchanged commit passed all 35 tests on rerun with the same 0.8 dB tolerance. The cause of that single measurement deviation is unconfirmed. [First run](https://github.com/shikhar-sahay/alloy/actions/runs/51299552907/job/158470811955) · [Passing rerun](https://github.com/shikhar-sahay/alloy/actions/runs/51299552907/job/158474233870)

### M4 protection plan

Keep ordinary attenuation and mute at the channel level. Make digital amplification a separate opt-in, bounded control. Add bypassable bass and treble filters, equalization, channel compression and saved profiles before the mix. Meter input, pre-limiter mix and limiter output. Evaluate a final peak limiter after the summed master gain, with a reviewed ceiling, controlled attack and release, and tested transition behavior. Peak detection and metering must cover the combined output as well as individual channels.

Prove the ceiling on in-phase full-scale sources, impulses, swept tones, filter boosts, stereo and changes during capture. Measure clipping indicators, transient behavior, limiter latency, CPU and memory under load, and recovery from detach or failure. Physical listening levels depend on the output device and environment. Preserve AUD-017, AUD-013, AUD-014 and EQ-001 through EQ-015 as separate requirements. Investigate sample-rate matching and processing overhead in M4, then remeasure representative hardware in M8.

## M3 handoff

Use the [architecture](../ARCHITECTURE.md), [catalogue](../FEATURES.md#implementation-record), [testing strategy](../TESTING.md) and [roadmap](../ROADMAP.md#m3--core-media-centre). Carry the regression suite forward while completing grouped controls, eligible track navigation, activity indicators and update handling. The first download slice is user-authorized direct MP4 and WebM, with explicit permission, initiation, progress, cancellation, errors, history and filename handling. The [M3 contract](../ROADMAP.md#m3-direct-media-contract) defines exclusions, dependencies and acceptance criteria. M3 requires a separate assignment.
