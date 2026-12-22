# Design direction

Alloy should feel like a compact, keyboard-accessible browser utility. Keep common controls close to the active source, then reveal precise controls and preferences as the task grows. Match the presentation to the capabilities Alloy can verify for each source.

## References

| Reference | Principles to apply |
| --- | --- |
| [Apple macOS Control Centre](https://www.apple.com/macos/) | Compact control groups, clear hierarchy, precise sliders and toggles, and quick access to detail. |
| [IINA](https://iina.io/) | Restrained playback controls and room for advanced media actions when the user needs them. |
| [Raycast](https://www.raycast.com/) | Readable typography, keyboard-first navigation, a searchable command palette, precise spacing, and consistent iconography. |

Use Apple’s interaction patterns, IINA’s approach to media functionality, and Raycast’s visual refinement as references for an original Chrome extension that feels at home on Windows, macOS, and Linux.

## Typography, color, and density

Start with system fonts. Use clear labels, readable secondary text, and aligned numeric values for timestamps, gain, and speed. Check fallback layout and glyphs on Windows, macOS, and Linux. Use the operating system’s font stack and keep proprietary San Francisco font files out of the bundle.

Candidate stack for later design work:

```css
font-family:
  -apple-system,
  BlinkMacSystemFont,
  "Segoe UI",
  system-ui,
  sans-serif;
```

Start with near-black and charcoal surfaces, neutral foregrounds, restrained cool or metallic accents, and subtle borders. Reserve gradients and shadows for meaningful depth or grouping. Use visible contrast across hover, active, selected, focus, and disabled states. Verify accessible contrast and convey playback, capture, and errors with text or an icon in addition to color.

Design for extension-width layouts. Use compact spacing and readable hierarchy while preserving clear pointer and touch targets. Test side-panel reflow at narrow widths, browser zoom, long localized labels, and keyboard-only operation. Exact fonts, color tokens, dimensions, and component choices remain open.

## Surfaces and progressive disclosure

| Surface | Responsibilities |
| --- | --- |
| Toolbar popup | Show compact Alloy branding, what’s playing, active source tabs, playback and mute actions, master volume for managed sources, per-tab controls, Picture-in-Picture, relevant download status, and a link to the side panel. Reveal advanced audio and playback controls as needed. |
| Persistent side panel | Provide a responsive workspace for Overview, Mixer, Playback, Downloads, Subtitles and Transcripts, Library, Automation, and Settings. Keep navigation compact as features grow. Validate the final grouping with task walkthroughs. |
| Floating mini-player | Keep source identity, essential media controls, and return-to-tab accessible while multitasking. Use browser-native Picture-in-Picture where verified. |

Carry source selection across surfaces where possible. Show the scope of an adjustment near its control, such as selected source, managed sources, or site profile. Maintain consistent names, icons, keyboard patterns, capability indicators, and action outcomes.

## Interaction and feedback

- Use clear hover, active, selected, and focus states. Give icon-only actions accessible names. Keep focus stable during live updates and restore it when dialogs or menus close.
- Make sliders adjustable by keyboard and pointer. Show the current value and unit, provide discrete steps where helpful, and announce meaningful state changes.
- Keep motion restrained and functional. Honor reduced-motion preferences and preserve keyboard access throughout transitions.
- Review screen-reader labels and announcements, shortcut conflicts, target sizes, zoom, contrast, focus order, and narrow panels on supported platforms.

| State | Expected behavior |
| --- | --- |
| Loading | Keep layout stable and show what is being checked. Show confirmed results when available. |
| Empty | Explain what is absent and provide a relevant next action when available. |
| Permission and capture | Explain the scope and result of a request. Show the captured source, current state, and a stop action. |
| Unsupported or disabled | Explain the unavailable capability or its limit. Keep eligible actions available. |
| Action in progress | Show the affected source and report outcomes, including partial results. |
| Error | Preserve recoverable state. Offer retry, permission guidance, or a useful fallback where available. |

Avoid generic dashboard styling, excessive gradients or glass effects, decorative rounded cards, oversized typography, gratuitous animation, utility-free visualizations, and crowded navigation. Avoid imitation of macOS chrome, unlicensed proprietary assets, and controls that imply unavailable actions work.

## Repository branding

![Preliminary Alloy symbol](assets/branding/symbol.svg)

The [README banner](assets/branding/hero.svg) pairs a system-font wordmark with a faceted symbol and fine lines that suggest several media channels converging. Both assets are original static SVGs. Their charcoal surfaces, pale foregrounds, and cool accents keep contrast independent of the surrounding GitHub theme. The standalone symbol is for documentation. Lockup, product palette, and extension icons are later design decisions.
