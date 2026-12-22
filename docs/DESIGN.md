# Design direction

Alloy uses a dark-first, understated visual identity. “Media, unified.” describes the workspace. Professional desktop software, Apple interfaces, and Linear are quality references for hierarchy, density, and feedback. Typography, color tokens, dimensions, and the component library remain open.

## Interaction hierarchy

Show the active source, its state, and relevant controls first. Reveal detailed controls, site preferences, and diagnostics when the user needs them. Carry selected media identity between surfaces where possible. Keep action names, capability displays, keyboard patterns, and status feedback consistent throughout the extension.

| Surface | Responsibilities |
| --- | --- |
| Toolbar popup | Show currently playing media, active tabs, master controls for managed sources, mute/playback actions, Picture-in-Picture, relevant download status, and entry to the side panel. |
| Persistent side panel | Support sustained work across Overview, Mixer, Playback, Downloads, Subtitles and Transcripts, Media Library, Automation, and Settings. Validate and revise navigation during design. |
| Floating mini-player | Keep source identity, basic controls, and return-to-tab accessible while multitasking. Prefer browser-native Picture-in-Picture where available. |

Group navigation by tasks. Keep focus stable during live updates and restore focus when dialogs, menus, or floating controls close. Show the scope of changes at the action, such as current source, managed sources, or site preference.

## Visual system and accessibility

- Choose legible, compact typography with distinct labels and muted secondary text that remains readable. Align numeric values and timestamps for scanning.
- Use neutral dark surfaces, a restrained accent, subtle borders, consistent spacing, and clear focus indicators. Pair color with text or icon cues for playback, errors, and capture state.
- Use one consistent icon style. Give icon-only controls accessible names and visible descriptions when needed.
- Use motion sparingly for meaningful feedback, respect reduced motion, and preserve usable keyboard interaction while state changes.
- Check contrast, zoom and resizing, screen-reader names and state changes, focus order, target sizes, and shortcut conflicts.

## Feedback states

| State | Expected behavior |
| --- | --- |
| Loading | Keep layout stable, show what is being checked, and avoid claiming an action has succeeded before confirmation. |
| Empty | Say what is absent and show a relevant next action if one exists. |
| Detected or unsupported | Explain the missing capability, permission, or browser limitation. Keep supported actions available. |
| Action in progress | Show affected source and outcome. Make capture start, stop, and partial multi-source outcomes visible. |
| Error | Keep the user oriented, preserve safe state, and provide retry, permission guidance, or a useful fallback where available. |

Avoid decorative cards, generic dashboard styling, excessive gradients or glass effects, oversized headings, gratuitous motion, crowded navigation, and controls that imply unavailable functionality.
