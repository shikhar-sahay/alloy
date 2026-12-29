# Testing strategy

## Commands

| Command | Covers | Does not show |
| --- | --- | --- |
| `npm run check` | Types, lint, format, documentation links, feature IDs, unit and integration tests, build | Any real browser behavior |
| `npm run test:unit` | The production signal processing on known signals, sample by sample, profiles and their files, file eligibility, names and history rules, group scope, message contracts and sender checks, settings and migration, capabilities, source ordering | |
| `npm run test:integration` | The real worker code against a stand-in for Chrome: sessions, cleanup, races, restart, permissions, persistence | That Chrome behaves like the stand-in |
| `npm run test:browser` | Production extension pages and local fixtures. On Linux it also runs the native desktop and recorded-output cases | Physical speakers, the site-access prompt, real-site compatibility |

The M1 experiment keeps its own suite: see its [README](../experiments/mv3-media-spike/README.md).

### Browser tests

The full suite needs Linux with a virtual screen and speaker. Tests use temporary profiles.

```sh
sudo apt-get install pulseaudio pulseaudio-utils xvfb openbox xdotool
npx playwright install chromium
npm run build && npm run test:browser
npx playwright test capture     # one file
```

On Windows and macOS, run `npx playwright install chromium`, `npm run check`, then `npm run test:browser` for the portable suite. The portable suite loads the real worker, injected page agent and extension pages headlessly. It opens the popup and side-panel HTML as extension tabs. Native toolbar, docking, shortcuts and captured output use the Linux job.

| File | What it proves |
| --- | --- |
| `capture.spec.ts` | Activation, level accuracy, mute, three independent tabs, master, site changes, restart, loss of the audio page. Levels are measured, within 0.8 dB. |
| `media.spec.ts` | Permissions held, privacy without access, discovery, playback, Picture-in-Picture, popup and docked side panel |
| `dsp.spec.ts` | The production audio graph with Chrome's real filters and worklet, rendered offline: response against the drawn curve, the ceiling under boosts, sums and switching, clicks |
| `sound.spec.ts` | Every sound feature through the real Mixer, on recorded output: equalizer, bass and treble, presets, the mix, compression, loudness, balance, mono, focus with overlapping mutes, limiting, meters, profiles, files, remembered sites |
| `reliability.spec.ts` | Real exceptions on the audio thread, in a tab's processor and in the shared output, at four moments: recorded sound, streams, badges, focus, and a new start. A mute at seven moments of a start. Focus at 0% |
| `cost.spec.ts` | Records processor time and memory by number of tabs and by feature. Its limits only catch a serious regression |
| `groups.spec.ts` | Pause, resume and mute across tabs and windows, on real players and recorded sound. Partial failure, stale targets, chosen tabs, activity words |
| `tracks.spec.ts` | The page's own world stays untouched until the setting is on. Queue, navigation, ignored commands, a hostile page |
| `downloads.spec.ts` | Files saved by Chrome compared with the fixtures by SHA-256. The queue: order, failure, cancel, a page that moved on, a stopped worker. Names, progress, cancel, rejected redirects, wrong types, refusals, broken connections, explanations, history |
| `lifecycle.spec.ts` | Chrome's own permission prompt dismissed, denied, allowed and revoked. The Save As dialog. An extension update, also with sound changes, focus and mutes active. A browser restart |
| `surfaces.spec.ts` | Every state at several sizes, overflow, accessibility audit, keyboard, settings, agreement between views |
| `timing.spec.ts` | Records the start gap, the added delay, and when each step of a cold and a warm start happens. Its limits only catch a serious regression. |
| `playback.spec.ts` | Repeats at six speeds, watched at every screen refresh. Frame steps, read from the number drawn into each frame. The picture, compared with the page and a screenshot before and after. Real withdrawal of site access, a reload, speed, and the keyboard |
| `library.spec.ts` | Bookmarks saved, found, opened, refused and deleted. Speeds and pictures remembered for one site only, and forgotten apart. Without site access |
| `floating.spec.ts` | Picture-in-Picture from the docked side panel. The floating controls through end, replacement, navigation, closing and a worker restart. What cannot float, and why |
| `subtitles.spec.ts` | Tracks found, named, read and put back. Broken, missing, foreign and in-band ones. Search, seeking and keys. Replaced media. Saved files read from disk, and WebVTT read back by Chrome's parser. The user's own files. Shift, look, full screen and hiding the site's captions. Every width, both themes, 200% zoom |
| `together.spec.ts` | Chrome's own buttons on the floating video, pressed on the desktop. Full screen. Captured sound during repeats, a changed picture, floating and speed changes |
| `portable.spec.ts` | Group and track controls, owned file verification, held-input seek reconciliation at a 0.35-second tolerance, play/pause/resume and feed replacement, speed and reset, artwork with opt-out, responsive layouts, axe accessibility, and synthetic graph peaks |

