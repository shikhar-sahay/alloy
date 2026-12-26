# ALLOY-M5 — Advanced playback and floating players

2026-12-26 · version 0.5.0 · **complete within verified scope, owner acceptance pending**

Everything below was observed on fixtures made for this repository, in real Chrome. No real site was tried. [Limits](#limits)

## Baseline

| | |
| --- | --- |
| Start | `d11ce7b`, clean and in step with `origin/main` |
| Environment | Linux 6.18, two cores, no graphics processor. Node 22.24, npm 10.9.9, Chrome for Testing 159.0.8154.112, a virtual screen and speaker |
| Before any change | `npm run check` passed with 275 unit and integration tests, and all 113 browser tests passed |
| Catalogue | 70 of 171 features with production code: 64 Tested, six Implemented |

## Scope

The catalogue assigns 25 features to M5. Seven already had code.

| State before | Features | State now |
| --- | --- | --- |
| Tested | VID-001, 004, 005, PIP-001, 004 | Tested |
| Implemented | PIP-002, 010 | Tested |
| Planned | VID-002, 003, 006 to 016, PIP-003, 006, LIB-001, 007 | Tested |
| Planned | INT-005 | Implemented. Hardware media keys are missing |

Now 88 features have code: 83 Tested, five Implemented (MED-011, AUD-007, DLD-003, INT-005, INT-009). 83 are Planned. PIP-005, 007 and 008 are follow-ups in the catalogue and stay so.

## Findings

### Repeats

| Speed | 0.5× | 1× | 2× | 4× | 8× | 16× |
| --- | --- | --- | --- | --- | --- | --- |
| Furthest position seen, end mark at 2.000 s | 2.002 | 2.004 | 1.989 | 1.969 | 2.008 | 2.035 |

Read at every screen refresh in one run. The test allows 0.12 s of real time.

- Chrome reports a player's new time before the end of a seek. A repeat that listened only for the end pulled people back when they left the range on purpose. The test that shows this failed first.
- Each turn first woke the worker, fifteen times in ten seconds for a part of 0.6 s. Chrome says “playing” only after the seek ended, which had slipped through. Now it is once.
- Near the end of the media a player would stop by itself, so the turn comes 0.08 s earlier there.

### Frames

After every seek Chrome tells which frame it shows, with that frame's own time. All twenty steps in each of three files landed on the neighbouring frame, read from the number drawn into it. One file has uneven gaps.

If Chrome does not answer within 0.6 s, as it may in a hidden tab, the step is a guess and Alloy says “About one frame”. The guess itself has no browser test, because Playwright shows every page as visible.

### Picture

The site's computed style comes first and Alloy's changes follow it. After a reset the page's markup and a screenshot of the player were identical to those from before. A turned picture is made smaller to fit, and fits again when the player changes size.

Rules, in order: the site's inline values are put back exactly. If the site writes `filter` or `transform` while Alloy holds them, the site wins. Values go back when the media changes, the element leaves, access is withdrawn, or the extension is updated or removed. The last can take five seconds.

### Bookmarks

| | |
| --- | --- |
| Identity | Page address without personal parts, sound or video, and length within one second |
| Refused | No player fits, more than one fits, the page changed, no access, Incognito, live |
| Collision | Two videos of equal length on one address. Likely on sites that keep the page in the fragment |
| False refusal | The site dropped or changed the video, shows an advertisement first for longer than 20 s, or loads the player only on a click |

### Floating players

| Way | Result in Chrome 159 |
| --- | --- |
| Native Picture-in-Picture | Opens from the shortcut, the popup, the docked side panel and the floating controls |
| Document Picture-in-Picture from an extension window | Opens |
| Document Picture-in-Picture from the popup or the docked side panel | No window appeared and the page stopped answering for as long as it was watched, about ten seconds |
| Extension window | Opens from anywhere, but Chrome offers extensions no way to keep it on top |

So Chrome floats the video, and a small window of Alloy's own holds the controls. [ADR-032](../DECISIONS.md#adr-032--chrome-floats-the-video-and-a-window-of-alloys-own-holds-the-controls) compares the options, and [Architecture](../ARCHITECTURE.md#floating-players) lists what happens at each event. Chrome's own buttons on the floating video were pressed with a real pointer: the site's handlers ran, and Alloy showed the result.

### Sound

With volume control on at 50%, the recorded level stayed 6 dB below the original through a repeat, a changed picture, Picture-in-Picture and open floating controls. Mute stayed silent when the video stopped floating. Nothing started capture by itself, and stopping gave the first level back. The audio engine was not changed.

## Performance

Share of one core over ten seconds, 160 by 90 video, in one run:

| Playing | Web page | State changes in the worker |
| --- | --- | --- |
| Whole video of six seconds, repeated by Chrome | 4.1% | 1 |
| A part of 0.6 s, repeated by Alloy | 5.6% | 1 |
| With a changed picture as well | 6.4% | 2 |
| With floating controls as well | 5.8% | 2 |

Volume control costs what it did in M4-02: 2.7% of a core for one tab, 4.8% for four, 5.3% with the Mixer open (then 2.8%, 5.5% and 6.7%). Runs differ by about a point. A larger video, and a computer with a graphics processor, will give other numbers. While Alloy holds a repeat or a picture, the page checks every five seconds whether the extension is still there. Otherwise nothing new runs.

## Security and privacy

- No new permission, and no script in the page's own world. The track script and its opt-in are as before.
- Every new request has an exact shape, a sender check and a target that Chrome and the page agent confirm again. A view cannot send a time or an address for a bookmark, only name the player.
- `release` is the only message the page agent listens to. Web pages cannot send it, and all it does is undo.
- Full review in [Privacy](../PRIVACY.md#review-of-the-m5-build).

## Verification

| Check | Result |
| --- | --- |
| `npm run check` | Passed, 301 unit and integration tests, 26 of them new |
| `npm run test:browser` | Passed, all 146 tests in 16.5 minutes, on the code of this version |
| New browser tests | 33 in `playback`, `library`, `floating` and `together`, `surfaces`, `lifecycle` and `cost` |
| Hosted Chromium 153 | Passed on the feature commits `bd24358` and `33b1dfb`. Later runs are in the repository's Actions |

axe found nothing in the new states, in both themes, at 290, 400 and 600 px and in the popup. The screenshots were looked at. That led to aligned sliders, a wider speed field in the small window, and room for bookmark titles in a narrow panel.

![Side panel with speed, timeline and picture controls open](../assets/screenshots/m5-playback.png)

![Floating controls for a playing video](../assets/screenshots/m5-floating.png)

## Limits

- **Real sites** The build environment cannot reach any. YouTube, short-video feeds, custom players and sites with advertisements are untried.
- **Chrome 116** was not available. The code uses nothing newer by its documentation: `getContexts` arrived in 116, frame callbacks in 83, container queries in 105. That is reading, not running.
- **Windows and macOS** have not run any of this. Floating windows depend on the desktop.
- **Hardware media keys** did not reach Chrome on the virtual keyboard.
- **Incognito** is refused by the worker against a stand-in for Chrome, not in a real Incognito window.
- **Listening** Nobody has listened to repeats or to speeds with pitch correction.
- Protected video, live streams and streamed video were not tried with frame steps or picture controls.
- Marks of a repeat are lost when the page reloads.
- A site that rewrites its player's style often will end Alloy's picture often.
- The largest fixture frame is 160 by 90. How fast frame steps are in high-resolution video is unknown.
- ffmpeg in the build environment made `frames24.mp4` with faster settings than were asked for. The test reads the frames themselves, so this has no effect on what it proves.

## Owner acceptance

Build and load as in [M4-02](ALLOY-M4-02.md#owner-acceptance), then reload the media tabs. **M** marks what only a person can judge. Try it on sites you use.

| Try | Expect |
| --- | --- |
| **M** Timeline: Set start, Set end while a video plays | The part repeats smoothly. Seeking past the end leaves it |
| Pause, then Next frame and Previous frame | One frame at a time, and “Exactly one frame” |
| **M** Speed 1.5× with Keep pitch on and off | Natural voices, then higher ones |
| Remember a speed, open another video on that site | It starts at that speed |
| **M** Picture: change everything, then Reset picture | The site's own picture is back, controls work |
| **M** Change the size of the player, theatre mode, full screen | The picture stays, or the original returns. Never something in between |
| Bookmark, close the tab, open the bookmark | The page opens and the video goes to that time |
| Open a bookmark of a removed video | It says that no player matches |
| Picture-in-Picture from popup, side panel and floating controls | One floating video. The latest wins |
| Floating controls, then close the media tab | The window says so |
| **M** Media keys on the keyboard | They work as before, and Alloy follows |
| Press K, J, L, comma and full stop in the side panel | Play, skip, step |
| Bookmark in an Incognito window, if Alloy is allowed there | The button is off and says why |
| **M** Go through it with a screen reader | Every control has a name, and results are announced |

## Audit handoff

For M5-02, in this order:

1. **Real sites**, above all repeated restyling, advertisements before a bookmark's video, and sites that keep several videos on one address.
2. `content/repeat.ts`: what is suppressed in the 0.3 s after a turn, and players that refuse seeks.
3. `content/picture.ts`: ownership when site and Alloy write in the same moment.
4. `core/playback.ts`: which address parameters are dropped. Look for secrets that get through, and for pages that become indistinguishable.
5. `background/playback.ts`: the 20 s wait for a bookmark's player, with a worker that stops in the middle. The list calls it failed after 30 s.
6. Chrome 116, Windows and macOS.
7. Hidden tabs without Playwright: frame steps, and the timing of repeats when the tab is silent and Chrome slows its timers.
