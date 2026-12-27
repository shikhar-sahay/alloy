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

## Design system in the extension

Implemented in M2 under `src/ui/`. The references above were reviewed for density, hierarchy and restraint, not copied. IINA's player shows a thin position line with a bar for a thumb and keeps transport controls central. Raycast keeps one bright control against near-black. macOS Control Centre makes a level control a filled bar that is itself the handle.

![Popup with a playing video and two tabs under volume control](assets/screenshots/popup.png)

![Mixer with one tab in focus](assets/screenshots/m4-mixer.png)

![Sound of one tab, with equalizer and compression](assets/screenshots/m4-equalizer.png)

The popup shows sample data. The Mixer pictures show owned fixtures being played and measured.

**What makes it Alloy's** One element carries the identity: the volume fader. Its fill ends in a slanted, lighter edge, the same cut that divides the Alloy symbol. Everything around it stays quiet. Bass, treble and balance are the same kind of control and carry the same edge, filled from the middle. Do not repeat the cut elsewhere, except to mark the [present segment](#subtitles-and-transcript) of a transcript.

### Tokens

`src/ui/styles/tokens.css` is the only file with literal colors, in a dark and a light set. Components use names such as `--surface`, `--text-2` and `--accent`.

| Group | Dark values | Notes |
| --- | --- | --- |
| Surfaces | `#141518`, `#1b1c20`, `#26282d` | Background, panel, raised control. The panel is slightly darker than the suggested `#202126`, so that raised controls stand out without shadows |
| Text | `#eceef2`, `#a9adb7`, `#9298a4` | The two quieter tones were lightened from the suggestion to pass 4.5:1 on raised surfaces |
| Accent | `#a6b2c8` | As suggested. Used for the one main action, the current view and progress |
| Fader | `#56627a`, `#d8e0ec` | Body and cut edge |
| States | `#86c0a2`, `#dcb873`, `#ee9a94` | On, attention, error. Always with text or an icon |
| Type | 11.5, 13 and 14.5 px | System fonts, weights 400, 500 and 600, tabular figures for every changing number |
| Space and shape | 4, 8, 12, 16, 24 px. Radius 5 for controls, 8 for panels | Controls are 28 px high |
| Motion | 110 ms, on hover and switches only | 0 with reduced motion |
| Focus | 2 px `#c9d6f0` outline | On every control, including around the whole fader |

### Components

| File | Components | Conventions |
| --- | --- | --- |
| `components/controls.tsx` | Button, IconButton, Fader, LevelFader, Segmented, Switch | Native elements underneath. An icon button always has a name and a tooltip. An unavailable one stays focusable and says why. |
| `components/source.tsx` | PlayerCard, SourceRow, VolumeRow, PlayerList | Controls follow the capability model. Nothing decides support on its own. |
| `components/feedback.tsx` | Notice, Empty, Loading, ErrorBanner, Broken, SiteAccessNotice | Say what happened, then what to do. Wording for every error is in `copy.ts`. |
| `components/strip.tsx` | ChannelStrip, Disclosure | A managed tab. Level and meter always, everything else behind one line that already says what is set. |
| `components/tone.tsx` | ToneEditor | The same for a tab and for the mix. The curve is computed from the filters in use. |
| `components/meter.tsx` | Meter | Left over right, −60 to 0 dBFS. Rises at once, falls smoothly, empties when readings stop. |
| `components/group.tsx` | GroupBar | Every button says how many players or tabs it reaches. The result names what did not follow. |
| `components/level.tsx` | SoundCard, PresetPicker, BoostNote | The level, three presets and Reset. The first change starts volume control. Above 100% a line says how much is being added now. |
| `components/download.tsx` | MediaRow, TextRow, DownloadRow | Chrome's numbers only. A bar without a known size moves and shows no amount. What is not known is said to be not known. |
| `components/transcript.tsx` | Transcript | One Tab stop, arrows inside. The list scrolls alone and never moves the panel. |
| `components/setting.tsx` | Setting | Shared by Settings and Downloads. |
| `components/brand.tsx` | AlloySymbol, Brand | |

One main button style per row. No dialogs yet: resetting asks for a second press on the same button.

### Layout