Two things are arranged for the tests and differ from normal use. Shortcuts are assigned through Chrome's settings page, because Chrome does not assign them to extensions loaded from the command line. Tests that need site or download access load a copy of the build that already has it. Only `lifecycle.spec.ts` answers Chrome's real prompt, with key presses through the X server.

Playwright takes over downloads by default, names included. The fixture hands them back to Chrome, so names and folders are the ones a person would get. The addresses `/moved`, `/liar`, `/gone`, `/refused`, `/cut`, `/slow` and `/endless` on the fixture server play normally and misbehave only when saved.

The portable suite uses temporary profiles and verifies saved-file hashes and Windows filenames. A synthetic Strict cookie lets the owned fixture play before Save, and the isolated save request is refused without that cookie. To test a specific Chrome build against these fixtures, run `npm run test:browser -- tests/browser/portable.spec.ts` with `ALLOY_FIXTURE_CHROME` set to its executable. The supplied browser is run with external DNS disabled.

`tests/fixtures/frames.html` shows videos whose frames carry their own number as eight black or white bars. `shown()` on that page reads it back. The three files were made with ffmpeg from nothing but bars and a tone: 24 and 29.97 frames a second, and one with frames taken out.

The slow-file fixtures now exercise progress and cancellation during the isolated read, before a Chrome download ID exists. The integration test still covers a browser-owned item becoming paused during the later disk-save phase.

`surfaces.spec.ts` puts sample data into the page to reach rare states. It checks appearance, not function. Its screenshots are for a person to look at. There are no pixel baselines, because fonts differ between machines.

### Continuous integration

`.github/workflows/ci.yml` runs on every push to `main` and every pull request, with read-only permissions and actions pinned to commits. One job runs the checks and uploads the built extension. The other runs all browser tests with recorded audio and uploads screenshots and reports. The M1 browser suite is not in CI. It takes about 17 minutes and is run by hand. The product suite takes about 23 minutes on two cores, so its job may take 45.

### Checks that need a person

