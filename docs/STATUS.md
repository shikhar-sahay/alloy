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
| [ALLOY-M4](findings/ALLOY-M4.md) | Complete within verified scope | Protected audio engine, equalizer, profiles, dynamics, focus and ducking, live meters, remembered sites, and the new Mixer. |
| [ALLOY-M4-02](findings/ALLOY-M4-02.md) | Complete within verified scope, owner acceptance pending | Audit findings corrected: recovery from failed audio processors, focus and mute ownership, remembered-site privacy, and about half the processor time. |
| [ALLOY-M5](findings/ALLOY-M5.md) | Complete within verified scope, owner acceptance pending | Repeat, exact frame steps, picture controls, remembered speeds and pictures, bookmarks, playback keys, complete native Picture-in-Picture, and floating controls. |
| [ALLOY-M5.5](findings/ALLOY-M5.5.md) | Owner acceptance pending | Bookmark safety, exact timestamp navigation, playback corrections and Windows browser coverage. See the findings for evidence and remaining checks. |
| [ALLOY-M6](findings/ALLOY-M6.md) | Complete within verified scope, owner acceptance pending | Download queue, text tracks with export, conversion, timing and look, a searchable transcript, and five separate decisions on advanced processing. |
| [ALLOY-M6.5](findings/ALLOY-M6.5.md) | Complete within verified scope, owner acceptance pending | One level slider to 600% with a bounded boost, measured presets, detected media with more formats and files up to 2 GB, only the sound of a file, a speed control on videos with page keys, and three fixes to M6. |
| [ALLOY-M6.5-02](findings/ALLOY-M6.5-02.md) | Owner acceptance pending | Hardened sudden audio peaks, direct-file staging and browser handoff, page-key ownership and caption supersession. Eligible anonymous cross-origin direct files use page CORS. |