- **Popup** Up to 380 px wide and 600 px high, with scrolling content. The active tab is preferred when it has a player. Below the player comes its sound: the level, presets and Reset. Other sources offer playback, mute and selection, and choosing one brings its player and its sound to the front. Tabs already under volume control keep their level in reach.
- **Side panel** Overview is for playback and source selection, Mixer separates managed audio from available sources, Downloads offers files, follows them and holds the settings that belong to them, Subtitles is for reading and captions, and Settings owns the other preferences. Saving always goes through Downloads, where the file is described first.
- **Two sliders, two shapes** Position has a round thumb and 28 px hit area with a held preview. Volume keeps the faceted fill in a compact bar. A tab's level has 100% in the middle, marked and easy to hit, and turns from the accent to a second color above it, `--boost`.
- **Speed** A keyboard-operable disclosure shows the confirmed rate while closed. Open it for presets, precise input, reset and capability feedback.
- **Navigation** Ship only implemented destinations. Group future Playback, Downloads, Subtitles and Transcripts, Library, Automation, and audio profiles by task when the current text navigation reaches capacity.
- **Mixer** Master first, then focus while there is one, then a strip for each managed tab in the order they were added, then the tabs that could join. A strip opens downward. Profiles files and remembered sites are at the end, closed.
- **Focus** A bordered panel names the tab in front, who is turned down, who is muted for another reason and who is out of reach, with the way to end it.

### Interaction states

Activity uses one word per source, from reported state, with muted and volume control added in words. Meters and bars show measured sound or stay empty.

Loading, empty, permission needed, activation needed, starting, active, muted, interrupted, left the site, failed, live, still loading, and not responding are all designed. `tests/browser/surfaces.spec.ts` renders most of them and saves screenshots to `test-results/screens`.

### Playback tools

Speed, Timeline and Picture are one line each below the player, and say what is set while they are closed. The popup has the same three. Bookmarks live in the side panel, where their list has room, and the button that saves one is on every player. No new top-level view was added.

The floating controls keep to identity, position, transport, speed, Picture-in-Picture and volume.

### Speed on a video

A small dark number at the top left of the picture, dim until someone comes near. It opens downward into two rows of buttons and a field. It uses white on near-black in both themes, because it stands on a film and not on a page of Alloy's. Those colors are in `content/speed.ts`. It never covers small previews, and leaves room for a player's own bar when it is moved to the bottom.

### Downloads

Three pages, because they answer three questions: what is there, what is on its way, what have I got. Detected groups by kind, closed or open, with a count. A row holds a still, a title, one line of facts and one button. Versions show only if there are several. Everything else is behind Details. A resource that cannot be saved keeps its row and says why in place of the button.

### Subtitles and transcript

One view, in the order of the work: the player, its tracks, the transcript, then what can be done with it. Show on the video, Timing, Look and Save are the same quiet lines as the playback tools and say what is set while they are closed. Nothing appears before there is text to use it on.

- **The transcript is text first.** Time in a narrow column, words beside it, no cards. The present segment carries the cut edge of a fader, standing. That is the one exception to the rule above, because it means the same: this is where you are.
- **Search** marks in the warning color, the present match solid and the others faint, and always gives a number in words.
- **Look** shows a sample of the setting before it reaches a video. The sample's colors are tokens. Those of captions on a page are in `content/overlay.ts`, because pages have no tokens.
- **A track that cannot be used** stays in the list with its reason and has no button.
- **The queue** stands apart from what was saved. Only the file being read has a bar. The others say their place in words.

**Navigation** The side panel has Overview, Mixer, Downloads and Subtitles. Settings moved to an icon in the header, as in the popup, so that four names fit at 290 px.

### Accessibility

axe finds no violations against WCAG 2.2 A and AA in the tested popup, side-panel and floating states, in both themes. Keyboard order, visible focus, names and reduced motion are tested. A screen reader has not been tried by a person.

### Known design limits

- The Windows suite covers responsive rendering in a system-font environment. Native macOS typography still needs a review.
- Several players in one tab are numbered, because pages rarely name them.
- Missing and ineligible artwork shows a type icon. The fallback remains visible while an eligible image loads.

## Repository branding

![Preliminary Alloy symbol](assets/branding/symbol.svg)

The [README banner](assets/branding/hero.svg) pairs a system-font wordmark with a faceted symbol and fine lines that suggest several media channels converging. Both assets are original static SVGs. Their charcoal surfaces, pale foregrounds, and cool accents keep contrast independent of the surrounding GitHub theme. The standalone symbol is for documentation.

M2 added [the extension icon](assets/branding/icon.svg) and [a version for small sizes](assets/branding/icon-small.svg). They keep the two-facet shape of the symbol. The tile has rounder corners, the outline is softer, and at 16 and 32 px the third facet is dropped and the contrast raised. Run `npm run icons` after editing them. The final lockup is still open.