- Sound quality, clicks and lip-sync on real speakers, headphones and Bluetooth, with each sound feature on and off. Use an ordinary, comfortable listening level. Limits are proven with numbers, never by turning up the volume.
- Even out loudness and Compress on speech, music and film the tester knows.
- Switching or unplugging the output device, and sleep and wake, during volume control.
- Chrome's site access prompt: allow, deny, dismiss, and revoke from Chrome's own menu.
- Native permission and Save As prompts on Windows and macOS, saving on macOS, and positive previous and next on a real site.
- Appearance on Windows and macOS, and use with a screen reader.
- A few real sites the tester is allowed to use.
- Hardware media keys, and Chrome's media hub in the toolbar.
- Voice Boost, Bass Boost and levels above 100% on real speakers and headphones, starting at an ordinary listening level.
- The speed keys on sites the tester uses, and whether they take a key that is missed.
- The acceptance tables of [M6.5](findings/ALLOY-M6.5.md#owner-acceptance), [M6](findings/ALLOY-M6.md#owner-acceptance), [M5](findings/ALLOY-M5.md#owner-acceptance) and [M4-02](findings/ALLOY-M4-02.md#owner-acceptance).

Lessons for later harnesses:

- Measure what the output device receives. A `processing` state does not prove that anything is audible.
- Never attach a debugger to the service worker during idle tests. Playwright does so automatically, so the product suite stops the worker itself. Natural sleep was confirmed separately: 29 s, with a tab captured and the panel open.
- Expected levels come from the formulas the product draws its curves from, and `dsp.spec.ts` checks those formulas against Chrome's filters. Fixture tones are at −20 dBFS and go to a virtual speaker.
- Some machines need `LC_ALL=C.UTF-8` for the file name tests.
- A looping fixture wakes the worker each time it starts over. Use a tone longer than the observation.
- Do not start Chrome with autoplay or capture bypass flags. Send real input for anything that needs activation.
- Test restoration with several sessions. With one, closing the audio document hides a missing track stop.
- Break the behavior on purpose once and confirm the check fails. To check a corrected defect, also run its test on the commit before.
- A stand-in for Chrome repeats its author's beliefs. The simulated update kept mutes that the real one lifts.

- Playwright presents every page as visible and focused. What Chrome does in a truly hidden tab cannot be seen through it.
- A seek to the position a player already has does nothing in Chrome, and announces no frame.
- Chrome reports the new time of a player before it reports the end of the seek.

## Validation throughout development

| When | What to run |
| --- | --- |
| Before editing | Select the applicable checks from the assigned milestone and record the baseline, including any existing failures. For docs, check scope, links and references, and Git whitespace. |
| Before each checkpoint commit | Run targeted checks for the changed workflow and its contracts. Use applicable type checking, linting, unit, integration, browser, build, manual acceptance, regression, and documentation checks. Investigate failures before committing. |
| Before milestone completion | Run the full applicable set, including relevant regressions and acceptance scenarios. For documentation milestones, verify inventory, links, references, assets, agreement with project state, and the final diff. |

For regressions, record the reproduction and expected behavior, then add the smallest durable check at the layer that could catch the defect. Re-run affected flows after integration or conflict resolution.

## Test layers

| Layer | Intended coverage |
| --- | --- |
| Unit | Capability decisions, message validation, profile migration, subtitle parsing, audio parameter limits, and automation transitions. Vitest is a candidate. |
| Integration | Message contracts, storage, partial command failures, lifecycle events, serialized capture start/stop, and reconciliation. Use deterministic browser API substitutes for boundary tests and actual Chrome for behavior claims. |
| Browser | Explore Playwright or a suitable alternative. Use clean extension profiles and local HTML5 media fixtures with known durations, tones, levels, seekable and live-like inputs, text tracks, multiple players, and multiple frame origins. Exercise normal popup, side-panel, shortcut, and content-script entry points. |
| Manual acceptance | Confirm actual user activation, browser permission prompts, native tab mute, audio routing, native and floating windows, keyboard and screen-reader experience, and restoration using normal Chrome UI. |
| Compatibility | Use local fixtures for deterministic regression coverage. Evaluate representative real sites only for authorized actions. Record browser/site conditions, supported actions, expectations, exclusions, and the date of observation. |

## Required scenarios

- Permission grants, denied or dismissed requests, revocations, restricted pages, and the resulting UI.
- Multiple tabs, frames, media elements, and captures. Test tab closure, source replacement, navigation, and partial group-command success.
- Service-worker idle termination and wake, popup dismissal, offscreen document startup and shutdown, capture interruption, recovery, and ordinary audio restoration. Avoid an attached worker debugger during idle observations.
- Invalid state, unavailable APIs, input errors, stale targets, and retries. Confirm rejected or duplicate commands cannot leave incorrect controls or persistent resources.
- Defensive checks for malformed messages, mismatched sender/target, untrusted metadata and parser inputs, unsafe URL schemes, permission scope, credential leakage, packaged code, and deletion.
- Keyboard order, focus recovery, shortcut conflicts, screen-reader labels and state announcements, contrast, zoom, and reduced motion.
- Measure CPU, memory, audio latency, discontinuities, and clipping under single/multiple source load and after teardown. Record hardware, baseline, measurement method, and the agreed budget before making performance claims.
- Add targeted regression coverage for reproducible defects and previously demonstrated critical flows.

## Completion evidence

For a feature, cite the feature ID, commit, exact commands or manual steps, Chrome version, OS, permissions, inputs, expected and observed results, and limitations. Demonstrate the user-facing acceptance criteria through normal entry points, plus relevant errors and lifecycle transitions. Record compatibility only within the configurations observed. Document failures and skips. A passing unit test, documentation claim, or API reference alone cannot establish a browser behavior.

For a milestone, link the deliverables and check each acceptance and exit criterion in the [roadmap](ROADMAP.md). Identify blocked claims, deferred scope and related decision records. Use sanitized logs or measurements where helpful and update [status](STATUS.md) after validation.

## M6.5 level, files and speed

- `level.spec.ts` records what the slider and the presets do to quiet and loud tones. Quiet means that the page's own player is turned down first.
- `formats.spec.ts` compares saved files by hash. `/big/300/clip.mp4` on the fixture server is a playable film with 300 MB behind it, made while it is sent. `?rate=1` slows it to a megabyte a second.
- The two-origin fixtures verify a hash-matched anonymous CORS save, a container header split across disk writes, refusal when CORS access is missing, and zero hits at a redirect destination. The Windows suite also checks 70 and 300 MiB transfers by hash and waits for staging and offscreen cleanup.
- `speed.spec.ts` reaches the control through the debugger and presses it with the real mouse, because its tree is closed.
- `tone.*` and `clip.mov` were made with ffmpeg from a sine and from `clip.mp4`.

```sh
ALLOY_BIG_MB=1000 npm run test:browser -- tests/browser/formats.spec.ts --grep "old limit" --reporter=json
```

## M6 text and queue

`tests/fixtures/captions.html` builds tracks from `?tracks=en,hi,de`. A dash in front of a name leaves out language and label. `broken`, `wrong`, `empty` and `missing` are files that go wrong in one way each. `inband.mp4` and `inband.webm` carry a text track inside, made with ffmpeg.

Alloy's captions are in a closed shadow root. The tests read them through the debugger, which can enter one.

The caption supersession case holds the browser's WebVTT request while a Hide command completes, then verifies that completing the old load cannot recreate the layer.

```sh
npm run test:browser -- tests/browser/subtitles.spec.ts
npm run test:browser -- tests/browser/cost.spec.ts --grep transcripts --reporter=json
```

The second one writes its numbers as `cost` annotations. Times are taken on the page's own clock: Playwright looks up names among all buttons, and with 20,000 segments that takes longer than the work being measured.

## M5.5 desktop suites

Build once with `npm ci` and `npm run build`. Set `ALLOY_BROWSER_SUITE` before `npm run test:browser`. In PowerShell use `$env:ALLOY_BROWSER_SUITE='windows'`. In a POSIX shell use `ALLOY_BROWSER_SUITE=linux npm run test:browser`.

| Suite | What runs |
| --- | --- |
| `portable` | Headless local media, download, group, settings-adjacent and accessibility tests. Default outside Linux. |
| `windows` | Portable plus headed playback, library, floating, subtitles, speed, downloads, formats and UI tests. Linux-native input and recorded-audio cases are excluded by explicit tags. The headed browser is muted and uses a temporary profile. |
| `minimum` | Focused WebM compatibility and real Incognito tests. Set `ALLOY_FIXTURE_CHROME` to an existing Chrome 116 executable before running. |
| `linux` | Full Linux coverage using Xvfb, Openbox, xdotool and PulseAudio's null sink. Default on Linux and used by hosted CI. |
| `real` | Optional MDN direct WebM playback, fullscreen speed controls and hash-verified CC0 download in isolated profiles. Run independently of deterministic CI. |

The preceding audit ran four portable cases on Windows. M5.5 passed all 47 configured Windows cases in the full run. The Chrome 116 check passed the three `minimum` cases and the two targeted cases in the `portable` suite selected with `-- --grep "replaced player targets|preset, custom"`.

Use `-- --list` after `npm run test:browser` to enumerate cases and `-- --grep 'real Incognito'` to select the actual Incognito test. Minimum-version runs use the given executable. A current installed browser may restrict unpacked extensions, in which case use Chromium or Chrome for Testing and record the actual build. Screenshots and axe exercise extension pages. For manual acceptance use native 200% browser zoom, keyboard navigation including focus return, and a screen reader to check the save dialog, status announcements and disabled reasons.

For the M6.5-02 Windows and minimum-browser cases, build the extension before starting the suites and keep that build fixed while they run. In PowerShell, use `ALLOY_FIXTURE_CHROME` only for the minimum version and its focused rechecks.

```powershell
$env:ALLOY_BROWSER_SUITE='windows'; npm run test:browser
$env:ALLOY_BROWSER_SUITE='portable'; npm run test:browser
$env:ALLOY_FIXTURE_CHROME='C:\path\to\chrome116\chrome.exe'
$env:ALLOY_BROWSER_SUITE='minimum'; npm run test:browser
$env:ALLOY_BROWSER_SUITE='windows'
npm run test:browser -- tests/browser/formats.spec.ts tests/browser/speed.spec.ts tests/browser/subtitles.spec.ts --grep 'cross-origin|keys work on the page|hiding captions|control stays usable'
Remove-Item Env:ALLOY_FIXTURE_CHROME
$env:ALLOY_BROWSER_SUITE='real'; npm run test:browser
```

On Linux, run `npm run test:browser -- tests/browser/cost.spec.ts --repeat-each=3 --reporter=json`. Compare matching Chrome versions, OS and fixture revisions and use the test's `cost` annotations for process CPU, memory and separate workload results. Match visible windows and fixture state, compare repeated runs and keep the 2-percentage-point investigation trigger provisional. Unit tests separately check timer and callback cleanup in stalled or cancelled playback. Never substitute system-wide recording or microphone input for the Linux isolated output suite.
