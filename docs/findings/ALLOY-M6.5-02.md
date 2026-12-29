# ALLOY-M6.5-02 — Core experience hardening

## A. Verdict

The engineering checkpoint addresses confirmed defects in audio boost, direct-file saves, keyboard ownership and caption lifecycle. The platform and owner acceptance limits are below. M7 remains a separate assignment.

## B. Repository and environment

- Initial `main` was `d4088f0`. A normal fast-forward established the audit baseline at `10de1d376eef943c3bb16914a68c34cbea154c7c` (0.6.1). Both jobs in the [baseline Actions run](https://github.com/shikhar-sahay/alloy/actions/runs/52187979607) succeeded. The hosted browser log reports 198 passes.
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
| P2 | A Show request waiting on a browser text-track load could recreate a caption layer after Hide. The latest request processed by the page agent owns the layer, and a superseded request returns `cancelled`. |

## D–F. Audio architecture, presets and state

The single 0–600% control retains ordinary attenuation through 100%, and existing loudness-limited lift above it. The boost can lift quiet samples only up to −3 dBFS. It adds no gain to a sample already above that threshold. The master limiter still covers the combined signal, with its existing −0.3 dBFS sample ceiling. Per-tab EQ, balance, mono, compression, ducking and mute remain independently controlled. Changes to the boost do not alter capture ownership, processor-failure recovery or settings persistence.

The starting implementation's Default, Voice Boost, Bass Boost and additional presets are settings for the same DSP. The earlier speech score was a band-based estimate. Physical intelligibility and listener preference still require owner acceptance. Retain the existing programme target provisionally and review it with the owner. A DSP ceiling concerns digital samples. Headphone and speaker levels depend on the whole physical chain.

The baseline slider fix sends directly from the originating event. All seven `level.spec.ts` cases passed at the audio checkpoint `96419f4`, including quiet and loud recordings, preset and mute behavior, view changes and immediate popup closure. The full run passed 198 browser cases and 391 unit and integration cases. Hardware volume and multi-surface interactions under extended human use remain acceptance checks. [Audio-checkpoint Actions run](https://github.com/shikhar-sahay/alloy/actions/runs/52454888080)

## G–H. Cross-origin saving and discovery

Only an existing player can supply a direct-file candidate. For a cross-origin candidate, the currently loaded media must declare anonymous CORS and have a query-free, fragment-free URL. The site must permit the browser to read the response, and the user must initiate Save and have permission to keep the media. The request sends no credentials or referrer and declines redirects. The browser can send the page origin for CORS. The content agent reads the file, the offscreen page stages it, and Chrome receives only the local Blob address. Cross-origin alternates, protected or opted-out players, and credentialled or segmented resources remain outside that policy.

Reported variants come from the player and its source list. Page-provided labels remain distinct from measured dimensions. The cross-origin transfer shows received bytes with an indeterminate total, since CORS can expose the wire size while hiding the content encoding. The agent inventories player elements and exposed text tracks without network scanning.

## I–K. Formats, large transfers and queue

The matrix uses owned MP4, WebM, QuickTime, Matroska, MP3, M4A, AAC, Ogg, FLAC, WAV and WebM-audio fixtures. The new Matroska fixture replaces the EBML DocType of the owned WebM segment and covers one playable codec combination. WAV verification now compares the file hash. General codec support remains browser- and platform-dependent.

Windows Chromium verified 70 and 300 MiB by SHA-256, with staging and the offscreen page released. The prior Linux 1,000 MB result is historical. The configured 2 GiB boundary and forced disk-exhaustion behavior remain unmeasured. Staging is disk-backed, transfers at most one MiB at a time, and keeps a local Blob address alive through the Chrome copy. The available disk can need room for two copies. Tests cover cancel, tab closure and worker termination. Browser shutdown and quota pressure need further platform evidence.

The queue remains first-in, first-out, with a single active transfer. It revalidates targets at the start of their turn. Pending requests do not restart automatically after worker interruption. Chrome knows the result of the final local copy.

## L–M. Audio-only export and advanced processing

For an eligible MP4 or QuickTime input the export copies the first supported compressed audio track into M4A. The fixture compares decoded PCM and duration with the original and observes that the result has no video. Fragmented files, protected audio, WebM, and unsupported layouts get a refusal. Wider remuxing, conversion, HLS and DASH remain separate proposals under [ADR-047](../DECISIONS.md#adr-047--advanced-processing-revisited).

## N–P. Speed, keyboard and timed text

The badge displays the browser-observed rate and calls the same exact player checks as other Alloy controls. With the keyboard overlay enabled, a page can claim a key by cancelling it or stopping propagation before it reaches the window. A site that handles a key without cancelling it can still conflict. Keep the existing configuration during review and decide the default after trying common site shortcuts and text entry.

The delayed WebVTT fixture issues Hide while the browser is still loading captions, then verifies that the earlier request cannot recreate the layer. Site track mode is restored. Transcript navigation continues to use observed seeking tied to the current media, document and frame. Browser-exposed text and local WebVTT/SubRip are the supported inputs. Custom page overlays, automatic translation and dual caption layers remain outside the delivered scope.

## Q–T. Platform, sites and performance

The starting Windows checks covered standard authorized download, real Incognito refusal, variants, cookie and redirect handling, and stale targets. Chrome 116 baseline covered the three cases in the `minimum` suite. Chrome 116 has limited codec support in the tested build. macOS, physical-device listening, and hardware media keys remain open.

Owned fixtures are the repeatable compatibility evidence. The optional MDN smoke exercises one public direct WebM source. A result for one media file does not establish compatibility with major script-driven players or their captions.

The existing Linux baseline recorded roughly 2.8% of one core for one captured tab, 4.2% for four tabs, and 14.3% with effects and the EQ open. The new Windows staging timings are file-transfer results, separate from those audio CPU numbers. The added-delay and capture-start targets remain unmet based on prior recordings. No comparable new measured audio CPU result is claimed.

## U–X. Security, tests, catalogue and documentation

The manifest adds no permission. Optional downloads, Incognito Save refusal, origin-gated discovery, bounded opt-in history, and untrusted-media validation remain in place. The redirect fixture checks server-side destination hits independently of the failure UI. Windows native accessibility assertions cover their configured cases. Screen-reader and physical-device acceptance remain manual.

`npm run check` validates types, lint, formatting, internal documentation links, feature IDs, tests and the production build. Use the [testing commands](../TESTING.md) to separate Windows, Chrome 116, native Linux and optional real-site results. The catalogue retains 171 IDs and the milestone adds no new feature IDs. [ADR-048](../DECISIONS.md#adr-048--cross-origin-direct-files-use-page-cors) records the scoped download policy. ADR-040 and ADR-043 record the audio and key behavior; decisions about programme loudness, default keys and wider processing still belong to the maintainer.

Five focused Windows Chromium 153 tests passed on the 0.6.2 build: the no-headers timeout and queue continuation, the extended format matrix including AAC and WAV, missing CORS plus zero requests to the redirect destination, site-owned speed keys, and caption cancellation. The earlier AAC failure was reproduced with Chrome's exact MIME value in the download record before correcting the browser handoff.

Two later local `npm run check` attempts passed types, lint, format and docs, then hit Vitest's five-second limit on four CPU-heavy DSP cases each. A diagnostic rerun with a 45-second per-test timeout ran 390 of 391 successfully, with one DSP case still hitting the wall-clock budget. The test assertions and repository defaults stay intact. The published audio checkpoint passed the same DSP source under the unchanged hosted test configuration.

## Y–Z. Delivery and owner acceptance

See the [project status](../STATUS.md), `git log`, and the Actions run for the delivered commit for release evidence. Before authorizing M7, the owner should check these workflows in an unpacked production build:

1. At a comfortable physical volume, try neutral, Voice Boost and Bass Boost on familiar speech and music. Change the slider and immediately close the popup, then check that the accepted value is shown when reopening. Check mute, reset and stop.
2. Try permitted direct files and a known anonymous CORS file. Confirm the expected extension, file contents, progress, cancel and queue recovery. Check that a site opt-out produces a clear explanation.
3. Use the speed badge in ordinary, fullscreen and embedded playback. Test a site that uses the same keys, a textbox and a non-US layout. Decide whether page keys should start enabled.
4. Switch and hide captions during loading, seek from a transcript row, and confirm an exported text file where the player permits it. Check the side panel at 200% zoom and using keyboard navigation.
