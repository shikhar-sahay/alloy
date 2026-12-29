# ALLOY-M6.5-02 — Core experience hardening

## A. Verdict

The engineering checkpoint addresses confirmed defects in audio boost, direct-file saves, keyboard ownership and caption lifecycle. The platform and owner acceptance limits are below. M7 remains a separate assignment.

## B. Repository and environment

- Initial `main` was `d4088f0`. A normal fast-forward established the audit baseline at `10de1d376eef943c3bb16914a68c34cbea154c7c` (0.6.1). Both jobs in the [baseline Actions run](https://github.com/shikhar-sahay/alloy/actions/runs/52187979607) succeeded. The hosted browser log reports 198 passes.
- Work resumed at the synchronized `c07e2ef7a3439db516c2c6920995811b8c3f12e9` checkpoint. Nine related files were unstaged. There were no staged or untracked project files and no live milestone browser runner at recovery.
- Local testing uses Windows 11 build 26300, Node 22.24, npm 10.9.9, isolated Playwright Chromium 153 and Chrome for Testing 116. The Windows harness mutes browser audio. Physical audio and equivalent Windows recorded-output instrumentation were unavailable. There was about 4.4 GiB free on the test drive at the start.

## C. Findings

| Severity | Evidence and correction |
| --- | --- |
| P1 | A quiet passage at maximum boost left enough gain for a following −5.2 dBFS transient to reach 3.3 times full scale before the master limiter. The strip now caps added gain using the louder channel. The original regression test fails on the baseline. |
| P1 | A direct-file response that never sent headers could occupy the single active queue slot indefinitely. The reader now applies the same 60-second silence bound before the response headers as the disk stage applies between messages. |
| P1 | The Windows Chromium download manager identifies a validated AAC Blob as `audio/vnd.dlna.adts`. The worker treated it as the wrong type and deleted a completed copy. Its handoff check now recognizes this alias only for an AAC Blob already validated by Alloy. |
| P2 | A valid file was rejected when the first acknowledged data piece contained too little of its header. Staging now accumulates at most the first 64 bytes and validates a complete or final short prefix. |
| P2 | Concurrent publication and cancellation could leave a Blob URL created after cleanup. The file shelf marks cleanup before awaiting it and rechecks the same entry before assigning a Blob URL. Incoming pieces and lengths are bounded at the receiver. |
| P2 | The speed controller intercepted keys before document listeners could cancel them. The window listener now runs in the bubbling phase. |
| P1 | That change initially broke R when an Alloy control had focus in fullscreen. Both GitHub Actions and the isolated Windows checkout measured 1.1× after R. A focused control now dispatches once for its own player. The ordinary page handler still yields to the site. |
| P2 | A Show request waiting on a browser text-track load could recreate a caption layer after Hide. The latest request processed by the page agent owns the layer, and a superseded request returns `cancelled`. |

## D–F. Audio architecture, presets and state

The single 0–600% control retains ordinary attenuation through 100%, and existing loudness-limited lift above it. The boost can lift quiet samples only up to −3 dBFS. It adds no gain to a sample already above that threshold. The master limiter still covers the combined signal, with its existing −0.3 dBFS sample ceiling. Per-tab EQ, balance, mono, compression, ducking and mute remain independently controlled. Changes to the boost do not alter capture ownership, processor-failure recovery or settings persistence.

The starting implementation's Default, Voice Boost, Bass Boost and additional presets are settings for the same DSP. The earlier speech score was a band-based estimate. Physical intelligibility and listener preference still require owner acceptance. Retain the existing programme target provisionally and review it with the owner. A DSP ceiling concerns digital samples. Headphone and speaker levels depend on the whole physical chain.

The baseline slider fix sends directly from the originating event. All seven `level.spec.ts` cases passed at the audio checkpoint `96419f4`, including quiet and loud recordings, preset and mute behavior, view changes and immediate popup closure. The full run passed 198 browser cases and 391 unit and integration cases. Hardware volume and multi-surface interactions under extended human use remain acceptance checks. [Audio-checkpoint Actions run](https://github.com/shikhar-sahay/alloy/actions/runs/52454888080)

## G–H. Cross-origin saving and discovery

Only an existing player can supply a direct-file candidate. For a cross-origin candidate, the currently loaded media must declare anonymous CORS and have a query-free, fragment-free URL. The site must permit the browser to read the response, and the user must initiate Save and have permission to keep the media. The request sends no credentials or referrer and declines redirects. The browser can send the page origin for CORS. The content agent reads the file, the offscreen page stages it, and Chrome receives only the local Blob address. Cross-origin alternates, protected or opted-out players, and credentialled or segmented resources remain outside that policy.

Reported variants come from the player and its source list. Page-provided labels remain distinct from measured dimensions. The cross-origin transfer shows received bytes with an indeterminate total, since CORS can expose the wire size while hiding the content encoding. The agent inventories player elements and exposed text tracks without network scanning.

## I–K. Formats, large transfers and queue

The Windows Chromium matrix compared the saved files byte for byte with owned fixtures. General codec support remains browser- and platform-dependent.

| Container or format | Observed fixture result |
| --- | --- |
| MP4 and WebM | The loaded player supplied an eligible file. Both saved with the suggested extension and matching SHA-256. The loaded anonymous WebM also saved through CORS across two fixture origins. |
| QuickTime and Matroska | `.mov` and `.mkv` saved intact. The Matroska fixture wraps the same owned WebM segment in a Matroska EBML header and was observed playing before Save. |
| MP3, M4A, AAC, Ogg, FLAC and WebM audio | Each saved intact with its canonical extension even when the page title ended in `.mp4`. The AAC network MIME and bytes still have to validate before the Windows handoff alias applies. |
| WAV | The generated 440 Hz fixture saved as `.wav` and matched the SHA-256 of the fixture response. |

Windows Chromium verified 70 and 300 MiB by SHA-256, with staging and the offscreen page released. Free space on the test drive fell below 2 GiB during verification, so no near-limit attempt was made. The earlier Linux 1,000 MB result is historical. Staging is disk-backed, transfers at most one MiB at a time, and keeps a local Blob address alive through the Chrome copy. The disk can need room for two copies. Tests cover cancel, tab closure and worker termination. The DevTools quota override did not change the isolated extension's Origin Private File System estimate, so simulated low-quota refusal is unverified on Windows. No physical disk exhaustion was induced.

The queue remains first-in, first-out, with a single active transfer. It revalidates targets at the start of their turn. Pending requests do not restart automatically after worker interruption. Chrome knows the result of the final local copy.

The initial Windows queue case timed out while `Second.mp4` still showed `Waiting Next`. The initial cross-origin refusal case timed out with no media discovered. Both original cases passed in an isolated `c07e2ef` rerun, so the original timing was not reproduced. The queue test now observes the first file's hash before asking for the second failure, and the refusal test plays each distinctly titled resource before checking its own reason and absence of Save. These changes retain the ordering, refusal and integrity assertions. The two amended cases passed two consecutive focused repetitions.

## L–M. Audio-only export and advanced processing

For an eligible MP4 or QuickTime input the export copies the first supported compressed audio track into M4A. The fixture compares decoded PCM and duration with the original and observes that the result has no video. Fragmented files, protected audio, WebM, and unsupported layouts get a refusal. Wider remuxing, conversion, HLS and DASH remain separate proposals under [ADR-047](../DECISIONS.md#adr-047--advanced-processing-revisited).

## N–P. Speed, keyboard and timed text

The badge displays the browser-observed rate and calls the same exact player checks as other Alloy controls. With the keyboard overlay enabled, a page can claim a key by cancelling it or stopping propagation before it reaches the window. A site that handles a key without cancelling it can still conflict. The first release run found that pressing R while a fullscreen Alloy button held focus left the rate at 1.1×. The focused control now handles its keys directly for that video, while the window listener retains page precedence everywhere else. Decide the default after trying common site shortcuts and text entry. [First 0.6.2 Actions run](https://github.com/shikhar-sahay/alloy/actions/runs/52458450027)

The delayed WebVTT tests hold the browser's request while the user hides captions, selects a second language, replaces the source or withdraws site access. Hide, switching and withdrawal return `cancelled` for the older Show. Source replacement returns `stale-target`. The newer language stays selected after the old response, while hiding, replacing and withdrawing leave no overlay. The temporarily borrowed track mode is restored. Transcript navigation continues to use observed seeking tied to the current media, document and frame. Browser-exposed text and local WebVTT/SubRip are the supported inputs. Custom page overlays, automatic translation and dual caption layers remain outside the delivered scope.

## Q–T. Platform, sites and performance

Windows Chrome for Testing 116.0.5845.96 passed the three `minimum` cases for exact navigation and observed frames, native Picture-in-Picture and floating controls, real Incognito, and actual 200% zoom with focus restoration. Five focused cases also passed for CORS saves and refusals, redirect destinations, page-owned keys and caption supersession. Browser codec support remains limited to the configurations exercised. macOS, physical-device listening, and hardware media keys remain open.

The final keyboard build passed the three minimum cases again, plus all six focused cases including container and bare-video fullscreen. The standalone portable suite on Windows passed all 11 cases. The [test commands](../TESTING.md#m55-desktop-suites) show how to select these profiles.

The first Windows Chromium 153.0.8010.12 campaign on `c07e2ef` passed 103 of 109 cases. It recorded the two queue and discovery timing failures, the fullscreen defect, an embedded-player test that pressed the key before explicitly waiting for its overlay, a timeout during eight transcript accessibility scans, and a contrast result while auditing the Settings view. The corrected campaign passed all 109. The scans and contrast checks remain in place. The transcript matrix gets its own runtime budget, and the surfaces audit waits for finite UI animations to finish and prints each failing node and contrast summary.

On Windows Chromium 153.0.8010.12, `ALLOY_BROWSER_SUITE=real npm run test:browser` passed the signed-out smoke on the [MDN flower WebM](https://developer.mozilla.org/shared-assets/videos/flower.webm). The test observed seeking to 1 s, 1.5× playback, pause, a computed brightness adjustment, bookmark save, and native PiP entry and exit. The owned fixtures establish the download and cross-origin behavior. Other public players, captions and cross-origin saves remain unverified in real-site use.

The second optional smoke used the [MDN CC0 flower WebM](https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.webm). Alloy's on-video controls applied 1.1× in bare-video fullscreen, R restored 1×, and the explicitly saved WebM matched an independent SHA-256 of the public response. The mandatory CI suite continues to use local fixtures only.

The existing Linux baseline recorded roughly 2.8% of one core for one captured tab, 4.2% for four tabs, and 14.3% with effects and the EQ open. The new Windows staging timings are file-transfer results, separate from those audio CPU numbers. The added-delay and capture-start targets remain unmet based on prior recordings. No comparable new measured audio CPU result is claimed.

## U–X. Security, tests, catalogue and documentation

The manifest adds no permission. Optional downloads, Incognito Save refusal, origin-gated discovery, bounded opt-in history, and untrusted-media validation remain in place. The redirect fixture checks server-side destination hits independently of the failure UI. Windows native accessibility assertions cover their configured cases. Screen-reader and physical-device acceptance remain manual.

`npm run check` validates types, lint, formatting, internal documentation links, feature IDs, tests and the production build. Use the [testing commands](../TESTING.md) to separate Windows, Chrome 116, native Linux and optional real-site results. The catalogue retains 171 IDs and the milestone adds no new feature IDs. [ADR-048](../DECISIONS.md#adr-048--cross-origin-direct-files-use-page-cors) records the scoped download policy. ADR-040 and ADR-043 record the audio and key behavior; decisions about programme loudness, default keys and wider processing still belong to the maintainer.

Five focused Windows Chromium 153 tests passed on the 0.6.2 build: the no-headers timeout and queue continuation, the extended format matrix including AAC and WAV, missing CORS plus zero requests to the redirect destination, site-owned speed keys, and caption cancellation. The earlier AAC failure was reproduced with Chrome's exact MIME value in the download record before correcting the browser handoff.

Two later local `npm run check` attempts passed types, lint, format and docs, then hit Vitest's five-second limit on four CPU-heavy DSP cases each. A diagnostic rerun with a 45-second per-test timeout ran 390 of 391 successfully, with one DSP case still hitting the wall-clock budget. The test assertions and repository defaults stay intact. The published audio checkpoint passed the same DSP source under the unchanged hosted test configuration.

The resumption run again passed static checks and reproduced Windows wall-clock timeouts in the DSP fixture loops. Normalization and boost matrices now have separate cases with the same inputs, durations and signal assertions. The last default full run still reported two approximately 5.9-second DSP cases against Vitest's five-second limit. The repository limit and hosted commands stay intact. No production DSP changed after `96419f4`.

| Verification | Observed result |
| --- | --- |
| Windows static checks and production build | Types, lint, format and docs passed. The build produced version 0.6.2 in `dist/`. |
| Windows `npm test -- --maxWorkers=1 --testTimeout=90000` | All 402 unit and integration cases passed. The command changes the local diagnostic execution budget only. The standard `npm run check` run encountered the DSP wall-clock timeouts described above. |
| Windows `npm run test:browser` with `ALLOY_BROWSER_SUITE=windows` | 109 passed on the corrected production build. A supplemental five passed with added caption lifecycle and MP4 staging cleanup assertions. Three of those five are new to the configured suite. |
| Windows `ALLOY_BROWSER_SUITE=portable` | 11 passed, including same-origin integrity, authentication and redirect refusal, stale targets, and automated accessibility. |
| Windows Chrome for Testing 116 | 3 minimum and 6 focused cases passed. |
| Windows `ALLOY_BROWSER_SUITE=real` | Both signed-out MDN smokes passed. |
| First hosted 0.6.2 run on `c07e2ef` | 229 unit and 162 integration passed. Browser job passed 203 of 204 and reproduced the fullscreen reset defect. [Actions](https://github.com/shikhar-sahay/alloy/actions/runs/52458450027) |

## Y–Z. Delivery and owner acceptance

The major checkpoints are `96419f4` for transient audio protection, `b9fab25` for direct-file eligibility and staging, `379347d` for page key ownership and caption supersession, `c07e2ef` for the first 0.6.2 checkpoint, and `4dbed39` for fullscreen and focused controls. The [project status](../STATUS.md) and [main-branch CI runs](https://github.com/shikhar-sahay/alloy/actions/workflows/ci.yml?query=branch%3Amain) record further delivery evidence. The engineering recommendation is conditional on green CI for the delivered revision and the owner's acceptance. M7 remains unstarted.

Pull `main` with `git pull --ff-only origin main`, install with `npm ci`, and run `npm run build`. Load or reload `dist/` as the unpacked extension in `chrome://extensions` and refresh the media tabs. Before authorizing M7, the owner should check these workflows:

1. At a comfortable physical volume, try neutral, Voice Boost and Bass Boost on familiar speech and music. Change the slider and immediately close the popup, then check that the accepted value is shown when reopening. Check mute, reset and stop.
2. Try permitted direct files and a known anonymous CORS file, then cancel a larger save and confirm the next one works. Export a track from a compatible video you own and play the resulting M4A.
3. Use the speed badge and S, D, R and V in ordinary, fullscreen and embedded playback. Try a site with conflicting shortcuts, a textbox and a non-US layout. Decide whether page keys should start enabled.
4. Switch and hide captions during loading, seek from a transcript row, and confirm an exported track where permitted. Check the side panel at 200% zoom and with keyboard navigation. Open native PiP and floating controls, then close them and check that playback follows your intent.

For M7, read the [roadmap](../ROADMAP.md#m7--intelligent-utilities-and-personalization), the [M6 integration contract](../M6-INTEGRATION.md), the [architecture](../ARCHITECTURE.md), and [privacy rules](../PRIVACY.md). For CFG-001, start with `src/sidepanel/SpeedSettings.tsx` and `src/core/speed.ts`. Workflow actions should reuse exact media targets, capability checks and observed outcomes from `src/background/tabs.ts`. Commands and scenes need visible permission and ownership rules. Use the existing settings and local storage owners for CFG-002 and CFG-006. A library feature that keeps transcript quotations needs a retention decision first. Keep ADR-048's explicit save boundary when combining actions into workflows.
