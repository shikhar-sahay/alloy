# Architecture

How the Alloy extension is built. It reflects the code in `src/` as of [ALLOY-M6.5](STATUS.md). Reasons and alternatives are in the [decision record](DECISIONS.md), and browser evidence is in the [M1 findings](findings/ALLOY-M1-01.md).

## Runtime

```mermaid
flowchart TD
  UI["Popup, side panel and floating controls"] -->|Requests| Worker["Service worker"]
  Worker -->|Writes| Session["Session storage: media and capture state"]
  Worker -->|Writes| Local["Local storage: settings"]
  Session -->|Change events| UI
  Local -->|Change events| UI
  Agent["Page agent in each allowed frame"] -->|Reports| Worker
  Worker -->|Commands through chrome.scripting| Agent
  Agent <-->|Three DOM events, opt-in| Tracks["Track script in the page's own world"]
  Agent -->|A chosen file, piece by piece| Hidden
  Worker -->|Address of a file held by Alloy| Chrome["Chrome's download manager"]
  Chrome -->|State of Alloy's own downloads| Worker
  Worker -->|Requests| Hidden["Hidden page: sound and files"]
  Hidden -->|Stream ended, file arrived| Worker
  Hidden <-->|Live levels, while visible| UI
  Tab["Captured tab audio"] --> Hidden
  Hidden --> Speakers["Output device"]
```

| Context | Code | Owns | Never does |
| --- | --- | --- | --- |
| Service worker | `src/background/` | Shared state, settings, permission follow-up, every decision to start or end capture | Hold audio, or assume it stays alive |
| Page agent | `src/content/agent.ts` | References to media elements in one frame, the repeats running there, the inline style of a video whose picture it changed, Alloy's captions, the speed control and its keys | Change anything else on a page, or act on an element it was not told to |
| Track script | `src/content/tracks.ts` | References to two handlers the page gave Chrome | Hold privileges, or talk to the extension |
| Hidden page | `src/offscreen/` | Streams, the audio graph, the limiter, live measurements, and files on their way to Chrome | Decide anything, touch settings, or keep samples or files longer than needed |
| Popup, side panel and floating controls | `src/popup/`, `src/sidepanel/`, `src/floating/`, `src/ui/` | UI-only state, such as the selected source or a slider being dragged | Keep their own copy of media state |
| Shared contracts | `src/core/` | Types, message contracts, validation, capabilities, settings schema, source ordering | Import from any other folder |

The build makes two passes. Extension pages, the worker and the audio worklet are ES modules. The page agent and the track script are classic scripts, because `chrome.scripting` cannot inject modules. See `scripts/build.ts`.

## State ownership

| State | Owner | Where it lives |
| --- | --- | --- |
| Players and playback | Page agent reports, worker records | `storage.session`, cleared with the browser session |
| Tab audibility and mute | Chrome, worker records | `storage.session` |
| Capture sessions, with volume, mute and sound of each tab | Worker (`CaptureCoordinator`) decides, audio page plays | `storage.session` |
| Which tab has focus, and how far the others are turned down | Worker (`FocusCoordinator`) | `storage.session` |
| Group records | Worker (`GroupCoordinator`) | `storage.session` |
| Downloads | Chrome. Worker (`DownloadCoordinator`) restates its records | `storage.session`, and `storage.local` if the user keeps the list |
| A file being saved | Hidden page (`FileShelf`), for as long as the worker names it | The extension's private file system |
| Files waiting to be read | Worker (`DownloadCoordinator`). Records in the session state describe them | Worker memory |
| Settings, with the tone of the mix and the look of captions | Worker (`Preferences`) | `storage.local`, versioned |
| Sound profiles and remembered sites | Worker (`Preferences`) | `storage.local`, under its own versioned key |
| Remembered speeds and pictures, bookmarks | Worker (`PlaybackCoordinator` decides, `Preferences` writes) | `storage.local`, under its own versioned key |
| The speed of a video | The player. The page agent sets it and shows it | The page |
| Marks of a repeated part, a changed picture | Page agent. Reports restate them | The page, until its media changes |
| Which text tracks exist, and what Alloy shows on a video | Page agent. Reports restate it | The page, `storage.session` for the names |
| Cues | The page. The page agent for files the user opened | Read on request, in the view that asked |
| The last bookmark that was opened, and how it went | Worker (`PlaybackCoordinator`) | `storage.session` |
| Levels and frequencies | Audio page measures, views draw | Nowhere. Each reading replaces the one before |
| Permissions | Chrome | Read with `chrome.permissions`, mirrored for views |
| View-only state | React components | Memory |

