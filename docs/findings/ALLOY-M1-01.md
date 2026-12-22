# ALLOY-M1-01 findings

**Question** Can Alloy provide reliable, explicitly activated, independent audio control across browser tabs under Chrome Manifest V3?

**Answer** Yes, in the tested conditions. Three tabs were captured at once, each with its own gain and mute, and ordinary audio returned after every ending tested. The measured cost is 66 to 81 ms of added delay and a gap of 0.1 to 0.2 s when capture starts. The result covers one Chrome version on Linux with a virtual audio device. Shikhar has since [confirmed the core behavior by ear on Windows](#human-validation-on-windows). macOS, physical Linux devices and several device changes are [still pending](#pending-human-verification).

Reproduce with the [experiment README](../../experiments/mv3-media-spike/README.md). Every observation below comes from [results/latest.json](../../experiments/mv3-media-spike/results/latest.json) unless marked as documentation.

## Environment and method

| Item | Value |
| --- | --- |
| Date | 2026-12-22 |
| Browser | Chrome for Testing 159.0.8154.112, headed, new profile per group, Developer mode on |
| System | Linux 6.18 x86-64, 2 virtual cores, no GPU, run as root without the Chrome sandbox |
| Audio | PulseAudio null sink at 48 kHz, recorded from its monitor |
| Extension permissions | `activeTab`, `tabCapture`, `offscreen`, `scripting`, `storage`. No host access except where stated |
| Fixtures | Owned tones at -20 dBFS, an FFmpeg test-pattern clip, and local pages on two origins |
| Capture trigger | Real key presses sent through the X server. No activation or autoplay bypass flag |
| Measurement | Level of each tone in what the output device received, median of 50 ms frames. Silent means below -60 dBFS |

Playback in fixtures is started by a simulated page click, and the control page sends the same messages as the popup. The suite was run in full on 2026-12-22 for M1 with 106 checks, at the start of M2 with 114, and after the M2 build with the same 114. No run had a failure. Figures below are from the second run unless a range is given. The results file holds the third. As a control, removing the call that stops the tracks made group E fail, because the stopped tab stayed silent.

**Statuses** Verified · Partially Verified · Not Supported in Tested Conditions · Inconclusive · Not Tested · Pending Human Verification. Verified means reproduced in the environment above.

## Summary

| Area | Investigation and features | Status | Result |
| --- | --- | --- | --- |
| [A. Single-tab capture](#a--single-tab-capture) | F-AUD, F-MV3, INT-004, INT-006 | Verified | Needs a user invocation per tab. Shortcut and popup both work. |
| [B. Routing](#b--audio-routing) | F-AUD, AUD-003, MED-009 | Verified | Capture silences the tab until rerouted. Native mute has no effect while captured. |
| [C. Volume](#c--independent-volume) | AUD-002, EQ-008 | Verified | Gain is accurate to 0.5 dB from 10% to 200%. |
| [D. Restoration](#d--audio-restoration) | AUD-018 | Verified | Audio returned in every case, including crashes. |
| [E. Several tabs](#e--multiple-tabs) | AUD-002, AUD-001 | Verified for 3 tabs | Fully independent. Four tabs ran in the cost test. |
| [F. Lifecycle](#f--lifecycle-and-recovery) | F-MV3 | Verified | Audio continues with no service worker. State is rebuilt on wake. |
| [G. Cost](#g--performance) | F-AUD | Partially Verified | Early figures from one small virtual machine. |
| [Media discovery](#media-discovery-and-playback) | F-DISC, F-PLAY | Verified on fixtures | Elements, shadow roots and permitted frames work. Audio with no element does not. |
| [Picture-in-Picture](#secondary-investigations) | F-PIP | Partially Verified | Native PiP opens from the shortcut and popup. Document and automatic PiP are documentation only. |
| [Downloads, text tracks, segmented streams](#secondary-investigations) | F-DLD, F-SUB, F-SEG | Not Tested | Documentation and policy review only. |

## A — Single-tab capture

- **Question** What lets the extension capture a chosen tab?
- **Steps** Request capture with no invocation, then by shortcut, then from the popup.
- **Expected** Refusal until the user invokes the extension on that tab.
- **Observed** With no invocation Chrome refuses: "Extension has not been invoked for the current page". A shortcut press, or opening the popup and clicking, starts capture. Closing the popup does not stop it. Stopping and starting again on the same page needs no new gesture. Host access does not replace the invocation. A second request for a captured tab fails with "Cannot capture a tab with an active stream."
- **Unexpected** A shortcut press on `chrome://version` started a capture, although Chrome's error text says Chrome pages cannot be captured. The page was silent, so only the start was observed.
- **Architecture** Ask for the stream id in the worker and use it at once in the offscreen document. Serialize starts. The product should decline browser pages itself.
- **Security and privacy** Consent is per tab and enforced by Chrome. Chrome also marks the captured tab in the tab strip.
- **Confidence** High. **Uncertain** Toolbar click, context menu, incognito, and suggested shortcuts, which Chrome did not assign when the extension was loaded from the command line.
- **References** [Tab Capture](https://developer.chrome.com/docs/extensions/reference/api/tabCapture) · [activeTab](https://developer.chrome.com/docs/extensions/develop/concepts/activeTab)

## B — Audio routing

- **Question** What happens to ordinary output, and can processed audio replace it?
- **Steps** Compare levels uncaptured, captured with a Web Audio path, and captured without one. Repeat with native mute and element volume.
- **Expected** Capture silences the tab, as documented, until audio is routed to a destination.
- **Observed**

| Condition | Level |
| --- | --- |
| Uncaptured | -20 dBFS |
| Captured, routed through a gain of 1 | -20 dBFS, no doubling |
| Captured, not routed | Silent |
| Track stopped, nothing else done | -20 dBFS |
| Captured, tab natively muted | **-20 dBFS, still audible** |
| Same tab after capture stops | Silent, the mute applies again |
| Element volume 50% and gain 50% | -32 dBFS, they multiply |

The three volume controls are therefore different things:

| Control | Acts on | While captured |
| --- | --- | --- |
| Native tab mute | Chrome's own output for the tab | No audible effect |
| `HTMLMediaElement.volume` | One element, before capture | Works, and the page can see and change it |
| Web Audio gain | Everything the tab plays, after capture | Works, invisible to the page, can exceed 100% |

- **Architecture** For a captured tab, mute must be done in the graph. When a natively muted tab is captured it becomes audible, so read `mutedInfo` first and start with the graph muted. See [ADR-010](../DECISIONS.md#adr-010--mute-captured-tabs-in-the-audio-graph).
- **Security and privacy** No recording exists in the experiment. Samples only pass through the graph.
- **Confidence** High. **Uncertain** Chrome may change how mute and capture interact, so keep the check in regression tests. Stereo and surround layouts were not measured.
- **References** [Tab Capture, preserving system audio](https://developer.chrome.com/docs/extensions/reference/api/tabCapture)

## C — Independent volume

- **Question** Is gain accurate, stable and reversible?
- **Steps** Set 100, 50, 25, 10, 100 and 200%, mute, unmute, make 100 rapid changes, restart 10 times, and stop.
- **Expected** Level changes by 20·log10(gain).
- **Observed** Every step was within 0.5 dB. Mute is silent and unmute returns to the previous gain. Requests above 200% are clamped. The level was correct after the rapid changes, after the restarts, and after stopping.
- **Limits** 200% was tested on a quiet tone. Clipping, limiting and safe listening levels are **Not Tested**, so AUD-017 and EQ-011 stay in discovery. Freedom from clicks during changes was not measured.
- **Architecture** One gain node per tab, with mute stored separately from gain, and short ramps.
- **Security and privacy** Bound gain in the audio context, not only in the UI.
- **Confidence** High for level.
- **References** [GainNode](https://developer.mozilla.org/en-US/docs/Web/API/GainNode)

## D — Audio restoration

- **Question** Does ordinary audio come back however capture ends?
- **Steps** Capture at 25%, trigger each ending, then measure.
- **Expected** Baseline returns and state is reported correctly.

| Event | Audio afterwards | State shown | Recovery needed |
| --- | --- | --- | --- |
| User stops, by popup message or shortcut | Restored | inactive | None |
| Reload | Still captured, gain kept | processing | None |
| Same-origin navigation | Still captured, gain kept | processing | None |
| Cross-origin navigation | Still captured, gain kept | processing | None. After a stop, restarting needs a new gesture |
| Tab closes | Silent, resources released | none | None |
| Captured page crashes, then reloads | Still captured, gain kept | processing | None. Stop restores |
| Audio document closed without cleanup | Restored | interrupted | User starts again |
| Graph fails after the stream is acquired | Restored | error, with reason | User retries |
| Extension reloads | Restored | none | User starts again |
| Extension process crashes | Restored | none, the extension is dead | **User must reload the extension.** The shortcut did not revive it |

- **Architecture** Chrome releases the tab whenever the stream dies, so no case left a tab stranded in silence. The one dangerous state is a live track with no route to the output, so any failure after acquisition must stop the tracks first.
- **Security and privacy** Capture outlives navigation to a different site. That exceeds what a user may think they agreed to, and needs a product decision. See [ADR-012](../DECISIONS.md#adr-012--capture-across-navigation).
- **Confidence** High. **Uncertain** Browser crash, system sleep, output device changes, tab discard, and disabling the extension, which was not separately tested.
- **References** [Tab Capture](https://developer.chrome.com/docs/extensions/reference/api/tabCapture), which documents that capture persists across navigation

## E — Multiple tabs

- **Question** Can several tabs be controlled independently?
- **Steps** Capture tones of 440, 1000 and 1700 Hz from three tabs on two origins, then change, navigate, close and stop them one at a time while measuring all three.
- **Expected** Unknown before the test.
- **Observed** Each tab needs its own invocation. A refused tab does not disturb the others. With 25%, 50% and mute applied together, each tone measured exactly its own setting. Navigation, closure and stopping of one tab left the rest unchanged. All sessions shared one audio document and one `AudioContext`. Three simultaneous start requests for one tab produced one session.
- **Limits** Several elements inside one tab arrive as one mix and cannot be separated by capture. Element volume can separate them. No upper limit was sought beyond four tabs.
- **Architecture** One shared context suits AUD-001, normalization and ducking. A universal mixer is not possible: the user has to activate each tab once, and there is no compliant way to capture all tabs silently.
- **Security and privacy** Per-tab activation is a useful consent boundary. Do not design around it.
- **Confidence** High for up to three tabs.
- **References** [Offscreen documents](https://developer.chrome.com/docs/extensions/reference/api/offscreen), one open document per extension

## F — Lifecycle and recovery

- **Question** Does processing survive worker suspension, and is state recoverable?
- **Steps** Capture, detach every debugger, close the control page and wait. Then wake the worker, lose the audio document while it sleeps, and cycle start and stop 30 times.
- **Expected** The worker stops after about 30 s idle and the audio document persists.
- **Observed** The worker stopped at about 30 s. Gain kept applying without it. With the worker stopped, the document also survived 45 s of silence. On wake the worker read the true state from the audio document and control worked. When the audio document vanished, audio returned with no Alloy code involved, `tabCapture.onStatusChanged` woke the worker, and the session was shown as interrupted. Nothing remained after 30 cycles.
- **Architecture** Keep streams and graph state only in the audio document, mirror the last known view in `storage.session`, and reconcile on every wake. Use the `USER_MEDIA` reason: `AUDIO_PLAYBACK` documents are closed after 30 s of silence. Offscreen documents only get `chrome.runtime`.
- **Security and privacy** Messages are checked for shape and sender page. Content scripts share the extension id, so the sender URL must be checked too. The checks are unit tested. A hostile message from a real content script was not attempted.
- **Confidence** High. **Uncertain** Sessions lasting hours, and extension updates.
- **References** [Worker lifecycle](https://developer.chrome.com/docs/extensions/develop/concepts/service-workers/lifecycle) · [Offscreen documents](https://developer.chrome.com/docs/extensions/reference/api/offscreen)

## G — Performance

- **Question** What does capture cost?
- **Method** CPU time of all browser processes over 15 s from `/proc`, as a share of one core. Memory is proportional set size after each window. For delay, two tabs play bursts at the same instants and the change in their offset is measured in one recording, median of about 15.
- **Expected** No budget had been agreed, so these are baselines, not a pass.

| Tabs | Playing | Captured | After stop |
| --- | --- | --- | --- |
| 1 | 4.4% CPU, 512 MB | 6.7% CPU, 491 MB | 3.4% CPU, 501 MB |
| 2 | 5.1% CPU, 519 MB | 9.1% CPU, 514 MB | 4.9% CPU, 515 MB |
| 4 | 6.4% CPU, 563 MB | 14.0% CPU, 560 MB | 7.4% CPU, 557 MB |

| Timing | Observed |
| --- | --- |
| Added delay | 80 ms in the last full run: offset 1 ms before, 81 ms during, -1 ms after. 66 to 81 ms across seven runs of the same configuration |
| Start request to processing | 37 to 60 ms over 10 runs, including messages |
| Silence at start | 100 to 200 ms over 5 runs |
| Silence at stop | 20 to 40 ms over 5 runs |

- **Meaning** About 2% of one core per captured tab, returning to baseline on stop. No memory growth was visible, but this method would miss small leaks. A delay of this size on sound but not picture can be noticeable as lip-sync error.
- **Limits** One virtual machine, a virtual device, simple tones, one run per row of the first table. Do not quote these as product figures.
- **Architecture** Keep capture for tabs the user has chosen to process. Use element volume or native mute where they are enough. Measure delay on real hardware before promising video use, and ask whether a fade can hide the start gap.
- **Security and privacy** None beyond capture itself.
- **Confidence** Low for absolute values, moderate for the pattern.
- **References** [AudioContext latency](https://developer.mozilla.org/en-US/docs/Web/API/AudioContext/outputLatency)

## Media discovery and playback

- **Question** Which media can be found and controlled, and under which grant?
- **Steps** Scan fixtures with no grant, with `activeTab`, and with host access. Then command, insert, remove, replace and reload.
- **Expected** Full access to eligible elements and honest reporting of the rest.

| Class | Fixtures observed |
| --- | --- |
| 1. Controllable | Audio, video, open and closed shadow roots, same-origin frame, inserted and SPA-replaced elements |
| 2. Partial | Live stream with no duration: no seeking |
| 3. Detected but unsupported | Broken source, element with no source, `new Audio()` never added to the page, Web Audio only |
| 4. Not discoverable under the grant | Cross-origin frame with `activeTab`. The page shows that a frame exists, not what is in it |

- **Playback** Play, pause, seek (7.25 s requested and reached) and rate (1.75x) worked on the chosen element only. Two elements in one tab played together and were addressed separately. Removed elements and reloaded documents rejected old commands.
- **Rejections** `play()` fails with `NotAllowedError` until the page has had a click. A rate of 99 is refused. **Seeking a live stream reports no error and does nothing**, so confirm by reading the time back.
- **Metadata** The page's Media Session title and artist were readable from the content script. Its action handlers are not exposed there, so MED-011 needs separate work.
- **Architecture** Address targets by tab, `documentId` and element id. An old `documentId` can never reach a replacement page. `chrome.dom.openOrClosedShadowRoot` covers closed roots. A tab that is audible with no playing element should be shown as detected but not controllable. Capture works on such tabs, since it does not depend on elements.
- **Limits** The probe scans on request. Live observation of DOM changes was not built or measured. DRM media was not tested.
- **Security and privacy** Without a grant, injection is refused. `activeTab` covers the current tab only, so a Media Centre listing every tab (MED-001) needs optional host access and a clear explanation. Page metadata is untrusted.
- **Confidence** High on fixtures, unknown on real sites.
- **References** [Scripting](https://developer.chrome.com/docs/extensions/reference/api/scripting) · [HTML media standard](https://html.spec.whatwg.org/multipage/media.html) · [chrome.dom](https://developer.chrome.com/docs/extensions/reference/api/dom)

## Secondary investigations

| Topic | Status | Finding | Basis |
| --- | --- | --- | --- |
| Native PiP (PIP-001, 002, 004, 010) | Verified on one fixture | Refused with no gesture. The shortcut opens and closes it. A popup click opens it, directly or relayed through the worker. Reload closes it. `disablePictureInPicture` is respected. | Group P. Popup clicks were simulated inside a real popup |
| PiP from the side panel | Not Tested | Repeat group P once a side panel exists. | |
| Document PiP (PIP-006, 007, 008) | Not Tested | Needs a user gesture and a top-level page. It closes when its opener navigates. A 2023 developer report says it does not work from popups, side panels or offscreen documents, so check that first. | [Specification](https://wicg.github.io/document-picture-in-picture) · [Report](https://groups.google.com/a/chromium.org/g/chromium-extensions/c/z2xR1lWNzag) |
| Automatic PiP (PIP-005) | Not Tested | Chrome offers it to a page that registers the `enterpictureinpicture` media session action, with conditions on engagement, audio focus and user settings. It is a page feature. No supported way for an extension to add it to other sites was found. | [Chrome documentation](https://developer.chrome.com/blog/automatic-picture-in-picture-media-playback) |
| Text tracks (SUB-001 to 006) | Not Tested | Cues are readable through `TextTrack.cues` once a track is `hidden` or `showing`. A `disabled` track is not loaded, so reading it means changing its mode and restoring it. Cross-origin tracks depend on CORS. Players that draw their own captions may expose none. | [TextTrack mode](https://developer.mozilla.org/docs/Web/API/TextTrack/mode) |
| SRT and VTT files | Not Tested | User-selected files need no host access. Parse as untrusted text. No blocker known. | [WebVTT](https://www.w3.org/TR/webvtt1/) |
| Direct downloads (DLD-001 to 008) | Not Tested | `chrome.downloads` starts, reports and names downloads and accepts relative file names only. The permission shows an install warning, so request it when first needed. | [Downloads API](https://developer.chrome.com/docs/extensions/reference/api/downloads) |
| HLS, DASH, remuxing, conversion (DLD-009 to 012, 014) | Not Tested | Remains behind policy review. Any processing must ship inside the package. No codec or packaging choice should be made yet. | [Program policies](https://developer.chrome.com/docs/webstore/program-policies/policies) |
| Store policy | Documentation review | Request the narrowest permissions, and none for future features. Do not enable unauthorized access to, or download of, copyrighted media. Browsing activity may be used only for a prominently described user-facing feature. Downloads carry the main review risk and should be separable from the first release. | [Program policies](https://developer.chrome.com/docs/webstore/program-policies/policies) |
| Minimum Chrome version | Proposed 116 | Using a worker's stream id in an offscreen document, `runtime.getContexts` and `sidePanel.open` all date from 116. Only 159 was tested. | [Chrome 116 for extensions](https://developer.chrome.com/blog/chrome-116-beta-whats-new-for-extensions) |
| Host permission scope | Partially Verified | `activeTab` is enough for capture and current-tab control. Listing other tabs or entering cross-origin frames needs optional host access. The permission prompt itself was not exercised. | Groups A and M |

F-AUTO, F-LOCAL and F-PORT were not needed for an M1 decision and remain planned.

## Human validation on Windows

Reported by Shikhar in the ALLOY-M2 assignment. These are human observations. They were not reproduced by the automated suite and carry no measurements.

| Item | Value |
| --- | --- |
| System | Windows 26H2, OS build 26300.10251 |
| Browser | Chrome 159.0.8154.113, official 64-bit stable build |
| Output | External speakers for the synchronization check |

| Check | Reported result |
| --- | --- |
| Basic volume control, mute and unmute | Passed |
| Audio restored after stopping capture | Passed |
| Independent control of several tabs | Passed |
| Rapid volume adjustment | Passed |
| Audio and video synchronization, judged by ear and eye | Passed |

Switching the physical output device, Bluetooth output and every other check below were not performed.

## Review before M2

The experiment was reviewed at the start of M2 for wrong assumptions, leaks, races, weak validation and weak assertions. Group R covers the gaps that could be tested.

| Question | Result |
| --- | --- |
| Can the extension tell that a captured tab left its site, with `activeTab` only? | Yes. The tab URL is readable while the grant lasts and hidden from the first navigation event after a cross-origin move, 50 to 80 ms after the click in two runs. Same-origin moves keep it readable. This makes [ADR-012](../DECISIONS.md#adr-012--capture-across-navigation) workable without host access. |
| Does disabling the extension restore audio? | Yes. |
| Is a command from a content script refused? | Yes, by the worker and by the audio document. This had only been unit tested. |
| Can a gain change racing a stop revive the session? | Not reproduced in 20 runs. The code path allowed it, so gain and mute now go through the same queue as start and stop. This is a precaution, not a demonstrated fix. |
| Can the audio context settings bring added delay under 50 ms? | Not in this environment. Four configurations gave 61 to 97 ms over three runs, and one configuration varied by as much as 16 ms between runs. Chrome reported 32 to 40 ms of output latency, which is a large part of the total and depends on the device. Repeat on physical hardware. |

Known weaknesses that production code should not inherit:

- The diagnostic log and session records are read, changed and written back without a lock. Losing a log line is harmless here. Production state needs one writer.
- The worker trusts any page of the extension equally. Production should accept each command only from the surfaces that need it.
- Restoration checks with a single session can pass while a track is leaked, because closing the audio document hides it. Test with several sessions.
- Group C did not measure clicks during gain changes. The Windows check found none by ear.

## Pending human verification

Use stock Chrome, the README's manual steps, and real speakers or headphones. Record Chrome version, OS and device for each.

| # | Check | Pass when |
| --- | --- | --- |
| 1 | macOS and Linux with physical output: capture, 50%, mute, stop. Windows is done | Heard as described, no doubling, normal loudness after stop |
| 2 | macOS and Linux: move the slider quickly on music. Windows is done | No clicks or crackle |
| 3 | Headphones, Bluetooth, macOS and Linux: video with speech while captured. Windows with external speakers is done | Lip-sync is acceptable to the viewer |
| 4 | Start capture from the toolbar icon click | Same result as the shortcut |
| 5 | Fresh **Load unpacked** install | Note whether the three suggested shortcuts are assigned |
| 6 | Unplug or switch the output device during capture | Audio continues or fails visibly, and stop restores it |
| 7 | Sleep and wake the computer during capture | Same |
| 8 | Full-screen video and tab discard while captured | Note behavior |
| 9 | Disable the extension during capture. Passed automatically in group R | Ordinary audio returns |
| 10 | Optional host access: allow, deny, dismiss, revoke | Each outcome is reported and leaves no stale control |
| 11 | Two or three real sites the tester may use | Note works, partial or fails per site. Do not bypass protection |
| 12 | Popup with keyboard only and a screen reader | Every control is reachable and state changes are announced |

## Open questions for M2

1. [ADR-010 to ADR-012](../DECISIONS.md#adr-010--mute-captured-tabs-in-the-audio-graph) were settled by the M2 assignment. Running the chosen minimum Chrome version remains open.
2. Provisional objectives are under 50 ms of added delay and under 100 ms of start gap. Neither is met in the test environment.
3. Decide how the Media Centre explains and requests access to all sites.
