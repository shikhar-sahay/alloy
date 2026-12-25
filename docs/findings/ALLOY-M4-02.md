# ALLOY-M4-02 findings

Corrective work on the independent audit of M4. It started from `48221b844d8af3ac9f409b82ad21618306ccefc0`, which was local `HEAD`, `origin/main` and the remote `main`, with a clean tree. No feature was added, no permission was added, and volume still stops at 100%.

**Environment** Chrome for Testing 159.0.8154.112, headed, on Linux 6.18 with two shared Xeon cores at 2.3 GHz and no graphics hardware. A virtual screen, a virtual speaker, new profiles, owned fixtures, production build. Hosted CI uses its own Chromium on Ubuntu.

## Audit findings

"Red first" means that the new tests also ran against the audited commit and failed there.

| Finding | Disposition | Red first |
| --- | --- | --- |
| P0 · A processor exception silences a tab for good while Alloy reports it as managed | Resolved and verified | Yes, 8 of 8 in Chrome |
| P1 · A tab in focus at 0% keeps the others down | Resolved and verified | Yes, in Chrome and against the stand-in |
| P1 · Failed duck levels are discarded | Resolved with limited verification. The refusal is simulated, because a healthy audio page never refuses | Yes, against the stand-in |
| P1 · A mute during startup can be lost | Resolved and verified. The audit called it a risk. It is real: a mute 15 ms into a start was lost in Chrome | Yes, in Chrome and against the stand-in |
| P1 · Group mute ownership across an update lacks evidence | Resolved and verified with a real update, which corrected an assumption | Not a defect in the code |
| P1 · A remembered site can pass the Incognito check without tab data | Resolved with limited verification. The refusals use a stand-in for Chrome. Saving and restoring an ordinary site is tested in Chrome | Yes, against the stand-in |
| P2 · Peaks are counted with nobody looking, and meters cost too much | Resolved and verified | Measured |
| P2 · Flat equalizers and idle effects keep working | Resolved and verified | Measured |
| P2 · The start is not broken down by phase | Resolved and verified. Both delay objectives stay unmet | — |
| The headroom test exceeds five seconds on Windows | Resolved with limited verification. 2340 ms became 95 ms here, with the same assertions and timeout. Not run on Windows | Measured |

## Causes and corrections

### Processor failure

When a processor throws, Chrome plays silence from its node from then on and says so once, in `processorerror`. Nobody listened. The stream stayed open, so the tab was silent and looked managed.

- **One tab** The audio page stops that tab's stream, which hands the tab back to Chrome, and reports it. The other tabs do not notice.
- **The shared output** The audio page forgets the output first, so nothing can join it. Then it stops every stream and closes the context. Nothing is routed around the limiter, and nothing starts again by itself. The next tab the user turns on gets a new output.
- **Before use** A processor must deliver its first block before anything relies on it. The output does so before any tab is touched, and a tab's own part before the tab's stream opens. If either fails while the stream is opening, the stream is stopped and the start is refused.
- **Repeated and late news** The worker no longer stops a tab because a message names it. It asks the audio page what it holds and follows that. A late report therefore cannot end a newer session. Before, it did.
- **Badges** follow the recorded sessions, however they end. Before, a loss found by reconciliation left `ON` standing.

`reliability.spec.ts` throws real exceptions on Chrome's audio thread, in the constructor, in the first block, after a few blocks and in the middle of playing. It then checks recorded sound, `tabCapture.getCapturedTabs`, badges, focus, meters and a new start.

### Focus

- **Silence** Focus holds while its tab is audible, unmuted and above 0%. At 0% the others return, and focus itself stays, as it does for a pause or a mute. The Mixer says why.
- **Failed levels** A level that failed may still have arrived, so its recorded value is not trusted. Alloy tries again after 0.1, 0.4 and 1.5 s and works out the level anew each time, so an old wish cannot win. After that the tab says that it did not take its level, and Alloy records what the audio page really plays.

### Mute while capture starts

The start read the mute once, then prepared for up to a second. A change in between had no graph to go to and was dropped. Now the mute is read again just before the stream opens and once more after the tab is active. Mute changes of one tab run in order, and each one reads Chrome's present answer rather than the event that caused it. If the graph refuses a mute made in Chrome, the tab goes back to Chrome, where that mute works.

