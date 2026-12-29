# Feature catalogue

This catalogue records long-term intent. IDs identify capabilities and remain stable as delivery changes. Related entries may share an engine while defining different user-facing outcomes.

Every entry is **Planned** unless it appears in the [implementation record](#implementation-record). Delivery priority, feasibility, and implementation status are separate. Advance implementation status with evidence as described in the [agent instructions](../AGENTS.md).

- **Priority** uses Core for a primary workflow, Planned for a substantial extension of that workflow, and Exploratory for a capability with significant open questions.
- **Feasibility** uses Candidate for plausible behavior awaiting project evidence, Discovery when a browser or design experiment is needed, Review when policy, privacy, resource, or platform review also gates delivery, and Validated when the core behavior was reproduced within the conditions recorded in [ALLOY-M1-01](findings/ALLOY-M1-01.md). Validated is not a compatibility claim.
- **Phase** is a provisional allocation in the [roadmap](ROADMAP.md). Follow-ups require separately approved scope. F-prefixed dependencies refer to [investigations](FEASIBILITY.md).
- Shared [security](../SECURITY.md), [privacy](PRIVACY.md), [design](DESIGN.md), and [testing](TESTING.md) obligations apply to every row.

| Find a capability | Sections |
| --- | --- |
| Discover and play | [Media Centre](#unified-media-centre) · [Video playback](#advanced-video-playback) · [Picture-in-Picture](#picture-in-picture-and-mini-player) · [Local player](#local-media-player) |
| Manage audio | [Mixer](#advanced-audio-mixer) · [Equalizer](#equalizer-and-audio-processing-engine) · [Automation](#smart-media-automation) |
| Work with media and text | [Downloads](#download-manager) · [Subtitles](#subtitle-management) · [Transcripts](#transcript-workspace) · [Library and sessions](#media-library-and-session-management) |
| Customize and integrate | [Settings](#personalization-and-settings) · [Command palette](#command-palette) · [Activity](#media-activity-dashboard) · [Browser integration](#browser-integration) · [Future platforms](#future-platform-expansion) |

## Implementation record

The initial records are from ALLOY-M2. Modules are under `src/`. Tests are `tests/browser/<name>.spec.ts`, except `sources` (`tests/unit`) and `worker` (`tests/integration`). `groups`, `downloads` and `sound` exist in all three, `playback` too, `dsp` in unit and browser, `queue` and `text` in integration, `timedtext` in unit, and `reliability` in integration and browser. The portable M2-02 tests use local fixtures and render both production extension entry points.

| State | Meaning |
| --- | --- |
| Planned | In the catalogue, with no production code. The Feasibility column says how much is known. |
| In development | Production code exists and the acceptance criterion is not met. |
| Implemented | Works through its normal entry point. Part of the evidence is missing, as noted. |
| Tested | The acceptance criterion was met in an automated test of the built extension in Chrome. |
| Blocked, Deferred | Stopped by a named obstacle, or moved by a recorded decision. None at present. |

These extend the states in [AGENTS.md](../AGENTS.md#evidence-and-completion). Feasibility research corresponds to Candidate, Discovery and Review in the Feasibility column. Experimentally verified corresponds to Validated.

| Feature | State | Modules | Tests | Known limits |
| --- | --- | --- | --- | --- |
| MED-001 · Source discovery | Tested | `content/agent.ts`, `background/tabs.ts` | media | Other tabs need site access |
| MED-002 · Play and pause state | Tested | `content/agent.ts`, `core/sources.ts` | media, portable | Actual state and external changes verified on local fixtures |
| MED-003 · Media metadata | Tested | `content/agent.ts`, `ui/components/source.tsx` | media, portable | Local fixture verifies artwork, image failure and opt-out. HTTPS artwork initially on the media site only |
| MED-004 · Playback progress | Tested | `core/sources.ts`, `ui/components/source.tsx` | sources, media, portable | Reports finite seekable windows when the player exposes them |
| MED-005 · Cross-tab play and pause | Tested | `background/tabs.ts` | media, portable | Needs access to the tab and playback permission from the browser |
| MED-006 · Global play and pause | Tested | `background/groups.ts`, `core/sources.ts`, `ui/components/group.tsx` | groups | Play starts one main player per silent tab, or what the last group pause stopped. The site may refuse |
| MED-007 · Pause all | Tested | `background/groups.ts`, `ui/components/group.tsx` | groups | Names tabs whose player it cannot see. Not a control over all browser sound |
| MED-008 · Global mute and unmute | Tested | `background/groups.ts`, `background/capture.ts` | groups | Delivered in M3. The record of what the group muted ends with the browser session or an update. Audio focus never touches it |
| MED-009 · Per-tab mute and unmute | Tested | `background/capture.ts` | capture, worker | None known |
| MED-010 · Source seeking | Tested | `content/agent.ts` | media, portable | Positions are bounded to reported seekable ranges |
| MED-011 · Previous and next track | Implemented | `content/tracks.ts`, `content/agent.ts`, `background/index.ts` | tracks, groups | Opt-in. Reload allowed sites that register Media Session handlers. Turning it off blocks Alloy commands immediately. Positive real-site track evidence is pending |
| MED-012 · Jump to source | Tested | `background/tabs.ts` | media | None known |
| MED-015 · Multi-element handling | Tested | `content/agent.ts`, `ui/components/source.tsx` | media, portable | Numbered players. Feed fixture covers replacement and same-document navigation |
| MED-016 · Unavailable sources | Tested | `background/tabs.ts`, `content/agent.ts`, `core/capabilities.ts` | sources, portable | A real replacement invalidates the old target and stays paused after the rejected command |
| MED-017 · Activity indicators | Tested | `core/sources.ts`, `ui/components/source.tsx` | groups | Describes the main player of each tab |
| AUD-001 · Master volume | Tested | `offscreen/engine.ts`, `sidepanel/Mixer.tsx` | capture | Applies to captured tabs only, and says so |
| AUD-002 · Independent tab volume | Tested | `background/capture.ts`, `offscreen/engine.ts`, `ui/components/level.tsx` | capture, worker, level | One activation per tab. One slider from 0 to 600%. Above 100% see AUD-017 |
| AUD-003 · Mixer tab mute | Tested | `background/capture.ts` | capture, worker | None known |
| AUD-004 · Mixer global mute | Tested | `background/groups.ts`, `ui/components/group.tsx` | groups, sound | Names the tabs it reaches. Focus never uses it |
| AUD-005 · Per-site volume | Tested | `background/preferences.ts`, `ui/components/strip.tsx` | sound | Saved by a press, applied when volume control is turned on there. Not in Incognito. 100 sites |
| AUD-006 · Normalization | Tested | `offscreen/dsp.ts` | dsp, sound | Aims for −23 LUFS over ten seconds. Turns down only, by 18 dB at most |
| AUD-007 · Perceived loudness | Implemented | `offscreen/dsp.ts`, `ui/components/strip.tsx` | dsp, sound | Synthetic sources end within 1 LU of each other. No comparison on real programmes, and quiet sources stay quiet |
| AUD-008 · Audio focus | Tested | `background/focus.ts`, `sidepanel/Mixer.tsx` | sound | Reaches tabs under volume control only, and says which others it does not |
| AUD-009 · Ducking | Tested | `background/focus.ts`, `offscreen/dsp.ts` | sound | Follows Chrome’s audible state, which lags a pause by about two seconds. At 0% or muted, the tab in focus holds nobody down |
| AUD-011 · Stereo balance | Tested | `offscreen/dsp.ts` | dsp, sound | Turns one side down. Does not move sound across |
| AUD-012 · Mono audio | Tested | `offscreen/dsp.ts` | dsp, sound | Averages both sides, so opposite signals cancel |
| AUD-013 · Live level meters | Tested | `offscreen/meters.ts`, `ui/components/meter.tsx` | sound | Sample peaks, fifteen readings a second, only while visible |
| AUD-014 · Audio fades | Tested | `offscreen/dsp.ts`, `sidepanel/Settings.tsx` | dsp | Mute, unmute and focus. Starting and stopping capture still has a gap |
| AUD-016 · Capture-state indicators | Tested | `ui/components/source.tsx`, `background/badge.ts` | capture | The toolbar badge itself is not checked |
| AUD-017 · Bounded gain | Tested | `offscreen/dsp.ts`, `core/sound.ts`, `ui/components/level.tsx` | dsp, level | 600% is the most a quiet sound is multiplied by, not what every sound gets. Stops near −11 LUFS. Says nothing about loudness in the room. [ADR-040](DECISIONS.md#adr-040--one-slider-and-a-boost-that-stops-at-a-loudness) |
| AUD-018 · Ordinary playback restoration | Tested | `background/capture.ts`, `offscreen/engine.ts` | capture, worker, reliability | Covers failed starts, ended streams and processors that fail while playing. Physical device changes are untested |
| EQ-001 · Multi-band equalizer | Tested | `core/sound.ts`, `offscreen/graph.ts`, `ui/components/tone.tsx` | dsp, sound | Eight bands from 63 Hz to 8 kHz, ±12 dB. Centre and width are fixed |
| EQ-002 · Bass and treble | Tested | `core/sound.ts`, `ui/components/tone.tsx` | dsp, sound | Shelves at 120 Hz and 6 kHz, on top of the bands |
| EQ-003 · Built-in preset selection | Tested | `core/sound.ts`, `ui/components/level.tsx`, `ui/components/tone.tsx` | sound, level | Default, Voice Boost and Bass Boost in the popup, four more in the Mixer. Measured, not judged by listeners |
| EQ-004 · Flat, Vocal, Classical, Warm profiles | Tested | `core/sound.ts` | sound | Curves are starting points. No listening study was made |
| EQ-005 · Custom profiles | Tested | `background/preferences.ts`, `ui/components/tone.tsx` | sound, lifecycle | Hold tone, not dynamics. 50 at most |
| EQ-006 · Per-tab equalization | Tested | `background/capture.ts`, `offscreen/graph.ts` | dsp, sound | None known |
| EQ-007 · Global equalization | Tested | `offscreen/graph.ts`, `sidepanel/Mixer.tsx` | dsp, sound | Adds to each tab’s own tone, and says so |
| EQ-008 · Gain stage | Tested | `offscreen/graph.ts`, `offscreen/dsp.ts` | dsp, sound, level | Attenuation, boost headroom, and the bounded gain of AUD-017 before the limiter |
| EQ-009 · Dynamic range compression | Tested | `offscreen/dsp.ts` | dsp, sound | Threshold and ratio are adjustable. Knee, attack and release are fixed. Presets give back level through the bounded gain |
| EQ-010 · Loudness normalization engine | Tested | `offscreen/dsp.ts` | dsp, sound | Sliding estimate with the BS.1770 weighting, not an integrated programme measurement |
| EQ-011 · Clipping protection | Tested | `offscreen/dsp.ts` | dsp, sound, reliability | A sample-peak limiter at −0.3 dBFS. Peaks between samples can be higher. Says nothing about listening level |
| EQ-012 · Processing bypass | Tested | `offscreen/graph.ts` | dsp, sound | Volume, mute, focus and the limiter stay in effect |
| EQ-013 · Per-site processing | Tested | `background/preferences.ts`, `ui/components/strip.tsx` | sound | Same record as AUD-005. Never starts capture. Saved only after Chrome confirms the tab |
| EQ-014 · Audio visualization | Tested | `offscreen/meters.ts`, `ui/components/tone.tsx` | sound | Forty bands of one signal at a time, behind its curve |
| EQ-015 · Profile import and export | Tested | `core/sound.ts`, `sidepanel/Mixer.tsx` | sound | Files up to 64 KB. Remembered sites are not exported |
| VID-001 · Playback speed | Tested | `content/agent.ts`, `ui/components/playback.tsx`, `content/speed.ts` | media, portable, playback, speed | Requests 0.1×–16×. Applied speed and audible output depend on the player. The control on the video is not in Chrome's floating window |
| VID-002 · Remember site speed | Tested | `background/playback.ts`, `ui/components/playback.tsx` | playback, library | A start for each new media, not a rule: later changes by the page or the user stand |
| VID-003 · Custom speed preferences | Tested | `core/settings.ts`, `ui/components/playback.tsx` | playback | Eight speeds of the user's own |
| VID-004 · Skip forward and back | Tested | `content/agent.ts` | media | 5, 10, 15 or 30 seconds |
| VID-005 · Video seeking | Tested | `content/agent.ts`, `ui/components/source.tsx` | media, portable | Drag preview commits on release. Completion requires an observed landing within 0.35 s of the target |
| VID-006 · Continuous loop | Tested | `content/agent.ts` | playback | Uses the player's own repeat, which the site can change too |
| VID-007 · A–B repeat | Tested | `content/repeat.ts`, `ui/components/playback.tsx` | playback, cost | Half a second or longer, within one stretch that can be reached. Not kept with the page |
| VID-008 · Frame navigation | Tested | `content/frames.ts` | playback | Exact requires the final observed adjacent frame. Approximate and unconfirmed outcomes have distinct explanations. Protected and live streams were not tried |
| VID-009 · Timestamp bookmarking | Tested | `background/playback.ts` | playback, library | See LIB-001 |
| VID-010 · Brightness | Tested | `content/picture.ts`, `ui/components/playback.tsx` | playback | 25 to 175%. Not in Chrome's floating window |
| VID-011 · Contrast | Tested | `content/picture.ts` | playback | As VID-010 |
| VID-012 · Saturation | Tested | `content/picture.ts` | playback | 0 to 200%. Shown as Color |
| VID-013 · Rotation | Tested | `content/picture.ts` | playback, together | Quarter turns, fitted to the player. Chrome ignores it when the site puts the bare video in full screen |
| VID-014 · Mirroring | Tested | `content/picture.ts` | playback | As VID-013 |
| VID-015 · Keyboard controls | Tested | `ui/keys.ts`, `content/speed.ts`, `core/speed.ts` | playback, floating, speed | One set works while an Alloy view has the keyboard, one on pages with a video. Both can be turned off. The page keys can be changed. [ADR-043](DECISIONS.md#adr-043--page-keys-are-taken-only-when-they-did-something) |
| VID-016 · Per-site playback profiles | Tested | `background/playback.ts`, `background/preferences.ts` | playback, library | Speed with its pitch setting, and the picture. Each part is kept and forgotten alone. 100 sites |
| PIP-001 · One-click Picture-in-Picture | Tested | `content/agent.ts` | media | Sites can refuse it |
| PIP-002 · Media Centre activation | Tested | `ui/components/source.tsx` | media, floating | Opened from the popup, the docked side panel and the floating controls |
| PIP-003 · Return to source | Tested | `background/index.ts`, `floating/Floating.tsx` | floating | Focuses the tab and scrolls the player into view |
| PIP-004 · Shortcut | Tested | `background/index.ts` | media | None known |
| PIP-006 · Floating controls | Tested | `floating/`, `background/floating.ts` | floating, surfaces, together | A window of its own for one tab at a time. Chrome does not let an extension keep it above other windows |
| PIP-010 · Incompatible media handling | Tested | `core/capabilities.ts` | sources, floating | Covers sound, a player that turns it off, and a frame policy |
| DLD-001 · Resource detection | Tested | `core/resources.ts`, `core/downloads.ts`, `content/files.ts`, `sidepanel/Downloads.tsx` | resources, downloads, formats, portable | Lists what players report: files, versions, streams and text tracks. No network is watched and no page is searched. [ADR-044](DECISIONS.md#adr-044--detected-media-is-a-list-of-what-players-report-with-more-formats-and-versions) |
| DLD-002 · Direct MP4 and WebM | Tested | `background/downloads.ts`, `content/files.ts`, `offscreen/files.ts` | downloads, formats, portable | Eligible files up to 2 GiB are staged on disk. Reads omit credentials and refuse redirects. Cross-origin saves are limited to the loaded anonymous file and require CORS. Container and codec support depends on the browser. [ADR-048](DECISIONS.md#adr-048--cross-origin-direct-files-use-page-cors) |
| DLD-003 · Formats and resolutions | Tested | `core/downloads.ts`, `content/files.ts`, `ui/components/download.tsx` | downloads, formats | Versions are the `<source>` files of the same player. Resolution is known for the loaded one. For others the page's own label is shown as that. Size and frame rate only on request |
| DLD-004 · Chrome download handoff | Tested | `background/downloads.ts`, `sidepanel/Downloads.tsx` | downloads, lifecycle | Chrome's real prompt is answered in the test |
| DLD-005 · Progress and status | Tested | `background/downloads.ts`, `core/downloads.ts` | downloads, lifecycle | Shows measured read bytes, then Chrome state. An interrupted file must be requested again |
| DLD-006 · Download queue | Tested | `background/downloads.ts`, `core/downloads.ts`, `sidepanel/Downloads.tsx` | queue, downloads, formats | First asked, first read, one at a time. 25 may wait. Nothing that waited starts after a worker restart |
| DLD-007 · Download history | Tested | `background/downloads.ts`, `sidepanel/Downloads.tsx` | downloads, lifecycle | Kept after Chrome closes only on request. 100 entries, 30 days |
| DLD-008 · File naming | Tested | `core/downloads.ts` | downloads | A name per file. No naming templates. Windows and macOS rules are unit-tested only |
| DLD-011 · Audio-only export | Tested | `core/mp4.ts`, `offscreen/files.ts`, `sidepanel/Downloads.tsx` | mp4, formats | MP4 and QuickTime with AAC, ALAC or MP3, copied into M4A. Not from fragmented files or WebM. Also for a file on this computer. Awaits maintainer approval, [ADR-046](DECISIONS.md#adr-046--the-sound-of-a-file-copied-and-not-converted) |
| DLD-013 · Unsupported explanations | Tested | `core/capabilities.ts`, `sidepanel/Downloads.tsx` | downloads | None known |
| SUB-001 · Track detection | Tested | `content/text.ts`, `core/timedtext.ts` | subtitles, text | `<track>` elements and tracks made by scripts. Chrome does not expose tracks inside a media file |
| SUB-002 · Available languages | Tested | `sidepanel/Subtitles.tsx` | subtitles | As the page declares them. Nothing is guessed |
| SUB-003 · Track metadata | Tested | `content/text.ts`, `background/text.ts` | subtitles, text | SubRip carries the language in the file name only |
| SUB-004 · VTT export | Tested | `core/timedtext.ts`, `background/text.ts` | subtitles, timedtext, formats | Read back by Chrome's own parser. Comments, styles and regions are not kept |
| SUB-005 · SRT export | Tested | `core/timedtext.ts`, `background/text.ts` | subtitles, timedtext | Read back by Alloy's parser. No other player has been tried |
| SUB-006 · VTT and SRT conversion | Tested | `core/timedtext.ts`, `sidepanel/Subtitles.tsx` | subtitles, timedtext | [Losses](findings/ALLOY-M6.md#files) are named before saving |
| SUB-007 · Synchronization | Tested | `content/overlay.ts`, `sidepanel/Subtitles.tsx` | subtitles, timedtext | Alloy's captions, transcript and files. The site's own captions are not shifted |
| SUB-008 · Appearance controls | Tested | `content/overlay.ts`, `core/settings.ts` | subtitles | Alloy's captions only. Not in Picture-in-Picture |
| SUB-010 · Inaccessible tracks | Tested | `core/capabilities.ts`, `sidepanel/Subtitles.tsx` | subtitles, text | Captions a site draws itself cannot be told apart from none |
| TRN-001 · Transcript view | Tested | `ui/components/transcript.tsx` | subtitles, cost | Up to 20,000 segments |
| TRN-002 · Text search | Tested | `core/timedtext.ts`, `ui/components/transcript.tsx` | subtitles, timedtext | 5,000 matches at most |
| TRN-003 · Timestamp seeking | Tested | `ui/components/transcript.tsx`, `background/tabs.ts` | subtitles | Through the exact navigation of M5.5 |
| TRN-004 · Segment navigation | Tested | `ui/components/transcript.tsx` | subtitles | No screen reader has been tried |
| TRN-005 · Authorized transcript export | Tested | `core/timedtext.ts`, `background/text.ts` | subtitles, text | Start times in whole seconds |
| LIB-001 · Timestamp bookmarks | Tested | `background/playback.ts`, `core/playback.ts` | playback, library | Explicit save after address review. Up to 200. Queries and fragments are removed. Unavailable for Incognito and live streams |
| LIB-007 · Jump to bookmark | Tested | `background/playback.ts` | playback, library | Needs page access. Seeks the original verified live player; asks for player selection on reopen or replacement |
| INT-001 · Toolbar popup | Tested | `popup/` | media, capture, surfaces | None known |
| INT-002 · Side panel | Tested | `sidepanel/` | media, surfaces | The docked panel is opened in tests. Its content is tested in a window |
| INT-004 · Browser keyboard shortcuts | Tested | `manifest.ts`, `background/index.ts` | capture, media | Chrome may leave suggested keys unassigned |
| INT-005 · Browser media integration | Implemented | `content/agent.ts` | together | Chrome's buttons on the floating video, the site's handlers and Alloy agree. Hardware media keys are untested |
| INT-006 · Permission flows | Tested | `ui/components/feedback.tsx`, `sidepanel/Downloads.tsx`, `background/tabs.ts` | worker, lifecycle | Chrome's prompt is answered for downloads. The site-access prompt still needs a person |
| INT-008 · Update handling | Tested | `background/index.ts`, `core/settings.ts` | lifecycle | An unpacked build is replaced and reloaded. A Web Store update is untested |
| INT-009 · Compatibility and error messaging | Implemented | `ui/copy.ts`, `core/errors.ts` | capture, surfaces | None known |
| CFG-003 · Custom EQ settings | Tested | `background/preferences.ts`, `ui/components/tone.tsx` | sound | See EQ-005 |
| CFG-008 · Theme preferences | Tested | `ui/styles/tokens.css`, `sidepanel/Settings.tsx` | surfaces | None known |
| CFG-011 · Reset all settings | Tested | `sidepanel/Settings.tsx`, `background/preferences.ts` | surfaces | Site access is removed separately |
| CFG-013 · Permission management | Tested | `sidepanel/Settings.tsx` | worker, lifecycle | Removing site access is checked against the stand-in only |

The other 81 features are Planned. One of them belongs to M4 and was looked into:

- **AUD-015 · Output device selection** Chrome shows an extension one blank device unless it holds microphone permission, and has no device picker. Alloy does not ask for the microphone, so sound follows the system's output. [ADR-026](DECISIONS.md#adr-026--no-output-device-selector-for-now)

Three floating features stay M5 follow-ups. [ALLOY-M5](findings/ALLOY-M5.md#floating-players) has the evidence:

- **PIP-005 · Automatic PiP** Chrome is adding this itself, for sites that register a handler since Chrome 134 and for others behind a flag since 142. Alloy would have to install a handler in the page, or duplicate the browser. By [Chrome's documentation](https://developer.chrome.com/blog/automatic-picture-in-picture-initiated-by-the-browser), not tried here.
- **PIP-007 · Custom mini-player** Document Picture-in-Picture opens from an ordinary extension window and freezes the popup and the docked side panel.
- **PIP-008 · Audio-only mini-player** The floating controls already work for sound. A version that stays above other windows depends on PIP-007.

## Unified Media Centre

Use document-scoped source identities. Report detected, controllable (by action), and known unsupported sources distinctly. Restricted tabs may be entirely undiscoverable.

| ID | Feature | Description | User value | Priority | Phase | Dependencies | Feasibility | Preliminary acceptance |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| MED-001 | Source discovery | Enumerate accessible audio and video across tabs | Find media without switching tabs | Core | M3 | F-DISC, INT-006 | Discovery | Fixture sources in eligible tabs appear and removed sources disappear. |
| MED-002 | Play and pause state | Identify playing and paused sources | Locate active and resumable media | Core | M3 | MED-001 | Candidate | Starting and pausing a fixture updates its row. |
| MED-003 | Media metadata | Show titles, artwork, site and available metadata | Identify each source | Core | M3 | MED-001, F-DISC | Discovery | Show sanitized fields and a usable fallback when fields are missing. |
| MED-004 | Playback progress | Show elapsed time and duration when available | See current position | Core | M3 | MED-002 | Candidate | Progress tracks a seek and unknown duration has a defined display. |
| MED-005 | Cross-tab play and pause | Control an eligible source in another tab | Control media in place | Core | M3 | MED-001, F-PLAY | Validated | A command controls the selected source and surfaces rejections. |
| MED-006 | Global play and pause | Apply play or pause across eligible sources | Manage several players together | Planned | M3 | MED-005 | Discovery | Selected command reports per-source outcomes including denied starts. |
| MED-007 | Pause all | Provide one action to pause all eligible sources | Stop competing playback quickly | Core | M3 | MED-005 | Candidate | All eligible playing fixtures are asked to pause and failures are shown. |
| MED-008 | Global mute and unmute | Toggle eligible media tabs as a group | Silence and resume a group | Planned | M4 | MED-009 | Discovery | The mute group is visible and preexisting mute preferences are preserved. |
| MED-009 | Per-tab mute and unmute | Control the selected tab's native mute state | Silence a tab consistently | Core | M3 | F-AUD | Discovery | The selected tab's actual mute state updates without changing another tab. |
| MED-010 | Source seeking | Seek within a source's supported range | Reach a specific moment | Core | M3 | MED-004, F-PLAY | Validated | An in-range seek lands at the requested position within fixture tolerance. |
| MED-011 | Previous and next track | Expose track commands if accessible | Navigate queues across tabs | Exploratory | M3 | MED-001, F-DISC | Discovery | Eligible fixtures change item and unavailable actions explain their state. |
| MED-012 | Jump to source | Focus the source window and tab | Return to the player quickly | Core | M3 | MED-001 | Candidate | Selecting a source focuses the right window and tab or reports closure. |
| MED-013 | Pinned sources | Save frequently accessed eligible sources | Keep important media easy to find | Planned | M7 | MED-001, Privacy specification | Candidate | A pin survives UI restart and handles an unavailable source. |
| MED-014 | Recently played | Surface recent media in the Centre | Resume a recent task | Planned | M7 | LIB-004 | Candidate | Recent entries follow library settings and disappear after clearing. |
| MED-015 | Multi-element handling | Separate distinct players within one tab | Avoid acting on the wrong player | Core | M3 | MED-001, F-DISC | Validated | Two fixture elements remain separately addressable across replacement. |
| MED-016 | Unavailable sources | Distinguish detection, eligibility and absence | Understand missing controls | Core | M3 | MED-001, INT-009 | Candidate | A stale target cannot receive a command intended for its replacement. |
| MED-017 | Activity indicators | Show unified current media activity | Find the tabs that are active | Core | M3 | MED-002 | Candidate | Indicators update across tabs and clear on removal. |

## Advanced Audio Mixer

Distinguish element volume, native tab mute, explicitly activated tab capture, processing, and routing. Bound gain and avoid clipping. Throughout capture, prove restoration and document limits using F-AUD. Chrome's tab mute has no effect on a captured tab, so AUD-003 and MED-009 follow [ADR-010](DECISIONS.md#adr-010--mute-captured-tabs-in-the-audio-graph).

| ID | Feature | Description | User value | Priority | Phase | Dependencies | Feasibility | Preliminary acceptance |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| AUD-001 | Master volume | Apply a master level to managed sources | Set overall loudness | Core | M4 | AUD-002, F-AUD | Discovery | The managed fixture set follows master level while preserving relative levels. |
| AUD-002 | Independent tab volume | Adjust a selected tab using an eligible path | Balance concurrent sources | Core | M4 | F-AUD | Validated | Adjusting one of two supported tabs leaves the other at its previous measured level. |
| AUD-003 | Mixer tab mute | Expose native tab mute in the mixer | Silence a tab from the workspace | Core | M4 | MED-009 | Candidate | Mixer and Centre reflect the same confirmed tab mute state. |
| AUD-004 | Mixer global mute | Expose group mute from the mixer | Silence a session quickly | Planned | M4 | MED-008 | Discovery | Mixer displays the mute scope and reports partial outcomes. |
| AUD-005 | Per-site volume | Persist a level preference for an eligible site | Avoid repeated adjustments | Planned | M4 | AUD-002, Site preference schema | Candidate | An opted-in setting applies on a revisit and can be removed. |
| AUD-006 | Normalization | Adjust managed audio to match a defined loudness target | Reduce loudness differences | Planned | M4 | EQ-010 | Discovery | Fixtures converge within a documented target tolerance. |
| AUD-007 | Perceived loudness | Calibrate perceived levels across sources | Reduce disruptive loudness shifts | Exploratory | M4 | AUD-006, EQ-011 | Discovery | A measured comparison covers source switches and avoids surprising level jumps. |
| AUD-008 | Audio focus | Prioritize a chosen source | Hear the intended media | Planned | M4 | AUD-002, F-AUD | Discovery | Activating focus affects only eligible competing sources and reports scope. |
| AUD-009 | Ducking | Lower eligible competing audio during focus | Keep background audio audible | Planned | M4 | AUD-008, EQ-011 | Discovery | A priority event lowers and later restores the specified competing level. |
| AUD-010 | Competing-media pause | Optionally pause eligible competitors | Avoid overlapping media | Planned | M7 | AUD-008, AUT-003 | Discovery | An enabled rule pauses eligible competing fixtures with visible outcomes. |
| AUD-011 | Stereo balance | Adjust relative channel levels | Adapt stereo playback | Planned | M4 | F-AUD | Discovery | Stereo test signals show the selected balance. |
| AUD-012 | Mono audio | Mix supported channels to mono | Hear both channels on one side | Planned | M4 | F-AUD, EQ-011 | Discovery | Left and right test signals are present in the resulting mono output. |
| AUD-013 | Live level meters | Show signal levels for managed audio | Diagnose silence and clipping | Planned | M4 | F-AUD | Discovery | Meter tracks known test levels and stops on teardown. |
| AUD-014 | Audio fades | Ramp levels in and out for defined actions | Avoid abrupt transitions | Planned | M4 | AUD-002, EQ-011 | Discovery | A fixture shows the configured ramp without a discontinuity. |
| AUD-015 | Output device selection | Select supported audio sinks when permitted | Route audio to the intended device | Exploratory | M4 | F-AUD | Discovery | On a supported setup the chosen sink is confirmed and failure preserves usable output. |
| AUD-016 | Capture-state indicators | Show starting, active, interrupted and stopped capture | Understand when tab audio is managed | Core | M4 | F-AUD | Discovery | UI reflects actual capture and exposes a stop action after reopening. |
| AUD-017 | Bounded gain | Allow limited amplification on managed sources | Lift quiet sources safely | Planned | M4 | EQ-008, EQ-011 | Discovery | Gain requests remain within reviewed limits and peak warnings are visible. |
| AUD-018 | Ordinary playback restoration | Tear down processing and restore normal audio | Avoid stranded or duplicated sound | Core | M4 | F-AUD, AUD-016 | Validated | Stopping or losing capture restores the eligible baseline output and releases resources. |

## Equalizer and Audio Processing Engine

Use modular processing independent of popup lifetime. Enforce reviewed gain and peak limits across combinations.

| ID | Feature | Description | User value | Priority | Phase | Dependencies | Feasibility | Preliminary acceptance |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| EQ-001 | Multi-band equalizer | Adjust independently defined frequency bands | Shape tone precisely | Core | M4 | F-AUD, EQ-011 | Discovery | Measured response changes around the selected bands. |
| EQ-002 | Bass and treble | Provide simple low and high tone controls | Adjust tone quickly | Planned | M4 | EQ-001 | Discovery | Low/high tone fixtures show an appropriate response. |
| EQ-003 | Built-in preset selection | Expose a curated preset set | Apply a repeatable starting point | Planned | M4 | EQ-001 | Candidate | Switching named presets updates the controls and managed output. |
| EQ-004 | Flat, Vocal, Classical, Warm profiles | Provide profile definitions with reviewed curves | Match common listening needs | Planned | M4 | EQ-003, EQ-011 | Candidate | Flat has neutral settings and named profiles expose reproducible distinct settings. |
| EQ-005 | Custom profiles | Save and edit user curves | Reuse listening preferences | Planned | M4 | EQ-001, Profile schema | Candidate | A saved profile round-trips and edits apply to its chosen scope. |
| EQ-006 | Per-tab equalization | Apply an EQ profile to one managed tab | Tune sources independently | Core | M4 | EQ-001, AUD-002 | Discovery | Changing one managed tab leaves another tab's response unchanged. |
| EQ-007 | Global equalization | Apply a profile to managed sources | Tune a multi-source session | Planned | M4 | EQ-006 | Discovery | Master profile applies to its defined scope and interaction with per-tab EQ is evident. |
| EQ-008 | Gain stage | Provide bounded level adjustment in the signal path | Match levels without uncontrolled amplification | Core | M4 | F-AUD, EQ-011 | Discovery | Gain changes are measurable and constrained. |
| EQ-009 | Dynamic range compression | Reduce selected level differences using compression | Make widely varying sources easier to hear | Planned | M4 | EQ-008, F-AUD | Discovery | Test material measures the documented compression response. |
| EQ-010 | Loudness normalization engine | Estimate loudness and apply bounded correction | Enable consistent source levels | Planned | M4 | EQ-008, EQ-011 | Discovery | Known inputs produce target-directed adjustments without exceeding limits. |
| EQ-011 | Clipping protection | Bound output peaks across processing combinations | Avoid distorted peaks | Core | M4 | F-AUD | Discovery | Stress fixtures stay within agreed peak limits. |
| EQ-012 | Processing bypass | Temporarily bypass processing | Compare and recover quickly | Core | M4 | AUD-018 | Discovery | Bypass restores the agreed neutral path and can be reversed without duplicating audio. |
| EQ-013 | Per-site processing | Store preferred processing for a site | Reuse site-specific audio settings | Planned | M4 | EQ-005, Site preference schema | Candidate | The selected profile returns on an eligible revisit and can be cleared. |
| EQ-014 | Audio visualization | Show useful level or frequency representations | Inspect what processing changes | Exploratory | M4 | AUD-013, EQ-001 | Discovery | A known tone is represented accurately and hidden UI uses no unnecessary processing. |
| EQ-015 | Profile import and export | Exchange validated audio profile files | Back up or transfer curves | Planned | M4 | EQ-005, Profile schema | Candidate | Valid profiles round-trip and invalid or excessive values are rejected. |

## Advanced Video Playback

Prefer standards-based HTML5 controls. Gate adapters on demonstrated gaps and review.

| ID | Feature | Description | User value | Priority | Phase | Dependencies | Feasibility | Preliminary acceptance |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| VID-001 | Playback speed | Set rate for an eligible player | Match viewing pace | Core | M5 | F-PLAY | Validated | A supported fixture confirms the requested rate. |
| VID-002 | Remember site speed | Store a site's preferred rate | Avoid repeated setup | Planned | M5 | VID-001, Site preference schema | Candidate | Opted-in rate is restored on an eligible revisit. |
| VID-003 | Custom speed preferences | Save selected rates or step sizes | Reach familiar speeds efficiently | Planned | M5 | VID-001 | Candidate | A saved valid rate is selectable and invalid inputs are rejected. |
| VID-004 | Skip forward and back | Seek by an offset | Revisit or skip sections | Core | M5 | MED-010 | Candidate | Both directions respect the observed seekable range. |
| VID-005 | Video seeking | Provide position selection in playback controls | Move directly to a moment | Core | M5 | MED-010 | Discovery | Position controls reflect confirmed seeks and unavailable ranges. |
| VID-006 | Continuous loop | Repeat the full supported video | Practice or review continuously | Planned | M5 | F-PLAY | Discovery | A fixture repeats at the end and stops repeating when disabled. |
| VID-007 | A–B repeat | Loop between two user markers | Review a specific segment | Planned | M5 | VID-005 | Discovery | A valid range repeats and invalid or stale markers are handled. |
| VID-008 | Frame navigation | Step frames where verified | Inspect motion precisely | Exploratory | M5 | F-PLAY | Discovery | Known-frame media advances and reverses within documented accuracy limits. |
| VID-009 | Timestamp bookmarking | Save the current position | Resume review later | Planned | M5 | VID-005, LIB-001 | Candidate | The saved timestamp matches the fixture position. |
| VID-010 | Brightness | Apply reversible brightness adjustments | Improve visibility | Planned | M5 | F-PLAY | Discovery | Eligible rendering responds and reset restores the original presentation. |
| VID-011 | Contrast | Apply reversible contrast adjustments | Improve separation of tones | Planned | M5 | F-PLAY | Discovery | The contrast control visibly changes an eligible fixture and resets cleanly. |
| VID-012 | Saturation | Apply reversible color intensity adjustments | Tune color presentation | Planned | M5 | F-PLAY | Discovery | Saturation changes are visible and reversible on the fixture. |
| VID-013 | Rotation | Rotate supported video presentation | Correct orientation | Planned | M5 | F-PLAY | Discovery | A supported video rotates and restores without breaking critical controls. |
| VID-014 | Mirroring | Reflect supported video presentation | Practice mirrored movements | Planned | M5 | F-PLAY | Discovery | The video flips and restores without changing the original file. |
| VID-015 | Keyboard controls | Make supported playback actions usable by keyboard | Control video without a pointer | Core | M5 | INT-004, F-PLAY | Candidate | Playback controls have consistent focus and work without a mouse. |
| VID-016 | Per-site playback profiles | Save settings for eligible players on a site | Reuse a viewing setup | Planned | M5 | VID-002, Site preference schema | Candidate | Applying and resetting a site profile changes only its intended settings. |

## Picture-in-Picture and Mini-player

Prefer native capabilities. Prove activation in each surface and make fallback behavior explicit.

| ID | Feature | Description | User value | Priority | Phase | Dependencies | Feasibility | Preliminary acceptance |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PIP-001 | One-click Picture-in-Picture | Open an eligible video in native floating playback | Multitask with video visible | Core | M5 | F-PIP | Validated | One supported user action opens PiP or explains the rejection. |
| PIP-002 | Media Centre activation | Request PiP from a selected Centre source | Open floating playback from the workspace | Core | M5 | PIP-001, MED-001 | Discovery | An eligible Centre action opens the chosen source within proven activation limits. |
| PIP-003 | Return to source | Focus the tab from the floating workflow | Return to full player controls | Planned | M5 | MED-012, F-PIP | Discovery | A supported return action focuses the exact source or explains closure. |
| PIP-004 | Shortcut | Invoke available PiP by keyboard | Open PiP with less navigation | Planned | M5 | INT-004, PIP-001 | Validated | Assigned shortcut works within the verified activation path. |
| PIP-005 | Automatic PiP | Offer opt-in floating video when switching tabs | Keep a video visible when multitasking | Exploratory | M5 follow-up | F-PIP, Opt-in preference | Discovery | A validated trigger opens only eligible selected media and respects opt-out. |
| PIP-006 | Floating controls | Offer the controls the floating surface supports | Operate the player in place | Planned | M5 | PIP-001, F-PIP | Discovery | On supported configurations controls act on the current source and update on closure. |
| PIP-007 | Custom mini-player | Explore Document Picture-in-Picture for richer controls | Support focused floating workflows | Exploratory | M5 follow-up | F-PIP | Discovery | A fixture establishes opening, focus, cleanup, and control limits. |
| PIP-008 | Audio-only mini-player | Show floating controls for eligible audio | Operate foreground audio while multitasking | Exploratory | M5 follow-up | PIP-007 | Discovery | Floating audio controls operate a supported audio source and tear down on closure. |
| PIP-009 | Floating subtitles | Show authorized accessible captions where supported | Keep captions available while multitasking | Exploratory | M6 follow-up | SUB-001, F-PIP | Discovery | A supported setup renders synchronized captions or offers a clear fallback. |
| PIP-010 | Incompatible media handling | Explain unsupported floating playback | Avoid ambiguous controls | Core | M5 | F-PIP, INT-009 | Candidate | Disabled, policy-blocked, and unavailable cases give usable feedback. |

## Download Manager

Only accessible, authorized resources. Keep direct files, segmented streams, remuxing, audio export and conversion separately gated. Accessibility alone cannot establish authorization. Exclude protected resources and circumvention.

| ID | Feature | Description | User value | Priority | Phase | Dependencies | Feasibility | Preliminary acceptance |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| DLD-001 | Resource detection | Identify eligible downloadable candidates | Find resources that can be saved | Core | M3 | F-DLD | Discovery | Resource discovery distinguishes eligible direct fixtures from unsupported representations. |
| DLD-002 | Direct MP4 and WebM | Recognize accessible direct video files | Save common media formats | Core | M3 | DLD-001, F-DLD | Discovery | Authorized MP4 and WebM fixtures are identified and saved intact. |
| DLD-003 | Formats and resolutions | Show discoverable source variants | Choose a suitable file | Planned | M3 | DLD-001 | Discovery | Only independently known formats and resolutions appear. |
| DLD-004 | Chrome download handoff | Start an explicit authorized browser download | Use standard download handling | Core | M3 | F-DLD, INT-006 | Discovery | Browser state confirms an authorized download and denial produces a clear result. |
| DLD-005 | Progress and status | Observe browser download state | Track completion and failure | Core | M3 | DLD-004 | Discovery | Progress, completion, pause, and interruption use confirmed browser state. |
| DLD-006 | Download queue | Coordinate eligible queued jobs | Organize multiple downloads | Planned | M6 | DLD-005 | Discovery | Queued jobs start according to documented ordering, including interruption behavior. |
| DLD-007 | Download history | Show Alloy-managed download records | Find prior Alloy activity | Planned | M3 | DLD-005, Privacy specification | Candidate | Users can view and clear Alloy records with browser history scope explained. |
| DLD-008 | File naming | Apply validated naming preferences | Keep files recognizable and organized | Planned | M3 | DLD-004 | Candidate | Valid names apply and conflicting or unsafe names are handled predictably. |
| DLD-009 | Unprotected HLS | Evaluate eligible authorized HLS stream processing | Save a supported segmented source | Exploratory | M6 follow-up | F-SEG | Review, [decision](findings/ALLOY-M6.5.md#advanced-processing) proposed | A policy-reviewed owned fixture is reconstructed with verified segment order and bounds. |
| DLD-010 | Unprotected DASH | Evaluate eligible authorized DASH stream processing | Save another supported segmented format | Exploratory | M6 follow-up | F-SEG | Review, [decision](findings/ALLOY-M6.5.md#advanced-processing) proposed | A policy-reviewed owned fixture reconstructs supported representations and rejects excluded inputs. |
| DLD-011 | Audio-only export | Export audio from authorized media | Keep a useful audio version | Exploratory | M6 follow-up | F-SEG | Validated for MP4, [measurements](findings/ALLOY-M6.5.md#only-the-sound) | Supported authorized input yields playable audio of expected duration and no video. |
| DLD-012 | Format conversion | Evaluate re-encoding of authorized media | Produce a usable target format | Exploratory | M6 follow-up | F-SEG | Review, [decision](findings/ALLOY-M6.5.md#advanced-processing) proposed | Approved conversion documents input and output formats, resource bounds, and verified playable outputs. |
| DLD-013 | Unsupported explanations | Explain protected, inaccessible and unknown cases | Set accurate expectations | Core | M3 | F-DLD, INT-009 | Candidate | An excluded fixture offers an explanation without an export action. |
| DLD-014 | Remuxing | Evaluate repackaging eligible tracks into a compatible container | Save an authorized resource in a usable container | Exploratory | M6 follow-up | F-SEG | Review, [decision](findings/ALLOY-M6.5.md#advanced-processing) proposed | An approved fixture produces playable synchronized output with the expected streams and measured resource bounds. |

## Subtitle Management

Track discovery and exports require accessible tracks and user authorization. Preserve source metadata and treat cue text as untrusted data.

| ID | Feature | Description | User value | Priority | Phase | Dependencies | Feasibility | Preliminary acceptance |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| SUB-001 | Track detection | Discover accessible captions and subtitles | Find available tracks | Core | M6 | F-SUB | Discovery | Eligible embedded or sidecar fixture tracks appear without claiming access to restricted tracks. |
| SUB-002 | Available languages | Show languages for accessible tracks | Choose a suitable language | Core | M6 | SUB-001 | Candidate | Multiple language fixtures show correct labels and unlabeled tracks use a fallback. |
| SUB-003 | Track metadata | Retain language, label and kind | Preserve track context | Core | M6 | SUB-001 | Candidate | Track metadata survives selection and applicable export. |
| SUB-004 | VTT export | Save authorized WebVTT tracks | Reuse timed captions | Core | M6 | SUB-001, F-SUB | Discovery | Export preserves supported timing and text in valid VTT. |
| SUB-005 | SRT export | Save authorized tracks as SRT | Use captions in compatible players | Planned | M6 | SUB-006 | Candidate | Export parses as SRT with expected cue order and timing. |
| SUB-006 | VTT and SRT conversion | Convert supported cue representations | Move between subtitle workflows | Planned | M6 | F-SUB | Candidate | Fixtures round-trip within documented format limitations. |
| SUB-007 | Synchronization | Adjust cue timing for a supported player or copy | Align captions with audio | Planned | M6 | SUB-001, F-SUB | Discovery | Offset is applied once and reset restores original timing. |
| SUB-008 | Appearance controls | Control supported caption presentation | Improve readability | Planned | M6 | SUB-001, F-SUB | Discovery | Supported rendering adjusts appearance while preserving readable defaults. |
| SUB-009 | Dual-language captions | Display two eligible tracks together | Study across languages | Exploratory | M6 follow-up | SUB-007, F-SUB | Discovery | Two authorized timed tracks remain distinguishable and synchronized. |
| SUB-010 | Inaccessible tracks | Explain unavailable tracks and actions | Avoid false export expectations | Core | M6 | SUB-001, INT-009 | Candidate | Restricted or absent cue data is represented accurately without an export action. |

## Transcript Workspace

Use accessible sources. Evaluate automatic transcription, speech recognition, or external AI separately.

| ID | Feature | Description | User value | Priority | Phase | Dependencies | Feasibility | Preliminary acceptance |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| TRN-001 | Transcript view | Display accessible transcript text with timing | Read alongside media | Core | M6 | SUB-001, F-SUB | Discovery | A fixture transcript displays ordered text with timestamps. |
| TRN-002 | Text search | Find transcript matches | Locate relevant passages | Core | M6 | TRN-001 | Candidate | Search finds known hits and exposes next, previous, and no-match states. |
| TRN-003 | Timestamp seeking | Seek by selecting transcript timestamps | Replay the part being discussed | Core | M6 | TRN-001, MED-010 | Discovery | Selecting a seekable cue moves the intended source to the cue position. |
| TRN-004 | Segment navigation | Move between transcript segments | Review sequential content efficiently | Planned | M6 | TRN-001 | Candidate | Keyboard navigation reaches neighboring segments with stable focus. |
| TRN-005 | Authorized transcript export | Save accessible authorized text | Work with notes offline | Planned | M6 | TRN-001, F-SUB | Review | Approved fixture exports preserve documented text and timestamps. |
| TRN-006 | Bookmark integration | Open or create timestamp bookmarks from segments | Keep useful transcript references | Planned | M7 | TRN-003, LIB-001 | Candidate | A bookmark created from a cue returns to the exact supported source position. |
| TRN-007 | Study and review workflow | Combine search, navigation, replay and bookmarks | Review a lecture or reference efficiently | Planned | M7 | TRN-002, TRN-003, TRN-006 | Candidate | A keyboard-only fixture walkthrough finds, replays, saves and revisits a passage. |

## Smart Media Automation

Rules are opt-in, predictable, inspectable and reversible. Explicit user changes take precedence over a pending restore. Never implicitly start capture.

| ID | Feature | Description | User value | Priority | Phase | Dependencies | Feasibility | Preliminary acceptance |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| AUT-001 | Focus rules | Apply configurable audio priority rules | Hear important media consistently | Planned | M7 | AUD-008, F-AUTO | Discovery | A defined rule affects only eligible targets and explains why. |
| AUT-002 | Automatic ducking | Lower eligible audio on a chosen event | Keep foreground media clear | Planned | M7 | AUD-009, AUT-010 | Discovery | An enabled trigger ducks competing media and restores the previous level. |
| AUT-003 | Automatic competing pause | Pause eligible competitors by rule | Prevent audio overlap | Planned | M7 | MED-007, F-AUTO | Discovery | Enabled rule pauses only eligible competitors and never silently resumes them. |
| AUT-004 | Sleep timer | Stop defined eligible media after a delay | End playback automatically | Planned | M7 | MED-007, F-MV3 | Discovery | A timer fires once across worker idle and can be canceled. |
| AUT-005 | Site audio rules | Apply defined site audio preferences | Reuse a listening setup | Planned | M7 | AUD-005 | Candidate | Matching eligible sources receive the setting and others are unaffected. |
| AUT-006 | Site playback rules | Apply defined site playback preferences | Reuse a viewing setup | Planned | M7 | VID-016 | Candidate | Matching eligible media receives its selected profile. |
| AUT-007 | Site equalizer rules | Apply a chosen site EQ when eligible | Reuse a site sound profile | Planned | M7 | EQ-013 | Discovery | Eligible managed audio receives its rule and unmanaged media remains ordinary. |
| AUT-008 | Rule editor | Configure triggers, actions, scopes and precedence | Tailor automation to actual routines | Planned | M7 | F-AUTO | Candidate | A user can create, inspect, disable and remove a rule and see conflicts. |
| AUT-009 | Media scenes | Apply Study, Entertainment, Meeting, Default and custom sets | Switch media setups together | Planned | M7 | AUT-008, AUT-010 | Discovery | Meeting preserves the chosen source and affects eligible competitors as configured. Users can inspect and switch all scene types. |
| AUT-010 | Automatic restoration | Restore eligible state after rule end | Recover a prior setup | Core | M7 | F-AUTO | Discovery | The rule restores unchanged eligible targets and preserves later user edits. |
| AUT-011 | Unexpected audio management | Respond to eligible unexpected playback per preference | Regain control over disruptive media | Planned | M7 | MED-017, AUT-008 | Discovery | An opted-in action affects the configured source and is visible and reversible. |

## Media Library and Session Management

Keep saved items distinct from optional activity collection. Respect retention, revocation, and deletion.

| ID | Feature | Description | User value | Priority | Phase | Dependencies | Feasibility | Preliminary acceptance |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| LIB-001 | Timestamp bookmarks | Save source position on request | Keep a useful moment | Planned | M5 | MED-001, MED-010 | Candidate | A bookmark records the intended source and valid time. |
| LIB-002 | Names and notes | Edit a bookmark's descriptive fields | Recall why it was saved | Planned | M7 | LIB-001 | Candidate | Names and notes persist and render as plain text. |
| LIB-003 | Organize timestamps | Group or reorder saved timestamps | Navigate larger collections | Planned | M7 | LIB-001 | Candidate | Reorganization survives reopening and deleting a group has documented results. |
| LIB-004 | Recently played | Keep a bounded list under the chosen history settings | Return to recent sources | Planned | M7 | MED-002, CFG-012 | Candidate | List honors opt-in and retention and clears on request. |
| LIB-005 | Optional playback history | Record eligible playback events after opt-in | Revisit older sessions | Planned | M7 | LIB-004, CFG-012 | Review | Default leaves no durable playback events and disabling collection works. |
| LIB-006 | Session restoration | Restore eligible sources or settings on request | Resume a prior working context | Exploratory | M7 | F-MV3, LIB-001 | Discovery | A saved fixture session reports partial restore and respects activation and capture rules. |
| LIB-007 | Jump to bookmark | Open the eligible source and seek | Resume at the saved moment | Planned | M5 | LIB-001, MED-010, MED-012 | Discovery | Eligible fixture lands at saved time and stale targets give clear feedback. |
| LIB-008 | Library search and filters | Find saved records by useful fields | Locate saved media quickly | Planned | M7 | LIB-001, LIB-002 | Candidate | Queries and filters find known records and clear state predictably. |
| LIB-009 | Library import and export | Transfer supported library data explicitly | Back up saved media references | Planned | M7 | LIB-001, CFG-006 | Candidate | Valid records round-trip and invalid entries are rejected with explanation. |

## Local Media Player

Use explicit file selection and local playback. Treat codec and track support as capability checks.

| ID | Feature | Description | User value | Priority | Phase | Dependencies | Feasibility | Preliminary acceptance |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| LOC-001 | Open audio files | Play selected local audio files | Listen without a website | Exploratory | M7 follow-up | F-LOCAL | Discovery | A user-selected supported audio file opens and unsupported files get feedback. |
| LOC-002 | Open video files | Play selected local video files | Watch local clips privately | Exploratory | M7 follow-up | F-LOCAL | Discovery | A user-selected supported video file opens with no background file scanning. |
| LOC-003 | Playback controls | Provide local play, pause and seek | Operate a selected file | Planned | M7 follow-up | LOC-001, LOC-002 | Candidate | Controls update a supported fixture and track confirmed state. |
| LOC-004 | Local playback speed | Adjust speed for a selected file | Study or review at a custom pace | Planned | M7 follow-up | LOC-003, VID-001 | Candidate | Supported media plays at the selected rate. |
| LOC-005 | Loop and A–B repeat | Repeat entire local media or a selected range | Practice local segments | Planned | M7 follow-up | LOC-003, VID-006, VID-007 | Candidate | Both repeat modes operate within supported local seek ranges. |
| LOC-006 | Local equalization | Process eligible local media audio | Apply familiar audio profiles | Exploratory | M7 follow-up | LOC-003, EQ-001 | Discovery | A known fixture responds to EQ within reviewed output limits. |
| LOC-007 | Load local subtitles | Open an explicitly selected subtitle file | Use captions with a local video | Planned | M7 follow-up | LOC-002, SUB-006 | Candidate | Valid selected cues render and malformed inputs are rejected. |
| LOC-008 | Media workspace integration | Expose supported local sources to Alloy controls | Use one workflow across source types | Exploratory | M7 follow-up | LOC-003, MED-001 | Discovery | A local source appears with proven capabilities and disappears when closed. |

## Personalization and Settings

Treat settings imports as untrusted data. Make reset and deletion scopes explicit.

| ID | Feature | Description | User value | Priority | Phase | Dependencies | Feasibility | Preliminary acceptance |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| CFG-001 | Custom keyboard shortcuts | Surface supported shortcut customization | Adapt controls to user habits | Planned | M7 | INT-004, F-PIP | Discovery | An editable action can be rebound within Chrome limits and conflicts are explained. |
| CFG-002 | Website-specific preferences | Inspect and manage saved site settings | Control behavior by site | Core | M7 | AUD-005, VID-016, EQ-013 | Candidate | A user can see, change, and delete a site entry. Earlier phases may use narrower per-feature editors. |
| CFG-003 | Custom EQ settings | Manage user equalizer presets | Fine-tune and reuse profiles | Planned | M4 | EQ-005 | Candidate | User can create, edit, choose, and delete a valid preset. |
| CFG-004 | Custom scene settings | Create and edit user-defined scene sets | Match individual routines | Planned | M7 | AUT-009 | Candidate | A user-defined scene is previewable, editable and selectable. |
| CFG-005 | Automation settings | Show configurable rules and their enabled state | Control rule execution | Planned | M7 | AUT-008 | Candidate | Rules can be edited or disabled with visible current status. |
| CFG-006 | Settings import and export | Transfer versioned preference files | Back up or move preferences | Planned | M7 | F-MV3 | Candidate | Settings round-trip with validation, scope preview, and unknown-version handling. |
| CFG-007 | Preference synchronization | Evaluate optional preference sync | Reuse selected settings across profiles | Exploratory | M7 follow-up | F-MV3 | Review | Opt-in sync covers only approved fields and disabling it has a defined effect. |
| CFG-008 | Theme preferences | Choose a supported interface theme | Fit a viewing environment | Planned | M7 | Design direction | Candidate | Selected theme persists and maintains required contrast. |
| CFG-009 | Accessibility preferences | Expose supported accessibility settings | Adapt interface feedback | Planned | M7 | Design direction, INT-004 | Candidate | Supported preferences apply consistently and retain keyboard access. |
| CFG-010 | Reset individual preferences | Restore defaults for a selected item | Undo a targeted customization | Planned | M7 | CFG-002 | Candidate | A selected preference resets without changing unrelated preferences. |
| CFG-011 | Reset all settings | Restore documented defaults after confirmation | Recover a clean configuration | Planned | M7 | CFG-010 | Candidate | All designated settings reset and data scope is explained. |
| CFG-012 | Clear history and data | Delete the selected stored data and derived records | Control retained media information | Core | M7 | Privacy specification | Review | Chosen records and their derived data disappear after confirmation, with external copies explained. |
| CFG-013 | Permission management | Inspect and manage granted access | Understand and revoke access | Core | M3 | INT-006, F-MV3 | Discovery | Current grants are visible and revoked access clears affected capabilities. |

## Command Palette

Use one searchable keyboard interface with action availability and an accessible focus model.

| ID | Feature | Description | User value | Priority | Phase | Dependencies | Feasibility | Preliminary acceptance |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| CMD-001 | Search active sources | Search across eligible current media | Find a source by name quickly | Planned | M7 | MED-001, MED-003 | Candidate | Matching rows are searchable and selectable by keyboard. |
| CMD-002 | Playback actions | Execute supported playback commands | Avoid switching surfaces | Planned | M7 | MED-005 | Candidate | A selected action targets the intended eligible media. |
| CMD-003 | Module navigation | Jump to Alloy modules | Reach a focused workspace quickly | Planned | M7 | INT-002 | Candidate | Keyboard selection opens the correct destination and focus. |
| CMD-004 | Activate scenes | Run a selected media scene | Switch workspace context quickly | Planned | M7 | AUT-009 | Candidate | Selection applies the named scene and reports outcomes. |
| CMD-005 | Audio settings actions | Change eligible audio settings | Make quick mixer adjustments | Planned | M7 | AUD-002, AUD-016 | Discovery | A selected action shows scope and updates confirmed settings. |
| CMD-006 | Frequent actions | Provide easily accessed common actions | Reduce repetitive navigation | Planned | M7 | CMD-002, Privacy specification | Candidate | Common actions are keyboard reachable without requiring activity tracking. |
| CMD-007 | Shortcut discovery | Show action bindings and availability | Learn keyboard workflows | Planned | M7 | INT-004, CFG-001 | Candidate | Displayed bindings agree with active supported commands. |

## Media Activity Dashboard

Show live state without durable tracking. Historical summaries, statistics and insights require explicit opt-in and shared deletion controls.

| ID | Feature | Description | User value | Priority | Phase | Dependencies | Feasibility | Preliminary acceptance |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ACT-001 | Current media sessions | Display active media groups | See what's playing at a glance | Planned | M7 | MED-017 | Candidate | Active fixture sessions change live without writing history. |
| ACT-002 | Activity summaries | Summarize eligible recorded activity | Understand recent usage | Exploratory | M7 follow-up | LIB-005, CFG-012 | Review | Aggregates match opted-in fixtures and are removed on deletion. |
| ACT-003 | Local management statistics | Compute scoped statistics locally | Understand patterns in managed media | Exploratory | M7 follow-up | ACT-002 | Review | Known local sample produces the expected statistics with no external transmission. |
| ACT-004 | Usage insights | Present useful interpretations of opted-in activity | Identify actionable playback preferences | Exploratory | M7 follow-up | ACT-003 | Review | Insights explain data scope, omit unrelated browsing, and clear with history. |

## Browser Integration

Validate platform availability, permission scope, and normal entry points on the supported Chrome matrix.

| ID | Feature | Description | User value | Priority | Phase | Dependencies | Feasibility | Preliminary acceptance |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| INT-001 | Toolbar popup | Provide the primary quick-action surface | Act without changing tabs | Core | M2 | F-MV3 | Discovery | Installed foundation opens a keyboard-accessible popup and later modules supply eligible state. |
| INT-002 | Side panel | Provide the persistent workstation entry point | Keep controls available alongside content | Core | M2 | F-MV3 | Discovery | Installed foundation opens the panel and lifecycle is documented across tab switches. |
| INT-003 | Context menu actions | Offer relevant Chrome context actions | Reach media controls in context | Planned | M7 | MED-001, F-MV3 | Discovery | An action appears in its intended context and reports an unavailable target. |
| INT-004 | Browser keyboard shortcuts | Register core extension actions | Control Alloy from the keyboard | Core | M3 | F-MV3 | Discovery | A bound command operates through its normal Chrome shortcut path. |
| INT-005 | Browser media integration | Respect or use supported browser media affordances | Keep media interactions consistent | Exploratory | M5 | F-DISC, F-PIP | Discovery | The verified path cooperates with eligible site behavior without assuming global session access. |
| INT-006 | Permission flows | Request minimum permissions in context | Understand requests before granting them | Core | M2 | F-MV3 | Discovery | A user can grant or deny a scoped request and see functional consequences. |
| INT-007 | Onboarding | Introduce available controls and permission choices | Start with clear expectations | Planned | M8 | INT-006, INT-009 | Candidate | A new user can reach a useful core action and skip optional steps. |
| INT-008 | Update handling | Reconcile state and migrate supported settings | Retain preferences across updates | Core | M2 | F-MV3 | Discovery | Foundation validates update lifecycle. Later schema changes include reproducible migrations and failure handling. |
| INT-009 | Compatibility and error messaging | Explain unsupported, permission-limited and failed actions | Recover without guessing | Core | M3 | F-MV3, Design direction | Candidate | Unsupported, denied and failed actions show actionable and distinct feedback. |

## Future Platform Expansion

Each platform requires separate scope approval and compatibility evidence. Keep the initial implementation Chrome-focused.

| ID | Feature | Description | User value | Priority | Phase | Dependencies | Feasibility | Preliminary acceptance |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PLT-001 | Microsoft Edge | Evaluate a supported Edge distribution | Reach users of a second Chromium browser | Exploratory | Post-M9 | F-PORT | Review | Capability and store gaps are documented before a separate release decision. |
| PLT-002 | Firefox | Evaluate a Firefox implementation path | Reach users outside Chromium | Exploratory | Post-M9 | F-PORT | Review | Runtime and permission differences are assessed against the Chrome feature baseline. |
| PLT-003 | Other Chromium browsers | Evaluate additional browsers when justified | Reach audiences with a demonstrated need | Exploratory | Post-M9 | F-PORT | Review | A chosen browser has documented user value, API gaps and a validation plan. |
