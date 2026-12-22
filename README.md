![Alloy — Media, unified.](docs/assets/branding/hero.svg)

**One extension. Complete media control.** Alloy is an all-in-one media toolkit in development for Google Chrome. Its goal is to give you one place to find what’s playing, control eligible sources, and carry your audio and playback preferences across tabs.

**Status** · Technical discovery · Chrome first · Manifest V3 · [M1 findings ready for review](docs/STATUS.md)

[Product experience](#product-experience) · [Planned capabilities](#planned-capabilities) · [Architecture](#architecture) · [Roadmap](#roadmap) · [Getting started](#getting-started) · [Documentation](#documentation)

## Product experience

Music, video, and meetings compete for attention across tabs. Each site has its own controls and each single-purpose extension adds another place to look. Alloy brings those controls into one workspace with a shared view of the source, its playback state, and the actions available for it.

| Surface | Intended experience |
| --- | --- |
| **Toolbar popup** | See what’s playing, pause or mute a source, adjust managed volume, or open Picture-in-Picture. |
| **Persistent side panel** | Mix tabs, tune playback, work with subtitles and transcripts, manage downloads, and set site preferences. |
| **Floating mini-player** | Keep an eligible source visible while multitasking, with focused controls and a route back to its tab. |

Each surface starts with the current source and its common controls. Detailed controls appear when needed, and context carries into the workspace as you move from a quick action to a longer task. [Design direction](docs/DESIGN.md)

### Intended workflows

- **Manage a browsing session.** Find music, videos, and lectures playing across several tabs and control them without losing your place.
- **Take a meeting.** Switch to a Meeting scene, lower eligible background audio, and restore your prior settings when the meeting ends.
- **Study a recording.** Slow down playback, repeat a passage with A–B markers, or search accessible transcripts and bookmark a timestamp.
- **Work alongside media.** Float a supported video, select an accessible subtitle track, or resume a site at your preferred playback speed.
- **Manage authorized files.** Queue an eligible download, check its progress, or open a local video with a subtitle file you select.

## Planned capabilities

Extension implementation has yet to begin. The table describes intended workflows. Items marked **exploratory** need further feasibility, policy, or platform review.

| Area | Product direction |
| --- | --- |
| [Unified Media Centre](docs/FEATURES.md#unified-media-centre) | Discover accessible media across tabs, display metadata and playback state, control individual sources or groups, and jump to the source tab. |
| [Advanced Audio Mixer](docs/FEATURES.md#advanced-audio-mixer) | Independent tab and master volume for managed sources, native tab mute, focus, ducking, loudness management, stereo balance, and level meters. |
| [Equalizer and audio processing](docs/FEATURES.md#equalizer-and-audio-processing-engine) | Multi-band EQ, built-in and custom profiles, per-tab processing, compression, normalization, and clipping protection. |
| [Advanced video playback](docs/FEATURES.md#advanced-video-playback) | Speed, seeking, loops, A–B repeat, timestamp bookmarks, and reversible appearance controls. **Exploratory:** frame navigation. |
| [Picture-in-Picture and mini-player](docs/FEATURES.md#picture-in-picture-and-mini-player) | Native PiP with eligible controls and return to source. **Exploratory:** automatic PiP, custom floating controls, and an audio-only mini-player. |
| [Download manager](docs/FEATURES.md#download-manager) | Authorized direct files, discoverable formats, progress, queues, and history. **Exploratory:** eligible segmented streams, remuxing, audio export, and conversion. |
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

The proposal coordinates the popup and side panel through validated messages. Content scripts handle eligible page media. An independently evaluated audio context would process explicitly captured streams.

```mermaid
flowchart TD
  Popup["Toolbar popup"] --> Messaging["Shared messaging"]
  Panel["Side panel"] --> Messaging
  Messaging <--> Worker["Background service worker"]
  Worker <--> Content["Content scripts"]
  Worker <--> Features["Feature modules"]
  Worker <--> APIs["Chrome APIs"]
  Worker <--> Storage["Local storage"]
  Worker <--> Audio["Candidate audio context"]
  APIs -->|Authorized tab stream| Audio
```

[Provisional architecture and trust boundaries](docs/ARCHITECTURE.md) · [Technical investigations](docs/FEASIBILITY.md)

### Provisional stack

| Layer | Direction |
| --- | --- |
| Platform | Chrome Extension Manifest V3 and Chrome Extension APIs |
| Application | Strict TypeScript, React, and Vite |
| Audio | Web Audio API, Tab Capture API, and an offscreen document candidate |
| Verification | Vitest and Playwright or a suitable Chrome browser harness |

## Roadmap

| Milestone | Focus | Status |
| --- | --- | --- |
| **M0** | Repository initialization, specification, and presentation | Complete |
| **M1** | Technical discovery and feasibility | [Findings](docs/findings/ALLOY-M1-01.md) in review |
| **M2** | Engineering foundation | Planned |
| **M3** | Core Media Centre | Planned |
| **M4** | Audio infrastructure | Planned |
| **M5** | Advanced playback | Planned |
| **M6** | Downloads, subtitles, and transcripts | Planned |
| **M7** | Intelligent utilities and personalization | Planned |
| **M8** | Product refinement | Planned |
| **M9** | Distribution | Planned |

[Milestone scope and acceptance criteria](docs/ROADMAP.md)

## Privacy and security

Alloy’s design keeps media processing and preferences local by default, with minimal data collection and telemetry off. Audio capture requires an explicit action and clear capture and permission status. History and activity tracking are opt-in, and users can inspect and clear data Alloy stores. Download and export workflows are limited to accessible, authorized media and exclude DRM or access-control circumvention. [Privacy specification](docs/PRIVACY.md) · [Security requirements](SECURITY.md)

## Getting started

Clone the repository if you have access, then open the [current status and handoff](docs/STATUS.md).

```sh
git clone https://github.com/shikhar-sahay/alloy.git
cd alloy
```

The product extension does not exist yet. Its installation, development commands, and tests will arrive with the M2 engineering foundation. The [M1 experiment](experiments/mv3-media-spike/README.md) can be loaded to try the audio findings. Alloy is developed by two people working with Codex and Claude Code. Contributors can use the [collaboration guide](CONTRIBUTING.md) to coordinate assignments, commits, and reviews.

## Documentation

| Area | Canonical references |
| --- | --- |
| Product and design | [Product specification](docs/PRODUCT.md) · [Design direction](docs/DESIGN.md) |
| Architecture and discovery | [Architecture](docs/ARCHITECTURE.md) · [Feasibility plan](docs/FEASIBILITY.md) · [M1 findings](docs/findings/ALLOY-M1-01.md) · [Decision records](docs/DECISIONS.md) |
| Roadmap and tracking | [Roadmap](docs/ROADMAP.md) · [Feature catalogue](docs/FEATURES.md) · [Current status](docs/STATUS.md) |
| Engineering standards | [Testing strategy](docs/TESTING.md) · [Pull request template](.github/pull_request_template.md) |
| Security and privacy | [Security requirements](SECURITY.md) · [Engineering privacy specification](docs/PRIVACY.md) |
| Collaboration and agents | [Contributing](CONTRIBUTING.md) · [Agent instructions](AGENTS.md) · [Claude Code entry point](CLAUDE.md) |
