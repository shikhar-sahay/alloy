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

## Problem and audience

Media controls are spread across tabs, site players, browser affordances, and single-purpose extensions. Users must find the right source, remember which controls a site offers, and repeatedly restore preferences. Alloy brings those workflows together for people who keep multiple media tabs open, students reviewing course material, people multitasking with audio or video, and users who need consistent playback or accessibility controls.

## Vision and use cases

Alloy should feel at home in Chrome. A user can find the tab producing sound, pause it or return to it, and manage multiple supported sources from one place. When a user needs more control, Alloy can offer site preferences, mixing and equalization for managed audio, video adjustments, and floating playback. Users can revisit a moment through timestamp bookmarks or accessible transcripts and manage files or text tracks they are authorized to export.

- Pause competing audio during a meeting and restore eligible settings when it ends.
- Follow a lecture with captions, search the available transcript, and jump to bookmarked timestamps.
- Keep a supported video visible while working in another tab.
- Adjust playback and audio for a site and apply those choices on a later visit.
- Save an accessible, authorized resource and follow its download status.

## Product principles

- Keep everyday controls simple. Expose precise controls when users seek them.
- Unify media state and interactions across eligible tabs, with predictable defaults and accessible keyboard behavior.
- Show which sources are detected, which are controllable, and which are known to be unsupported. Report failed actions and permission limits in context.
- Deliver functional workflows with evidence, clear module boundaries, and measured performance.
- Keep processing and preferences local by default. Give users visibility into permissions, capture, history, and data deletion.

## Capability map and surfaces

The [feature catalogue](FEATURES.md) covers the Media Centre, mixer, equalization, advanced playback, Picture-in-Picture, downloads, subtitles, transcripts, automation, library and sessions, local playback, settings, command palette, activity dashboard, browser integration, and possible browser expansion.

The popup provides frequent controls and access to the side panel. The persistent side panel is the primary workstation. A floating player keeps the current source close at hand. See [design direction](DESIGN.md) for responsibilities and interaction states.

## Scope and success

Chrome is the first release target. Additional browsers require separate evidence and scope. Product intent and provisional phases live in the [roadmap](ROADMAP.md). Individual source support depends on accessible media, permissions, browser behavior, and documented compatibility. Downloads, subtitles, and transcript exports stay within user authorization and exclude protection circumvention. Speech recognition, external AI, and backend services need separate evaluation.

Alloy succeeds when users can identify and act on eligible media quickly, complete core tasks by keyboard, tell why a control is unavailable, and recover from source changes without stale state or stranded audio. Advanced workflows should save repeated effort without obscuring basic controls. Release evidence must show that privacy settings and permissions match actual behavior, supported combinations are reproducible, and measured performance meets agreed budgets.