- **One writer.** Only `StateStore` writes media state and only `Preferences` writes settings. Changes are functions applied to the latest value, so parallel events cannot overwrite each other.
- **Views subscribe to storage.** Both surfaces render from the same snapshot and hear about changes through `storage.onChanged`. They cannot disagree, and an open panel does not keep the worker awake. See [ADR-013](DECISIONS.md#adr-013--shared-state-through-session-storage).
- **Position is extrapolated.** A report carries the position, the time it was read and whether playback is advancing. The timeline holds an input preview during a drag and submits the final value. Views return to the confirmed position after the worker records a command result.
- **Tabs with nothing to show are dropped**, so state never becomes a list of what the user has open.

## Messaging

`src/core/messaging.ts` holds one contract per receiving context. Each request names who may send it and the exact shape it carries. `serve` rejects unknown requests, senders that are not allowed, and malformed or extra fields before any handler runs. `call` adds a timeout and turns failures into `AlloyError` with a stable code. Chrome pairs replies with requests, so no correlation id is needed.

| Receiver | Requests | Accepted from |
| --- | --- | --- |
| Worker | `state.refresh`, `capture.start`, `capture.stop`, `tab.volume`, `tab.mute`, `tab.sound`, `tab.focus`, `focus.set`, `profile.save`, `profile.delete`, `profile.import`, `site.save`, `site.forget`, `media.command`, `media.range`, `media.look`, `media.source`, `playback.keep`, `playback.forget`, `bookmark.add`, `bookmark.open`, `bookmark.delete`, `floating.open`, `group.playback`, `group.mute`, `text.open`, `text.import`, `text.show`, `text.hide`, `text.export`, `download.start`, `download.retry`, `download.refresh`, `download.cancel`, `download.show`, `download.clear`, `settings.update`, `settings.reset` | Popup, side panel and floating controls |
| Worker | `agent.report` | Page agents |
| Worker | `audio.ended` | Audio page |
| Page agent | `release` | Worker, over `chrome.tabs.sendMessage` |
| Audio page | `audio.prepare`, `audio.attach`, `audio.detach`, `audio.volume`, `audio.mute`, `audio.sound`, `audio.duck`, `audio.master`, `audio.list` | Worker |

Page agents carry the extension's id, so senders are identified by the URL Chrome supplies. The tab, frame and document of a report also come from Chrome, never from the report.

Levels are the exception to this table. They go straight from the audio page to an open view over a `BroadcastChannel`, because every extension message would wake the worker many times a second. The channel carries numbers only, both ends validate them, and nothing said on it can change sound. [ADR-024](DECISIONS.md#adr-024--meters-go-straight-from-the-audio-page-to-an-open-view)

To add a request, add it to the contract. The compiler then requires a handler.

## Discovery and playback

- The agent runs where Chrome allows it: in a tab where the user opened Alloy (`activeTab`), and on sites the user granted. It covers the document, open and closed shadow roots, and permitted frames.
- It listens for media events and added elements. It reports on real changes only.
- A target is a tab, a `documentId` and an element id. The agent rotates the id when the media resource changes and discards detached references. Discovery ranks playing, usable and visible players, using recent playback to break ties.
- Commands go through `chrome.scripting.executeScript`. Chrome checks the grant again each time, and a click in Alloy counts as a user action in the page, which playback and Picture-in-Picture need.
- The agent clamps ordinary scrubber seeks to the nearest reachable range. Exact navigation refuses an unreachable timestamp and waits up to five seconds for an observed landing. It reads back playback and rate outcomes. The worker applies the result snapshot before it acknowledges the command and prefers newer frame observations over older scan data.

## Playback tools

- **Repeat** `content/repeat.ts` aims one timer at the end mark and corrects it with the player's own events. Its seeks are not reported one by one: views know the range and work out the position. Seeking past the end on purpose leaves the range alone until playback is back inside it. After three refused moves it gives up and says so. [ADR-028](DECISIONS.md#adr-028--repeats-frames-and-pictures-live-in-the-page-agent)
- **Frames** `content/frames.ts` seeks and reads which frame Chrome then shows. A step counts as exact only when the original frame immediately precedes the candidate and a final observation confirms that candidate is presented. [ADR-029](DECISIONS.md#adr-029--a-frame-step-is-proven-or-called-approximate)
- **Picture** `content/picture.ts` writes `filter` and `transform` in the inline style of one video, on top of what the site's styles come to. Reset puts the inline values back exactly. If the site writes one of the two, the site wins and Alloy lets go. [ADR-030](DECISIONS.md#adr-030--the-site-owns-its-picture)
- **Letting go** Repeats and pictures end when the media changes, the element leaves the page, site access is withdrawn, or the extension is updated or removed. For the last case the agent checks every five seconds, only while it holds something.
- **Remembered sites** The registry announces each player that becomes usable. The coordinator checks the top-level document, origin, live tab and preference generation. The agent checks its origin again and applies the record once per media in ordinary windows.
- **Bookmarks** hold a reduced page address, title, kind, time and length. Opening one finds or opens the reviewed address. It can automatically seek a verified live instance; otherwise the user chooses a currently eligible player. [ADR-031](DECISIONS.md#adr-031--a-bookmark-names-a-page-and-proves-the-player)

Future timestamp clients use the [M6 integration contract](M6-INTEGRATION.md). A bookmark can automatically seek only a verified live instance; other candidates require explicit selection.

## Floating players

The floating video is Chrome's own Picture-in-Picture. The floating controls are an ordinary extension window for one tab, `floating.html?tab=<id>`. It reads the same shared state as the other views and owns nothing. There is one, found through `chrome.runtime.getContexts`, so a restarted worker cannot open a second. [ADR-032](DECISIONS.md#adr-032--chrome-floats-the-video-and-a-window-of-alloys-own-holds-the-controls)

| Event | Floating video | Floating controls |
| --- | --- | --- |
| Pause, end | Stays | Show it |
| New media in the same player | Stays | Follow it |
| Navigation | Chrome closes it | Say that no player is there, and follow the next one |
| Tab closes | Chrome closes it | Say so, and offer to close |
| Closed by the user | Playback goes on | Playback goes on |
| Another one is asked for | Chrome moves to the new video | The same window turns to the new tab |
| Worker restarts | Not affected | Not affected |
| Extension updates | Stays | Chrome closes the window |
| Access withdrawn | Stays | Say that no player is there |
| Full screen | Chrome closes it | Not affected |

## Group actions

`groupScope` in `core/sources.ts` works out what each button would touch. The view shows that number and sends exactly those targets. `GroupCoordinator` runs one action at a time, gives every target its own outcome, waits 300 ms and reads the state again before calling anything a success. It remembers which players a group paused and which tabs a group muted, and forgets each one as soon as someone else changes it. [ADR-017](DECISIONS.md#adr-017--group-actions-name-their-targets-and-report-each-outcome)

## Track commands

With the setting on, `tracks.js` runs at document start in the page's own world on allowed sites. It notes the previous and next handlers a site registers. The agent asks it which exist and tells it which to run, through `document` events named in `core/tracks.ts`. The agent then waits until the player, its metadata or the page changes. A track command is bound to the document rather than to one player, because the site replaces the player while answering. [ADR-018](DECISIONS.md#adr-018--track-buttons-use-the-sites-own-commands-and-are-opt-in)

## Downloads

1. The agent reports the active file's format and resolution, or a refusal reason. Passive discovery makes no request.
2. The worker claims the file key in session state, checks permission and tab eligibility, and runs the isolated agent in the named document. The agent revalidates the selected player and direct file.
3. The worker tells the hidden page to expect one file from one document. The isolated agent requests it without credentials or a referrer and declines redirects. Same-origin reads use `same-origin` mode. For a different origin, only the loaded anonymous direct file with no query or fragment is eligible, and the browser must grant the agent access through CORS. The agent sends the bytes over a port, at most one MiB at a time, and waits after each piece is written. The hidden page checks the length and validates the file prefix even when it spans several pieces.
4. `FileShelf` in `offscreen/files.ts` accepts them only from the document it was told to expect. It checks the first bytes, the order, the length and the free space, and tells the worker when all of it is there.
5. The agent confirms that the player still holds that file. The hidden page makes an address for it, or for its sound alone with `core/mp4.ts`. The worker checks that this is an address of Alloy's, checks permission again, cleans the name and hands it to Chrome.
6. When Chrome is done, or the job failed or was cancelled, the file is deleted.
7. The Downloads view polls byte counts for the current phase. After restart, a receipt reconciles by Chrome number, start time and the extension's id. A read or Chrome transfer with a missing receipt remains unknown.

`OffscreenPage` alone opens and closes the hidden page. It stays while a tab is under volume control, a record needs its file, or a file is on its way. [ADR-045](DECISIONS.md#adr-045--a-file-waits-on-the-extensions-disk-not-in-the-pages-memory)

`core/resources.ts` turns the reports of all players into the list under Detected. It adds nothing of its own. [ADR-044](DECISIONS.md#adr-044--detected-media-is-a-list-of-what-players-report-with-more-formats-and-versions)

A file that is asked for while another is being read waits in line. One is read at a time, first asked first read. At its turn `eligible` and the page agent check everything again. [ADR-035](DECISIONS.md#adr-035--the-queue-lives-in-the-workers-memory)

```text
queued -> preparing -> starting -> in-progress <-> paused / attention
                                       |-> completed | cancelled | interrupted | failed
queued, and the worker ended or the permission went -> interrupted
any other active state, no record in Chrome or no permission -> unknown
```

`chrome.downloads.onChanged` reports every download in the browser. The worker compares the number with its own records and ignores the rest. [ADR-019](DECISIONS.md#adr-019--save-direct-files-through-chrome-and-check-what-arrives) · [ADR-020](DECISIONS.md#adr-020--the-list-of-saved-files-is-kept-only-on-request)

## Subtitles and transcripts

```mermaid
flowchart LR
  View["Subtitles view"] -->|text.open| Worker["TextCoordinator"]
  Worker --> Agent["Page agent: text.ts"]
  Agent -->|Cues, checked in the worker| View
  View -->|text.show, offset| Worker
  Agent --> Overlay["overlay.ts, above the video"]
  View -->|media.command seek-exact| Player["The M5.5 navigation"]
```

- **Discovery** is part of the ordinary report: kind, language, label, state and count for each track. Nothing is loaded for it.
- **Reading** `content/text.ts` switches a track that is off to hidden, waits up to ten seconds for Chrome to load it, copies the cues and switches it back. [ADR-036](DECISIONS.md#adr-036--text-is-read-on-demand-and-kept-nowhere)
- **Cues** have one model in `core/timedtext.ts`, with the parsers, writers, shifting and search. All of it is pure. [ADR-038](DECISIONS.md#adr-038--a-small-parser-of-alloys-own-for-webvtt-and-subrip)
- **Captions** `content/overlay.ts` draws them in one element of Alloy's. It aims one timer at the next change of text. The page agent gives a pending Show request ownership for that media. A newer Show, Hide or media removal invalidates the request before it can install a layer. [ADR-037](DECISIONS.md#adr-037--alloy-draws-its-own-captions-and-leaves-the-sites-alone)
- **Changes** Captions on a video look at the track with every update of the player, and read it again if its entries changed.
- **Transcript** `ui/components/transcript.tsx` draws segments in memoized blocks of a hundred. The playhead marks rows without React. Seeking uses `seek-exact`, as the [integration contract](M6-INTEGRATION.md) describes.
- **Export** is written in the worker from a new read, after it checked the revision, the player and the tab. The view saves the text as a file. A file the user opened is written by the view itself.

## Speed on videos

`content/speed.ts` puts one control on each video and listens for the page keys. `SpeedOverlays.sync` runs with every report of the agent and compares the videos that should have a control with those that do, so nothing is left behind. The control and the keys call the same rate command as every view. `content/pin.ts` keeps an element of Alloy's above a video, for captions and speed alike. The agent reads the settings itself and follows their changes. The only thing it sends besides reports is the corner a control was dragged to. [ADR-042](DECISIONS.md#adr-042--the-speed-control-is-an-element-of-alloys-above-each-video) · [ADR-043](DECISIONS.md#adr-043--page-keys-are-taken-only-when-they-did-something)

The page listener sees bubbling keys after the website's handlers. A focused speed control handles its own keys for its exact video inside the closed shadow host. Those keys stop there, so the page handler cannot apply a second action. Custom rate inputs keep their editing keys.

## Capabilities

`src/core/capabilities.ts` is the only place that decides what can be done. Each answer is `supported`, `unsupported`, `permission-required`, `activation-required`, `unavailable` or `error`, with a reason in plain words that views display. Element capabilities (play, pause, seek, rate, repeat, frame steps, picture, Picture-in-Picture, subtitles, bookmarks) are separate from tab capabilities (discovery, mute, capture, processing), because a tab that only uses Web Audio can be mixed but not paused.

## Audio lifecycle

1. The user opens Alloy in a tab or presses the shortcut there. Without that, Chrome refuses capture.
2. The worker opens the audio page and asks it to start its output. The output has to deliver a block of sound before it counts as ready.
3. The worker gets a single-use stream id and reads the tab's mute once more. The audio page builds the tab's own graph, waits until that works too, and only then opens the stream. The tab is now heard only through Alloy. All waiting that Alloy can control lies before this moment, which keeps the gap short.
4. Capture ends when the user stops it, the tab closes or leaves the site, or something fails. Stopping the tracks gives the tab its normal sound back, so every path does that first.
5. When the last session ends, the audio page closes.

Three kinds of failure end differently:

| Failure | Who notices | What is released | What the user sees |
| --- | --- | --- | --- |
| The start does not succeed | `AudioEngine.prepare` or `attach` | Whatever that start had opened. Other tabs stay managed | Volume control could not start |
| The stream of a tab ends | `ended` on its track | That tab | Interrupted |
| A processor throws while playing | `processorerror` on its node | That tab, or every tab if it was the shared output, which is then discarded | Interrupted |

In each case the worker asks the audio page what it still holds and makes sessions, focus and badges match. An audio page that does not answer is closed, which frees every tab. [ADR-027](DECISIONS.md#adr-027--a-processor-is-proven-before-use-and-given-up-when-it-fails)

### Signal path

```text
tab stream -> tone -> strip --+
tab stream -> tone -> strip --+-> tone -> output -> speakers

tone    headroom -> bass, 8 bands, treble   or, while flat, headroom alone

strip   compressor -> loudness -> boost -> mono -> balance -> volume x mute x focus
output  master level -> limiter
```

- **Files** `core/sound.ts` has the ranges, curves, presets and file format. `offscreen/graph.ts` builds the nodes, over any audio context, so tests render the production graph. `offscreen/dsp.ts` is the arithmetic of the strip and the output, free of browser APIs. `offscreen/worklet.ts` runs it on the audio thread.
- **Nodes** Three gains, ten of Chrome's own filters and one worklet for each tab, and the same once for the mix. All of them exist from the start. The filters are connected only while the tone is not flat, and `ToneStage` crossfades between the two ways. Nothing else is ever rewired. [ADR-023](DECISIONS.md#adr-023--chrome-filters-for-tone-one-worklet-per-tab-for-the-rest)
- **Only the boost amplifies.** A raised band first turns everything down by the highest point of its curve. The compressor has no make-up gain, and loudness only turns down. A level above 100% and the lift of a preset go into one `Booster`, which stops at a loudness and takes down the peaks it raised. At 100% without a preset it does nothing and costs nothing. [ADR-040](DECISIONS.md#adr-040--one-slider-and-a-boost-that-stops-at-a-loudness)
- **The limiter is part of the only way out.** It looks 1.5 ms ahead and keeps every sample at or below −0.3 dBFS. If the worklet cannot load, capture does not start. [ADR-022](DECISIONS.md#adr-022--a-limiter-ends-the-graph-and-boosts-bring-their-own-headroom)
- **Three levels per tab, one owner each.** Volume and mute belong to the user, the focus level to `FocusCoordinator`. They multiply, and none is ever written into another. [ADR-021](DECISIONS.md#adr-021--volume-mute-focus-and-capture-have-separate-owners)
- **Focus follows from state.** The level of each tab is computed from who has focus, whether that tab is audible, unmuted and above 0%, and the chosen strength. A level that fails to arrive is tried again a few times. A late event or a restart gives the same answer.
- **Changes are ramps.** Sliders move in 20 to 30 ms. Mute and focus use the length set under Fades.
- **Bypass** turns off tone, dynamics, balance and mono of a tab. Volume, mute, focus and protection stay.
- **Measuring** happens only while a view asks for it, once a second. The output processor reads every strip and sends one message for all. The frequency analyser is connected for the one curve that was opened last, over all views.

The tab boost constrains each stereo pair before it reaches the mix. It never adds gain to a sample already above −3 dBFS and leaves the master limiter in place for overlapping tab signals. The boost meter reports the loudness controller setting, which can exceed the gain applied to an individual transient.

### Lifecycle rules

- Start, stop and reconciliation run in one queue.
- **Mute** sets both Chrome's tab mute and the graph ([ADR-010](DECISIONS.md#adr-010--mute-captured-tabs-in-the-audio-graph)). Changes of one tab run in order, and each reads Chrome's present answer, so an old event cannot undo a newer one.
- **Badges** follow the recorded sessions, whatever ended them.
- **Leaving the site** ends capture ([ADR-012](DECISIONS.md#adr-012--capture-across-navigation)).
- **After a restart** the worker asks the audio page what is live. A recorded session with no stream is shown as interrupted. Nothing restarts capture by itself.
- **A tab's level goes to 600%, everything else stops at 100%**: the master level, focus and the level new tabs start with.
- **A remembered site** gives its volume and sound to a new session at the moment the user starts it, and never starts one. Chrome confirms the tab, its site and that it is not Incognito before an entry is written ([ADR-025](DECISIONS.md#adr-025--profiles-are-tone-curves-and-sites-are-remembered-on-request)).

## Settings

`src/core/settings.ts` defines the schema, defaults and version. Reading keeps every valid field and replaces only damaged ones. To change the format, raise `SETTINGS_VERSION` and add the step from the old version to `migrations`. Sound profiles and remembered sites have their own key and version, defined in `core/sound.ts`. A damaged entry there is dropped without its neighbours.

## Where future modules fit

No folders exist for these yet. Add them with their first working feature.

| Category | Attaches to |
| --- | --- |
| Media Centre | Search, filters and pins work on the list from `listSources`. |
| Audio mixer | Further processing goes into `Strip` in `offscreen/dsp.ts`, before the three levels. An output selector would call `setSinkId` on the one audio context. |
| Downloads | Processing works on the file `FileShelf` holds, as `soundOf` does. Files from other hosts would change `find` in `content/files.ts`, after [ADR-047](DECISIONS.md#adr-047--advanced-processing-revisited) is decided. Streams must not widen `judgeFile`. |
| Subtitles and transcripts | A second language is a second cue list in `Overlay`. Bookmarks from a segment use the cue's time with `bookmark.add`. |
| Automation | A worker module reacting to `StateStore` changes, using `chrome.alarms` for time. Rules may never start capture. Audio rules can call `FocusCoordinator.set` and `setSound`. |
| Mini-player on top | Document Picture-in-Picture opens from the floating controls window and from nowhere else in Alloy. |
| Library and sessions | Names, notes and groups extend the bookmark record in `core/playback.ts`, with a new version. History needs its own opt-in. |
| Local player | An extension page that reuses the agent's element handling directly. |
| Personalization | Separate storage keys with the same validation and migration approach. |
| Command palette | A side-panel view over the same `call` functions the buttons use. |
| Activity | Reads library data. Nothing is collected before the user opts in. |
| Browser integration | Context menus and further commands in `background/index.ts`. |
| Other browsers | `chrome.*` is used directly. Firefox has no `tabCapture` or offscreen documents, so audio would need a different runtime. |

A new side-panel destination is one entry in `VIEWS` and one in `PAGES`. Add it when it works, not before.

## Known limits

- An `Audio` object that a page never adds to its document, and sound made only with Web Audio, can be mixed but not played, paused or seeked.
- A shadow root attached to an existing element after the agent has looked at it is found at the next scan, not at once.
- Frames from other sites need site access.
- A tab can be captured by one extension at a time.
- Chrome keeps calling a tab audible for about two seconds after it falls silent, so focus lets go that much later.
- One frequency view is live at a time.
- Tracks inside a media file, and captions a site draws itself, are not visible to an extension.
- Another site can be captured for a fraction of a second while Chrome reports the navigation.
- If the extension process crashes, sound returns but the user has to reload Alloy.