### Group mute ownership

| Event | What happens to the group's claim |
| --- | --- |
| Capture starts or stops | Stays |
| The worker restarts | Stays. It is kept with the browser session |
| Navigation | Stays, as Chrome keeps the mute |
| The tab closes | Ends |
| The user mutes or unmutes in Chrome, or uses the tab's own button | Ends, and before anything that could fail |
| An update, a reload, or turning Alloy off | Ends. **Chrome itself lifts every mute the extension made**, for captured and ordinary tabs alike |

The last row was unknown. ADR-017 expected such tabs to stay muted. A mute the user made in Chrome survives an update, and the new version claims nothing and changes nothing. A tab muted with Alloy's own button does become audible after an update, because Chrome offers no way to hand such a mute over. Alloy does not mute it again, since it cannot know that the user still wants that. This behaved the same in the audited build.

### Remembered sites

The check asked Alloy's own record of the tab. With no record there was no refusal. The worker now asks Chrome, at the moment the entry is written, and refuses unless the tab exists, says it is not Incognito, and shows the same site as its session.

## Performance

`cost.spec.ts`, share of one core used by Alloy's own process, 6 s for each value, median. Before: five runs, three at the start and two right after the runs of the new build. After: three runs. Same machine, same Chrome, same file.

| | Before | After |
| --- | --- | --- |
| 1 tab, flat, Mixer closed | 5.2% (4.2–5.3) | 2.8% (2.7–3.0) |
| 2 tabs, flat | 6.7% (5.7–7.2) | 3.5% (3.3–3.8) |
| 4 tabs, flat | 10.5% (9.7–10.8) | 5.5% (5.2–5.8) |
| 4 tabs, flat, Mixer open | 16.3% (15.5–17.0) | 6.7% (5.7–7.3) |
| 4 tabs, equalizer | 9.3% (9.2–10.0) | 7.8% (7.7–8.0) |
| 4 tabs, equalizer and compression | 9.8% (9.7–10.3) | 8.5% (8.3–8.8) |
| 4 tabs, everything on | 11.3% (9.8–11.8) | 9.7% (9.7–10.3) |
| Same, Mixer open | 21.2% (18.7–23.7) | 12.0% (10.7–12.3) |
| Same, equalizer open with spectrum | 24.7% (22.3–26.3) | 14.5% (14.0–14.8) |
| After all tabs close | 0% | 0–0.2% |

Memory and Chrome's own audio process stayed within a few percent.

**What helped**

- **Flat equalizers rest.** By thread, the ten filters of each flat tab took about half of all the time. A flat tone now goes around them, and they are disconnected. The two ways are swapped with a crossfade of 30 ms while both carry the same signal. Offline renders show no step larger than the tone's own, the same level afterwards, and the ceiling held throughout.
- **One message for all tabs.** The output processor reads every strip and sends one frame, where each tab used to send its own.
- **15 readings a second** in place of 20, and frequencies at half that. A bar that does not move is not redrawn.
- **Counting only on request.** Peaks are not worked out unless a view asked. The limiter does the same work either way, bit for bit.
- **A short way for settled strips**, with the same samples as the long one.
- **Views are told apart.** Each view asks for itself and says when it leaves, so closing one neither stops nor disturbs another. Two open editors no longer take the analyser from each other every second.

**What was tried and left out**

- `latencyHint: 0` lowered the added delay from 77 to 63 ms in one run, and raised processor use from 5.2 to 7.0% for one tab and from 9.6 to 11.8% for four. Smaller buffers are also the first to drop out on a busy machine, which cannot be judged here. Worth another look with real devices.
- Capture without voice processing (`echoCancellation` and its relatives off) changed neither the gap nor the delay.

## Where the time of a start goes

Medians and highest of 10, in ms after the request. Cold opens the audio page. Warm joins a tab that is already managed. The very first start after Chrome opens is slower. One sample took 0.9 s, nearly all of it loading the output, before the tab was touched.

