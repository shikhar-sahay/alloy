# Product specification

| Identity | Direction |
| --- | --- |
| Product | Alloy |
| Tagline | Media, unified. |
| Secondary tagline | One extension. Complete media control. |
| Category | All-in-one browser media toolkit |
| Initial platform | Google Chrome, Manifest V3 |
| Proposed store title | Alloy — All-in-One Media Controller |
| Repository | `alloy` |
| Development | Two developers collaborating through Codex and Claude Code |

## Product vision

Alloy is the central place to manage media in Chrome. A single source view connects quick playback actions, per-tab audio adjustments, longer workflows with subtitles and downloads, and preferences that can follow a user back to a site. Controls share source identity, state, and capability information across surfaces.

## Problem and audience

Browser media controls are scattered across individual tabs, site players, and extensions with separate interfaces. When audio overlaps or a user returns to a lecture, the first task is often finding the right tab and reconstructing its settings. Alloy is for people who keep several sources open, students reviewing course material, people multitasking during meetings, and users who benefit from consistent keyboard, playback, or accessibility controls.

## Intended workflows

- Pause competing audio during a meeting and restore eligible settings when it ends.
- Change a lecture’s speed, repeat a passage, search its accessible transcript, and revisit a bookmarked timestamp.
- Keep a supported video visible while working in another tab.
- Adjust playback and audio for a site, or switch several eligible settings with a media scene.
- Save an authorized resource and follow its download status, or open user-selected local media with captions.

## Product principles

- Keep everyday controls simple. Use progressive disclosure for precise controls and advanced workflows.
- Unify media state and interactions across eligible tabs, with predictable defaults and accessible keyboard behavior.
- Show which sources are detected, which are controllable, and which are known to be unsupported. Report failed actions and permission limits in context.
- Favor durable, useful workflows. Require evidence, clear module boundaries, and measured performance.
- Keep processing and preferences local by default. Give users visibility into permissions, capture, history, and data deletion.

## Capability map and surfaces

The [feature catalogue](FEATURES.md) covers the Media Centre, mixer, equalization, advanced playback, Picture-in-Picture, downloads, subtitles, transcripts, automation, library and sessions, local playback, settings, command palette, activity dashboard, browser integration, and possible browser expansion.

The popup provides frequent controls and access to the side panel. The persistent side panel is the primary workstation. A floating player keeps the current source close at hand. See [design direction](DESIGN.md) for responsibilities and interaction states.

## Scope and success

Chrome is the first release target. Additional browsers require separate evidence and scope. Product intent and provisional phases live in the [roadmap](ROADMAP.md). Individual source support depends on accessible media, permissions, browser behavior, and documented compatibility. Downloads, subtitles, and transcript exports stay within user authorization and exclude protection circumvention. Speech recognition, external AI, and backend services need separate evaluation.

Alloy succeeds when users can identify and act on eligible media quickly, complete core tasks by keyboard, tell why a control is unavailable, and recover from source changes without stale state or stranded audio. Advanced workflows should save repeated effort without obscuring basic controls. Release evidence must show that privacy settings and permissions match actual behavior, supported combinations are reproducible, and measured performance meets agreed budgets.