Version 0.6.2 builds to `dist/` and loads in Chrome. [105 of 171 features](FEATURES.md#implementation-record) have production code. The implementation record marks 101 Tested and four Implemented with part of the evidence or scope missing. The other 66 are planned. All existing IDs are retained. The M1 experiment stays separate from the product.

M6.5-02 verified 109 cases in the Windows Chromium 153 campaign, five focused caption and export checks, 11 standalone portable cases, nine Chrome 116 cases and two signed-out MDN smokes. The [findings](findings/ALLOY-M6.5-02.md) distinguish the overlapping suites. Readiness for M7 is conditional on the delivered revision's hosted jobs and owner acceptance. M7 remains unstarted.

## What works

- Find audio and video in the current tab, or in all tabs once the user allows site access.
- Play, pause, seek within the player's actual range, skip, request 0.1×–16× speeds, open Picture-in-Picture and jump to the tab.
- Repeat all of a video or a marked part of it, step by single frames, and keep pitch at other speeds.
- Change brightness, contrast, color, rotation and mirroring of one video, and get the original back exactly.
- Bookmark a moment and return to it later, in an open tab or a new one. Remember a speed or picture for a site.
- Control one tab from a small window of its own, and most playback from the keyboard.
- Pause, resume, play and mute several tabs together, with an outcome for each. Previous and next where a site offers them, once turned on.
- See the speed on each video and change it there, or with S, D and R on the page.
- List the video, audio, streams and text tracks of open tabs, with search, filters, stills and what is known about each.
- Save eligible direct files up to 2 GiB, eligible same-origin versions, or the sound of a compatible MP4 or QuickTime. An anonymous loaded file from another origin requires browser CORS. Downloads have progress, cancel, safe names and an opt-in history. Queue entries are read one at a time.
- Read the subtitles and captions a page gives its player as a transcript. Search it, and press a segment to go there.
- Shift captions, change how Alloy shows them, open a WebVTT or SubRip file of your own, and save text as WebVTT, SubRip or plain text where that is allowed.
- Set each tab's level from 0 to 600% with one slider and a mute, and all managed tabs with a master level. Above 100% quiet sound is lifted and loud sound is left alone.
- Pick a sound preset with one press: Default, Voice Boost, Bass Boost, and four more in the Mixer.
- Shape each tab with an eight-band equalizer, bass and treble, compression, even loudness, balance and mono, and the mix with a tone of its own. Bypass any of it.
- Save, rename, delete, export and import profiles, and let Alloy remember the sound of a site.
- Bring one tab forward while the other managed tabs are turned down, without touching anyone's mute or volume.
- See measured levels and a live spectrum. A limiter keeps every sample of the mix at or below −0.3 dBFS.
- Return to normal sound on stop, tab close, failure, or when the tab goes to another site.
- Settings for skip length, track buttons, starting volume, theme, artwork, site and download access, and reset.

## Measured limits

| Objective | Recorded output on Linux | Met |
| --- | --- | --- |
| Added delay under 50 ms | 74 to 82 ms | No |
| Start gap under 100 ms | Median 140 ms and up to 230 ms. About 95 ms of it is Chrome, between opening the stream and its first sound | No |
| No sample above −0.3 dBFS | None, with input up to 24 dB over full scale | Yes |
| Restoration in every tested ending | Yes, including an extension update and audio processors that fail | Yes |
| No streams left behind | None after 10 restarts, or with several sessions | Yes |
| Idle use | The worker sleeps after 29 s, measured in M2. An open Downloads view asks Chrome for progress only while a file is being saved | Yes |

These measurements use a virtual speaker. One tab at 100% takes about 3% of one core and four take 4%, no more than before M6.5. Four tabs at 600% take 6%, and with Voice Boost 9%. No budget has been agreed. [Performance](findings/ALLOY-M6.5.md#performance)

## Limits of the evidence

- M6.5-02 adds Windows Chromium 153, focused Chrome 116, and two signed-out MDN direct-media smokes. The tested scope and remaining compatibility, performance and physical-device checks are in the [M6.5-02 findings](findings/ALLOY-M6.5-02.md).
- M6.5 was tested on owned fixtures in Chrome 159 on Linux. No real site was tried and nobody has listened to the presets. [Limits](findings/ALLOY-M6.5.md#limits)
- M6 was tested on owned fixtures in Chrome 159 on Linux. No real site was tried, and many large sites draw captions that Alloy cannot read. Chrome 116, Windows and macOS were not run for M6 itself. [Limits](findings/ALLOY-M6.md#limits)
- M5.5 adds owned-fixture coverage on Windows Chromium, a focused Chrome 116 path, and isolated MDN and Wikimedia checks. Broad real-site compatibility, macOS, hardware media keys and screen readers remain open. [Evidence](findings/ALLOY-M5.5.md)

- M3-02 verified owned direct files on Windows Chromium 153 and group playback on two public Wikimedia media documents. YouTube, Shorts, public queues, and native macOS are still open. [Audit evidence](findings/ALLOY-M3-02.md#windows-and-public-media)
- Public YouTube and Shorts checks in M2-02 covered play, pause and resume in one sample each. Broad site compatibility remains open.
- Chrome 116.0.5845.96 passed a Windows smoke test in M2-02 for discovery, play, pause, seeking and rate.
- The M3-02 Chrome 116 smoke passed group and track fixtures and a WebM save. That test build could not decode the H.264 fixture. Native minimum-version capture and dialogs remain open.
- Nobody has listened to M4 or M4-02. Their evidence is measured on synthetic sound and recorded from a virtual speaker, in Chrome 159 and hosted Chromium on Linux only.
- Physical devices, native macOS rendering, the site-access prompt, screen readers, long sessions, broader Incognito lifecycle and tab discard still need coverage. [Manual checks](TESTING.md#checks-that-need-a-person)

## Decisions for the maintainers

1. Keep the maintainer approvals in [ADR-017 to ADR-020](DECISIONS.md#adr-017--group-actions-name-their-targets-and-report-each-outcome). Track commands remain off by default and downloads are provisionally approved within the narrower direct-file boundary.
2. Review [ADR-021 to ADR-027](DECISIONS.md#adr-021--volume-mute-focus-and-capture-have-separate-owners), which the implementing agent chose. The 100% ceiling of ADR-022 was replaced in M6.5, see item 6.
3. Agree the release browser and hardware matrix after fuller minimum-version and manual testing.
4. Decide what should happen to tabs muted with Alloy when it updates. Chrome lifts those mutes. Keeping them would mean storing tab numbers across the update and muting again. [Ownership](findings/ALLOY-M4-02.md#group-mute-ownership)
5. Review [ADR-028 to ADR-032](DECISIONS.md#adr-028--repeats-frames-and-pictures-live-in-the-page-agent), which the implementing agent chose for M5. In particular, whether floating controls that cannot stay on top are good enough until Document Picture-in-Picture is taken up.
6. Review the proposed programme loudness stop ([ADR-040](DECISIONS.md#adr-040--one-slider-and-a-boost-that-stops-at-a-loudness)), the page-key default ([ADR-043](DECISIONS.md#adr-043--page-keys-are-taken-only-when-they-did-something)), more formats and versions ([ADR-044](DECISIONS.md#adr-044--detected-media-is-a-list-of-what-players-report-with-more-formats-and-versions)), audio-only export ([ADR-046](DECISIONS.md#adr-046--the-sound-of-a-file-copied-and-not-converted)), and the anonymous direct-file policy ([ADR-048](DECISIONS.md#adr-048--cross-origin-direct-files-use-page-cors)). Segmented media and conversion remain separate proposals under [ADR-047](DECISIONS.md#adr-047--advanced-processing-revisited).
7. Review [ADR-035 to ADR-038](DECISIONS.md#adr-035--the-queue-lives-in-the-workers-memory), which the implementing agent chose for M6. In particular, whether a player that turned off saving should also refuse to give its text.
8. Choose a software license and a private security contact.

## Next step

The owner reviews the [M6.5-02 evidence and acceptance checklist](findings/ALLOY-M6.5-02.md), and the remaining checks of [M6](findings/ALLOY-M6.md#owner-acceptance), [M5](findings/ALLOY-M5.md#owner-acceptance) and [M4-02](findings/ALLOY-M4-02.md#owner-acceptance) if still open. M7 needs its own assignment.

1. Read [AGENTS.md](../AGENTS.md) and the [M6.5 findings](findings/ALLOY-M6.5.md). For M7, note that TRN-006 needs a decision on keeping a quotation, because [no text is stored today](DECISIONS.md#adr-036--text-is-read-on-demand-and-kept-nowhere), and that CFG-001 can build on the key picker in `sidepanel/SpeedSettings.tsx`.
2. Test authorized real-site workflows alongside owned fixtures. Keep exact navigation bound to verified media targets, as the [integration contract](M6-INTEGRATION.md) says.
3. Keep repeats, picture changes, captions and the speed control in the page agent, and every record behind `Preferences`.
4. Keep the limiter in the only path to the output and the boost before it. Keep `ask` in `content/files.ts` the only request for a file.