| Step | Cold | Warm | The tab is |
| --- | --- | --- | --- |
| Decided | 7 (9) | 9 (13) | playing normally |
| Audio page open | 57 (63) | 10 (15) | playing normally |
| Output proven | 73 (81) | — | playing normally |
| Stream granted | 75 (86) | 20 (24) | playing normally |
| Its own graph proven | 87 (94) | 29 (34) | playing normally |
| Stream open | 99 (106) | 37 (44) | silent |
| Connected | 99 (106) | 37 (44) | silent |
| Session published | 104 (113) | 42 (51) | silent |
| First sound arrives | 194 (208) | 131 (146) | about to be heard |

- **Chrome's part** About 95 ms pass between the open stream and its first sound. Alloy's graph is connected and running by then. Nothing tried in Alloy shortened it.
- **Alloy's part** Everything Alloy controls now happens before the silence, except connecting the stream, which takes less than 1 ms.
- **Recorded** The gap stays at a median of 140 ms, and the added delay at 74 to 82 ms over four runs, against 76 to 80 ms before. Neither improved. The objectives of 100 and 50 ms remain unmet.

Marks are made only in unpacked installs. They hold step names and times, stay in memory, and are cleared by the next start.

## A note on the ceiling

One recording peaked at 0.981 although the limiter allows 0.966. The limiter's own output was exactly at its ceiling. The recording came after the sound server had converted 44.1 to 48 kHz, which can lift a clipped wave between its samples. This is the inter-sample limit that EQ-011 states, seen in practice.

## Kinds of evidence

| Kind | Where |
| --- | --- |
| Unit | `dsp`, `meters`, `sound` in `tests/unit` |
| Worker against a stand-in for Chrome | `tests/integration/reliability.test.ts`, 42 tests |
| Offline rendering of the production graph in Chrome | `dsp.spec.ts` |
| Real extension, real capture, recorded virtual speaker | `reliability.spec.ts`, `sound.spec.ts`, `capture.spec.ts`, `lifecycle.spec.ts` |
| A person listening | None |

M3-02 protections were not touched. Their suites (`downloads`, `portable`, `tracks`, `groups`, `media`) ran with the full browser run.

## Known limits

- Nobody has listened to it. Nothing ran on Windows, macOS, Chrome 116 or a physical device.
- The Incognito refusal was not tried in a real Incognito window.
- Opening the curve of a rested equalizer takes 20 ms longer than before to be heard.
- If Chrome's audio thread itself hangs without an exception, nobody is told. Only exceptions are reported.
- Mutes made with Alloy end with an update, as described above.

## Owner acceptance

Keep the volume of the device where you normally have it. Nothing here needs loud sound.

```sh
git pull --ff-only origin main
npm ci
npm run build
```

Open `chrome://extensions`, turn on Developer mode, choose Load unpacked and select `dist`, or press reload on the Alloy card. Reload the media tabs. **M** marks what only a person can judge. The rest is covered by tests, and worth one look on a real machine.

| Try | Expect |
| --- | --- |
| Play a video without Alloy | It sounds as always |
| **M** Turn on Control volume in two tabs | A short gap in each, then normal sound without clicks. Lips match |
| **M** Move bands, bass and treble. Turn on Compress | Only that tab changes, smoothly. No clicks, also when you return to Flat and wait a second |
| Bypass on and off | The plain sound, then yours again. Volume stays |
| Volume and Mute. Mute in Chrome's tab menu too | Both follow at once |
| Mute in Chrome's tab menu right after pressing Control volume | The tab is silent |
| Focus on one tab | The others drop to the level under Others at |
| Turn the tab in focus to 0%, then up | The others return, then drop again |
| Mute one tab, Mute all, then undo | Only the tabs muted together come back |
| Go to another site, close a managed tab | Control ends, focus ends, no `ON` badge stays |
| Stop volume control | Normal sound returns |
| Open and close the Mixer, also in two windows | Meters move with the sound and fall to nothing with it |
| Remember a site, stop, start there again | Its volume and sound are back. Nothing starts by itself |
| **M** Remember in an Incognito window, if Alloy is allowed there | The button is off and says why |
| Press reload on the Alloy card while tabs are managed | Normal sound returns, nothing is managed, profiles are kept. Tabs muted with Alloy play again, tabs muted in Chrome stay muted |
| **M** Watch Alloy in Chrome's Task Manager | Clearly less than before, above all with the Mixer open |
