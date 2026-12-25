# ALLOY-M4 findings

> An independent audit found defects that this record does not mention. They and the later measurements are in [ALLOY-M4-02](ALLOY-M4-02.md). The text below is kept as it was written.

Work started from `902a836` on 2026-12-24. The baseline passed `npm run check` with 163 unit and integration tests, and 74 browser tests.

**Environment** Chrome for Testing 159.0.8154.112 on Linux with two shared processor cores and no graphics hardware, a virtual screen and a virtual speaker, Node 22, new profiles, owned fixtures on two loopback sites. Nothing here was checked on Windows, macOS, a physical audio device, Chrome 116 or a public site. Nobody has listened to it.

Decisions are in [ADR-021 to ADR-026](../DECISIONS.md#adr-021--volume-mute-focus-and-capture-have-separate-owners), and the signal path is in the [architecture](../ARCHITECTURE.md#signal-path).

## Does the sound do what the controls say

Levels are what the output device received, compared with the formula the drawn curve comes from. The tolerance is 0.8 dB, as in earlier milestones.

| Question | Result |
| --- | --- |
| Does an equalizer change its own tab only? | Yes. A tab with tones at 125, 1000 and 8000 Hz followed its curve. Another managed tab and an unmanaged one kept their level. |
| Do bass, treble and all four presets match their curves? | Yes, at all three frequencies. |
| Do bypass and reset return the untouched sound? | Yes. Bypass keeps the settings. |
| Does the tone of the mix add to the tone of a tab? | Yes, and its bypass leaves the tab's own. |
| Does compression follow its curve? | Yes. A tone at −20 dBFS with a threshold of −30 came out at −26.7 at 3:1 and at −29 at 10:1. |
| Does loudness reach its target? | A tone that measures −20 LUFS came out 3 dB lower. Synthetic sources of different colour ended within 1 LU of −23. |
| Balance and mono? | Recorded in stereo. Full left silences the right side. A tone on one side reaches both in mono, at half level. |

## Can anything pass the ceiling

No sample did, in any case tried. The unit tests read every output sample of the production code for coherent sums, impulses, square waves, sweeps, noise, and sources that join and leave, up to 24 dB over full scale. Chrome renders the same worst cases through its own filters with every band boosted. On the output device, two tabs that sum to 5.1 dB over full scale stayed under −0.3 dBFS, and the third harmonic that clipping would add stayed under −40 dBFS.

This is a limit on samples. The wave between samples can be higher, and no digital limit says how loud a speaker or a pair of headphones is.

## Who may silence a tab

Mute by the user, group mute and focus were overlapped in every order. Each release gave back only its own part. On recorded sound, focus also survived a stopped worker, a volume change, a mute and a change of strength while it held. It let go when its tab was muted, fell silent, closed or stopped volume control. Losing the audio page freed every tab and ended focus.

Chrome keeps reporting a tab as audible for about two seconds after it pauses, so the others return that much later.

## Meters

Readings matched known tones within 1 dB, for a tab after its volume and for the mix. The spectrum peaked in the band of the tone. Readings stopped when the view was left and continued for 12 s with the worker gone, without waking it. The same trial with a looping tone did wake it, with and without meters, because the page agent reports the jump back to the start.

## Output devices

With a second output device present, Alloy's pages saw one entry without a name or id. `setSinkId` exists and needs an id. Chrome gives ids only with microphone permission. Alloy does not ask for that, so AUD-015 stays Planned.

## Cost

Measured with the same method on the same machine, one after the other. Processor values are from two runs of each build. Delay is from one run before and two after.

| | Before, `902a836` | M4 |
| --- | --- | --- |
| Added delay | 74 ms | 77 and 81 ms |
| Start gap, 20 starts | Median 140 ms, 120–150 | Median 140 ms, 130–230 |
| Stop gap, 20 stops | Median 40 ms, 20–130 | Median 40 ms, 20–140 |

The gaps are the same. Delay differs by a few milliseconds, within what repeated runs show. The limiter alone accounts for 1.5 ms of delay. The objectives of 50 ms and 100 ms are still missed.

Share of one processor core used by Alloy's own process:

| | Before | M4 |
| --- | --- | --- |
| 1 tab managed | 0.8–1.2% | 4.8–5.5% |
| 2 tabs | 1.5% | 6.2–7.2% |
| 4 tabs | 2.7–3.0% | 9.7–9.8% |
| 4 tabs, Mixer open | 1.8–2.2%, without meters | 21–22%, with everything on |
| 4 tabs, equalizer open with spectrum | | 24–25% |
| After all tabs close | 0% | 0–0.2% |

**This is a real increase.** With one tab it is about five times what it was. The filters and worklets are always in place, so a flat tab costs the same as a shaped one: equalizer, compression and loudness together changed four tabs from about 10% to 10–11%. The arithmetic alone takes under half a percent for a tab, measured in Node. The rest is the cost of running worklets at all. Meters double the total while they are visible, on a machine that draws without graphics hardware. Memory of the process rose from about 40 to 50 MB. Chrome's audio process did not change.

Each managed tab has twelve nodes besides its source, and the mix has twelve.

## Defects found and fixed on the way

- A tone change could jump, because Chrome starts a ramp at the event before it, however old. Each ramp now gets its own starting point.
- A slider could send its previous value again when the view refreshed.
- A long profile name widened the whole Mixer.
- The status of a tab in the popup was cut off without a sign that more followed.

## Known gaps

- **AUD-007** needs a comparison on real programmes. Quiet sources are not lifted, because nothing amplifies.
- **AUD-017** waits for a maintainer decision about levels above 100%. The protection it needs is built and tested.
- **Start gap** Capture still interrupts the sound for about 0.13 s. Fades cannot cover it, because Chrome silences the tab before Alloy holds the stream.
- **Mono** averages the sides, so material recorded in opposite phase disappears.
- **Only one spectrum** is live at a time, for the editor opened last.
- **Listening** has not been done by a person, on any device.

## M4-02 handoff

M4-02 needs its own assignment. Suggested order, most valuable first:

1. **Listen, at a comfortable level.** Speech, music and film on speakers, wired headphones and Bluetooth. Compress and Even out loudness on material you know. Report pumping, clicks and lip-sync.
2. **Attack the ceiling** in `src/offscreen/dsp.ts` (`Limiter`, `Output`) and `tests/unit/dsp.test.ts`. Try inter-sample peaks with an oversampled measurement, 44.1 and 96 kHz devices, and a device change while limiting.
3. **Check the ownership rules** of [ADR-021](../DECISIONS.md#adr-021--volume-mute-focus-and-capture-have-separate-owners) in `src/background/focus.ts` and `capture.ts`: Chrome's own mute button during focus, navigation of the focused tab, a worker stopped in the middle of a change, two views acting at once, extension update during focus.
4. **Compare loudness** with a reference meter on real programmes, for AUD-006, AUD-007 and EQ-010.
5. **Measure processor use** on ordinary laptops, Windows and macOS included, with `tests/browser/cost.spec.ts` as the method. If one flat tab is too expensive, attach processing only when first used, and prove that attaching is silent.
6. **Review the Mixer** with a screen reader, at 200% zoom, and on the native fonts of Windows and macOS. Upright sliders are turned horizontal ones, so try touch and pen too.
7. **Try hostile input** to `readProfileFile` and `parseLibrary` in `src/core/sound.ts`, and to the message contracts.
8. **Run Chrome 116.** The worklet, `BroadcastChannel` and filters are older than that, and none was tried there.

| Area | Features | Main files | Tests |
| --- | --- | --- | --- |
| Tone and profiles | EQ-001 to 007, 012, 013, 015, CFG-003, AUD-005 | `core/sound.ts`, `offscreen/graph.ts`, `background/preferences.ts` | `sound`, `dsp` |
| Dynamics and protection | EQ-008 to 011, AUD-006, 007 | `offscreen/dsp.ts`, `offscreen/worklet.ts` | `dsp`, `sound` |
| Focus and levels | AUD-004, 008, 009, 011, 012, 014 | `background/focus.ts`, `background/capture.ts` | `sound` |
| Meters | AUD-013, EQ-014 | `offscreen/meters.ts`, `core/meters.ts`, `ui/meters.ts` | `sound` |

Open decisions for the maintainers are listed in [status](../STATUS.md#decisions-for-the-maintainers).
