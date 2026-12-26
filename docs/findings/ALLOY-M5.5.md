# ALLOY-M5.5 — Platform hardening

Baseline `92952eef38a1af09bdd43a19a97c552a329fdfb0`, version 0.5.0. The independent audit recorded 301 unit and integration tests, 146 browser tests and both hosted jobs passing on that revision. M5.5 delivers corrective work and a shared contract for future callers. M6 product implementation has not started.

## Audit corrections

| Finding | Production change and regression |
| --- | --- |
| M5-02-01 | Automatic bookmark seek requires the original worker-observed document and media instance. A reopened or replacement player requires explicit selection. Requests use unique operation IDs and check the live tab and address before dispatch. Integration tests exercise delayed discovery, exact selection and obsolete generations. |
| M5-02-02 | The save dialog shows the retained address. Version 2 removes credentials, all queries and fragments and preserves useful legacy records, titles and positions. Paths and titles remain potentially private. Unit and browser cases verify migration or persisted output with synthetic inputs. |
| M5-02-03 | Final frame presentation must agree with the adjacent candidate. Pending frame callbacks cancel on replacement, resume or a new step. Deterministic tests check missing final evidence and cancellation. |
| M5-02-04 | Restores only declarations whose value and priority still match Alloy's write. Verifies computed filters and transforms. Existing composed-picture, reset, site takeover and withdrawal tests remain applicable. |
| M5-02-05 | Stalls stop timer churn. Active seek ranges are revalidated, invalid landing attempts are bounded, and cancellation removes timers. Deterministic tests cover stalled scheduling and landing before A. |
| M5-02-06 | Applies remembered playback only to the live top-level origin and document in an ordinary window, against the current preference generation. The injected application checks origin again. |
| M5-02-07 | Floating controls explicitly follow the tab's current player. Player changes replace the control instance, same-tab opens reuse the window, and source closure is checked before creation. |
| M5-02-08 | A shortcut consumes the key only when the action is eligible in the focused Alloy view. Saving by shortcut opens the same review dialog as the pointer path. |

[The M6 integration contract](../M6-INTEGRATION.md) describes the exact navigation interface. It requires current identity, reachability and observed completion and rejects stale generations before dispatch. This is an internal contract for subtitles, transcripts or other future timestamp clients.

## Platform evidence and remaining acceptance

Windows has separate portable and native suites. The native suite includes existing deterministic library, playback, floating and accessibility coverage without requiring the Linux speaker. A dedicated minimum-browser suite uses WebM fixtures. A real Incognito case enables the extension in its temporary profile, restarts Chromium, tests bookmark and remembered playback and audio write refusal, and compares durable storage before and after.

The Linux recorded-output job remains the reference for physical-output-style assertions. Windows process-tree WASAPI loopback could isolate a specific browser process tree using an OS-native helper, but a reproducible source-built helper and renderer/audio-process attribution have not been validated. System-wide loopback and microphone input are outside the harness. No Windows recorded-output results are claimed. [Microsoft application loopback documentation](https://learn.microsoft.com/en-us/samples/microsoft/windows-classic-samples/applicationloopbackaudio-sample/)

The prior Windows audit exercised MDN's direct HTML5 flower sample. Only this one external player is covered by the optional smoke test. YouTube, Shorts, playlists, custom players, hardware keys, actual screen readers, and macOS require separate acceptance. M4-02's latency and capture-start measurements still apply. There are no changes to gain limits, capture ownership, processor recovery, group mute, manifest permissions or direct-download transport.

## Validation record

- Environment: Windows 11 Home Single Language build 26300, Node 22.24.0, npm 10.9.9, Chromium 153.0.8010.12 and Chrome for Testing 116.0.5845.96. No PulseAudio recorder or Windows native compiler toolchain was available. The installed .NET launcher reported no SDK.
- At the implementation checkpoint, the Windows allocation grew from 11 portable tests to 46 and the full 46 passed. An earlier run exposed a live-build copy race and a character-encoding regression in speed labels. The test runner now snapshots the built extension once, and the corrected label assertions passed. The follow-up adds a real tab-zoom check and raises the Windows allocation to 47.
- `npm ci` and `npm run check` passed. The follow-up checks cover 309 unit and integration tests, documentation links, all 171 feature IDs, and the 0.5.1 production build. No feature status promotion was made; 83 Tested, five Implemented with gaps, and 83 Planned remain.
- Chrome for Testing 116.0.5845.96 passed all three minimum-suite cases and two portable cases. These cover observed frame stepping, native PiP, window reuse across a worker restart, real Incognito refusals including download, actual 200% zoom and focus return, applied speed and stale-target/live-seek handling. The earlier stale-target teardown timeout did not recur in this run. Chromium 153 also passed the actual zoom and focus check.
- Windows Chromium 153 loaded [MDN's direct WebM sample](https://developer.mozilla.org/shared-assets/videos/flower.webm) in the optional suite. It confirmed observed seek, 1.5x, play, pause, picture change, explicit bookmark save and native PiP. The first attempt timed out identifying a tab by title; the rerun identified the actual Chrome tab by its granted URL and passed.
- Ready to integrate M6 against the documented contracts after the delivered revision's hosted regression checks pass. Broad compatibility and owner acceptance remain open.
- The Linux benchmark now includes idle and ordinary-media observations and reports browser, OS, sample interval and fixture alongside its existing process measurements. The stall timer and callback cleanup have deterministic checks. No comparative Windows CPU or recorded-audio result is claimed.

## Owner acceptance

Review the retained address and try opening a bookmark after a playlist or source change. Verify explicit player selection, announcing success or refusal, and focus return after closing the save dialog. Verify native toolbar and docked-panel activation on supported Chrome versions. Check focus, zoom and speech output with the owner's screen reader. Use the Linux recorded suite and the procedure in [Testing](../TESTING.md) for comparable audio and performance evidence.
