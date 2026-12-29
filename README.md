![Alloy — Media, unified.](docs/assets/branding/hero.svg)

**One extension. Complete media control.** Alloy is an all-in-one media toolkit in development for Google Chrome. Its goal is to give you one place to find what’s playing, control eligible sources, and carry your audio and playback preferences across tabs.

**Status** · Early development · Chrome Manifest V3 · [Compatibility and verification](docs/STATUS.md#limits-of-the-evidence)

[What works today](#what-works-today) · [Product experience](#product-experience) · [Planned capabilities](#planned-capabilities) · [Architecture](#architecture) · [Roadmap](#roadmap) · [Getting started](#getting-started) · [Documentation](#documentation)

## What works today

| | |
| --- | --- |
| ![Popup with a player, one level slider at 300% and three sound presets](docs/assets/screenshots/m65-popup.png) | ![Detected media: video, audio and subtitles with stills, versions and Save](docs/assets/screenshots/m65-downloads.png) |
| ![Speed control open on a video](docs/assets/screenshots/m65-speed.png) | ![Settings of the speed control and its keys](docs/assets/screenshots/m65-speed-settings.png) |
| ![Alloy Mixer with one tab in focus and another turned down](docs/assets/screenshots/m4-mixer.png) | ![Equalizer and compression for one tab, with its live spectrum](docs/assets/screenshots/m4-equalizer.png) |
| ![Speed, timeline and picture controls for one video](docs/assets/screenshots/m5-playback.png) | ![Floating controls for a playing video](docs/assets/screenshots/m5-floating.png) |
| ![A transcript with a search and the segment being said](docs/assets/screenshots/m6-transcript.png) | ![A queue of files, one being read and three waiting](docs/assets/screenshots/m6-queue.png) |

*Browser captures of the built extension with owned media fixtures.*

- **Find what is playing** in the current tab, or in every tab once you allow site access.
- **Control it from one place.** Play, pause, seek within the source's available timeline, request a speed from 0.1× to 16×, open Picture-in-Picture, or jump to the tab.
- **See the speed on the video.** A small number shows what the player really does. Press it, or use S, D and R on the page. Works in full screen. Move it, dim it, change the keys or turn it off.
- **Watch it your way.** Repeat a part between two marks, step frame by frame, and adjust brightness, contrast, color, rotation and mirroring. One press brings the original back.
- **Pick up where you were.** Bookmark a moment, and let Alloy remember a speed or picture for a site. Nothing is kept unless you ask.
- **Keep controls at hand.** A small window holds the controls of one tab, and single keys work in every Alloy view.
- **Act on several tabs at once.** Pause all, resume what you paused, and mute as a group. Alloy says which players did not follow, and leaves tabs you had already muted alone.
- **Previous and next**, on sites that offer them. Off until you turn it on.
- **Find what can be saved.** Downloads lists the video, audio, streams and subtitles of your open tabs, with what is known about each and nothing made up.
- **Save direct files.** Save a file you have permission to keep through Chrome, up to 2 GiB. Eligible formats include MP4, WebM, QuickTime, Matroska, MP3, M4A, AAC, Ogg, FLAC, WAV and WebM audio. A file hosted elsewhere must be loaded anonymously by the player and readable through CORS. Export the sound track of a compatible MP4 or QuickTime without converting it. Queued files are read one at a time.
- **Read along.** Open the captions a page gives its player as a transcript, search it, and press a line to go there. Shift the timing, choose how captions look, or bring your own WebVTT or SubRip file.
- **Take the words with you.** Save accessible captions as WebVTT, SubRip or text. Protected players and players that turned off saving are left alone.
- **Identify media at a glance.** Eligible cover artwork is enabled for new preferences and can be turned off in Settings.
- **One slider for loudness.** From silence to 600%, with 100% in the middle. Above that Alloy lifts quiet sound and leaves loud sound alone. Default, Voice Boost and Bass Boost are one press away.
- **Balance tabs.** Give each tab its own volume and mute, with a master level for the tabs you manage.
- **Shape the sound.** Eight-band equalizer, bass and treble, compression, even loudness, balance and mono for each tab, and a tone for the whole mix. Save your own profiles, share them as files, and let Alloy remember a site.
- **Bring one tab forward.** Focus turns the other managed tabs down and gives them back exactly as they were.
- **See what you hear.** Meters and a live spectrum, measured from the real output. A limiter keeps the mix from clipping.
- **Get your sound back.** Stopping, closing, a failure, or a move to another site returns the tab to normal.

Volume control requires activation in each tab. A level is a number about the signal, not about how loud it is in your room, and Alloy cannot promise a safe listening level. The recorded virtual-speaker tests observed roughly 80 ms of added delay. Timeline and speed availability depend on the browser and player. [Full status](docs/STATUS.md)

## Product experience

Music, video, and meetings compete for attention across tabs. Each site has its own controls and each single-purpose extension adds another place to look. Alloy brings those controls into one workspace with a shared view of the source, its playback state, and the actions available for it.

| Surface | Intended experience |
| --- | --- |
| **Toolbar popup** | See what’s playing, pause or mute a source, adjust managed volume, or open Picture-in-Picture. |
| **Persistent side panel** | Mix tabs, tune playback, work with subtitles and transcripts, manage downloads, and set site preferences. |
| **Floating video and controls** | Keep an eligible video on top while multitasking, with compact controls in a window of their own and a route back to its tab. |

Each surface starts with the current source and its common controls. Detailed controls appear when needed, and context carries into the workspace as you move from a quick action to a longer task. [Design direction](docs/DESIGN.md)

### Intended workflows

- **Manage a browsing session.** Find music, videos, and lectures playing across several tabs and control them without losing your place.
- **Take a meeting.** Switch to a Meeting scene, lower eligible background audio, and restore your prior settings when the meeting ends.
- **Study a recording.** Slow down playback, repeat a passage with A–B markers, or search accessible transcripts and bookmark a timestamp.
- **Work alongside media.** Float a supported video, select an accessible subtitle track, or resume a site at your preferred playback speed.
- **Manage authorized files.** Queue an eligible download, check its progress, or open a local video with a subtitle file you select.

## Planned capabilities

The table describes the whole product as intended. [One hundred and five of its 171 features](docs/FEATURES.md#implementation-record) exist today. Items marked **exploratory** need further feasibility, policy, or platform review.

| Area | Product direction |
| --- | --- |
| [Unified Media Centre](docs/FEATURES.md#unified-media-centre) | Discover accessible media across tabs, display metadata and playback state, control individual sources or groups, and jump to the source tab. |
| [Advanced Audio Mixer](docs/FEATURES.md#advanced-audio-mixer) | Independent tab and master volume for managed sources, native tab mute, focus, ducking, loudness management, stereo balance, and level meters. |
| [Equalizer and audio processing](docs/FEATURES.md#equalizer-and-audio-processing-engine) | Multi-band EQ, built-in and custom profiles, per-tab processing, compression, normalization, and clipping protection. |
| [Advanced video playback](docs/FEATURES.md#advanced-video-playback) | Speed, seeking, loops, A–B repeat, frame steps, timestamp bookmarks, and reversible appearance controls. |
| [Picture-in-Picture and mini-player](docs/FEATURES.md#picture-in-picture-and-mini-player) | Native PiP, floating controls and return to source. **Exploratory:** automatic PiP, a mini-player that stays on top, and an audio-only one. |
| [Download manager](docs/FEATURES.md#download-manager) | Authorized direct files, discoverable formats, progress, queues, history, and the sound of a file. **Exploratory:** eligible segmented streams, remuxing, and conversion. |
| [Subtitle management](docs/FEATURES.md#subtitle-management) | Accessible track and language selection, authorized SRT and VTT export, conversion, timing, and appearance. **Exploratory:** dual-language and floating captions. |
| [Transcript workspace](docs/FEATURES.md#transcript-workspace) | Search accessible transcripts, navigate segments, seek through timestamps, and link passages to bookmarks. |
| [Smart media automation](docs/FEATURES.md#smart-media-automation) | Opt-in focus rules, ducking, sleep timers, site preferences, scenes, and reversible playback actions. |
| [Media library and sessions](docs/FEATURES.md#media-library-and-session-management) | Organize timestamp bookmarks, revisit recently played items, and opt into playback history. **Exploratory:** session restoration. |
| [Local media player](docs/FEATURES.md#local-media-player) | **Exploratory:** open user-selected local audio and video, with playback controls, subtitle loading, and eligible audio processing. |
| [Personalization](docs/FEATURES.md#personalization-and-settings) | Site profiles, shortcuts, EQ presets, custom scenes, settings import and export, themes, and accessibility preferences. |
| [Command palette](docs/FEATURES.md#command-palette) | Search media and actions, move between modules, and control playback or scenes from the keyboard. |
| [Media activity dashboard](docs/FEATURES.md#media-activity-dashboard) | See active sessions. **Exploratory:** optional local activity summaries, statistics, and insights. |
| [Browser integration](docs/FEATURES.md#browser-integration) | Toolbar popup, persistent side panel, relevant context-menu actions, shortcuts, and permission management. |
| [Future platforms](docs/FEATURES.md#future-platform-expansion) | **Exploratory:** Edge, Firefox, and other browser targets with a demonstrated need after the Chrome release. |

The [feature catalogue](docs/FEATURES.md) tracks individual requirements, dependencies, and evidence criteria.

## Architecture

The service worker makes the decisions, page agents watch media inside pages, and a hidden page holds the sound of tabs under volume control and files on their way to disk. The popup and side panel show one shared state, so they always agree.

```mermaid
flowchart TD
  UI["Popup and side panel"] -->|Requests| Worker["Service worker"]
  Worker -->|One shared state| UI
  Worker <--> Agent["Page agents"]
  Worker <--> Audio["Hidden page"]
  Tab["Tab sound, after you turn it on"] --> Audio
  Audio --> Speakers["Speakers"]
```

[Architecture](docs/ARCHITECTURE.md) · [Decisions](docs/DECISIONS.md) · [Browser findings](docs/findings/ALLOY-M1-01.md)

| Layer | Used |
| --- | --- |
| Platform | Chrome Extension Manifest V3 |
| Application | TypeScript in strict mode, React, Vite |
| Audio | Tab Capture, an offscreen document, Web Audio with an audio worklet |
| Verification | Vitest, Playwright in real Chrome with recorded audio, axe, ESLint, Prettier, GitHub Actions |

## Roadmap

| Milestone | Focus | Status |
| --- | --- | --- |
| **M0** | Repository initialization, specification, and presentation | Complete |
| **M1** | Technical discovery and feasibility | Complete, see [findings](docs/findings/ALLOY-M1-01.md) |
| **M2** | Engineering foundation, playback fixes and interface refinement | Engineering changes delivered |
| **M3** | Core Media Centre and direct downloads | Complete within verified scope, see [findings](docs/findings/ALLOY-M3.md) |
| **M3-02** | Independent audit and download hardening | [Validation and open items](docs/findings/ALLOY-M3-02.md) |
| **M4** | Audio engine, equalizer and mixer | Complete within verified scope, see [findings](docs/findings/ALLOY-M4.md) |
| **M4-02** | Audio reliability and performance | Complete, owner acceptance pending, see [findings](docs/findings/ALLOY-M4-02.md) |
| **M5** | Advanced playback and floating players | Complete within verified scope, owner acceptance pending, see [findings](docs/findings/ALLOY-M5.md) |
| **M6** | Download queue, subtitles and transcripts | Complete within verified scope, owner acceptance pending, see [findings](docs/findings/ALLOY-M6.md) |
| **M6.5** | Core experience: one level slider, detected media, speed on the video | Complete within verified scope, owner acceptance pending, see [findings](docs/findings/ALLOY-M6.5.md) |
| **M6.5-02** | Audio transients, direct-file safety, speed keys and caption lifecycle | See the [engineering findings and acceptance scope](docs/findings/ALLOY-M6.5-02.md) |
| **M7** | Intelligent utilities and personalization | Planned |
| **M8** | Product refinement | Planned |
| **M9** | Distribution | Planned |

[Milestone scope and acceptance criteria](docs/ROADMAP.md)

## Privacy and security

Alloy’s design keeps media processing and preferences local by default, with minimal data collection and telemetry off. Audio capture requires an explicit action and clear capture and permission status. History and activity tracking are opt-in, and users can inspect and clear data Alloy stores. Download and export workflows are limited to accessible, authorized media and exclude DRM or access-control circumvention. [Privacy specification](docs/PRIVACY.md) · [Security requirements](SECURITY.md)

## Getting started

Use Node 22.18 or newer and an up-to-date Chrome build. The manifest minimum is Chrome 116, with a bounded playback smoke test at that version. [Compatibility details](docs/STATUS.md#limits-of-the-evidence)

```sh
git clone https://github.com/shikhar-sahay/alloy.git
cd alloy
npm ci
npm run build
```

1. Open `chrome://extensions` and turn on **Developer mode**.
2. Choose **Load unpacked** and select the `dist` folder.
3. Pin Alloy from the puzzle-piece menu.
4. Play something, click the Alloy icon in that tab, and choose **Control volume**.
5. Open the side panel with the panel button at the top of the popup.

Check `chrome://extensions/shortcuts` for the shortcuts: Alt+Shift+A opens Alloy, Alt+Shift+C turns volume control on or off, and Alt+Shift+P toggles Picture-in-Picture.

| Command | Does |
| --- | --- |
| `npm run dev` | Rebuilds on change. Press reload on the extension's card to pick it up. |
| `npm run check` | Everything that does not need a browser: types, lint, format, docs, tests, build |
| `npm run test:browser` | The built extension in Chrome. Linux runs recorded output; Windows can select the headed native suite. [Requirements](docs/TESTING.md#browser-tests) |

The [M1 experiment](experiments/mv3-media-spike/README.md) is a separate research extension. Do not load it for normal use.

Alloy is developed by two people working with Codex and Claude Code. Contributors can use the [collaboration guide](CONTRIBUTING.md) to coordinate assignments, commits, and reviews.

## Documentation

| Area | Canonical references |
| --- | --- |
| Product and design | [Product specification](docs/PRODUCT.md) · [Design direction](docs/DESIGN.md) |
| Architecture and discovery | [Architecture](docs/ARCHITECTURE.md) · [Feasibility plan](docs/FEASIBILITY.md) · [M1 findings](docs/findings/ALLOY-M1-01.md) · [Decision records](docs/DECISIONS.md) |
| Roadmap and tracking | [Roadmap](docs/ROADMAP.md) · [Feature catalogue](docs/FEATURES.md) · [Current status](docs/STATUS.md) |
| Engineering standards | [Testing strategy](docs/TESTING.md) · [Pull request template](.github/pull_request_template.md) |
| Security and privacy | [Security requirements](SECURITY.md) · [Engineering privacy specification](docs/PRIVACY.md) |
| Collaboration and agents | [Contributing](CONTRIBUTING.md) · [Agent instructions](AGENTS.md) · [Claude Code entry point](CLAUDE.md) |
