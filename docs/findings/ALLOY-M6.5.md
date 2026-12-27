# ALLOY-M6.5 — Core experience upgrade

2026-12-27 · version 0.6.1 · **in progress**

## Baseline

| | |
| --- | --- |
| Start | `d4088f0`, version 0.6.0, clean and in step with `origin/main` |
| Environment | Linux 6.18, two cores, no graphics processor. Node 22.24, npm 10.9.9, Chrome for Testing 159.0.8154.112, a virtual screen and speaker |
| Before any change | `npm ci` found no vulnerabilities. `npm run check` passed with 357 unit and integration tests. 170 of 171 browser tests passed |
| Catalogue | 103 of 171 features with production code: 98 Tested, five Implemented |

**The one failing browser test** asks for full screen right after a floating video opened. Chrome answered “not granted”, because the small window had the keyboard at that moment. On `d4088f0` it failed 7 times in 20 repeats. The test now waits until its page has the keyboard, as a person's click would make sure of, and passed 12 of 12 on the same revision. Nothing in Alloy was wrong.

## Sound

One slider from 0 to 600%, with 100% marked in the middle. [ADR-040](../DECISIONS.md#adr-040--one-slider-and-a-boost-that-stops-at-a-loudness)

| Part | What the number means |
| --- | --- |
| 0 | Silence |
| Up to 100% | The digital signal is multiplied by it. 50% is −6 dB |
| 100% | The sound as the site plays it, bit for bit apart from 1.5 ms of delay |
| Above | The most that quiet sound is multiplied by. 200% is up to +6 dB, 600% up to +15.6 dB |

It is a number about the signal. It is not a physical sound level, and twice the number is not twice as loud to the ear.

Measured offline with the production code, in LUFS. Speech is synthetic (espeak-ng), music is generated, both 12 s and repeated.

| Input | 100% | 200% | 300% | 600% |
| --- | --- | --- | --- | --- |
| Quiet speech, −35 | −35.0 | −29.0 | −25.5 | −19.6 |
| Speech, −23 | −23.0 | −17.6 | −15.5 | −14.5 |
| Loud speech, −16 | −16.0 | −14.4 | −14.4 | −14.4 |
| Music, −23 | −23.0 | −17.4 | −14.9 | −13.8 |
| Music, −14 | −14.0 | −13.5 | −13.5 | −13.5 |
| Music, −9 | −9.9 | −9.9 | −9.9 | −9.9 |

- **Peaks** never passed −0.3 dBFS, also at 600% on top of every preset.
- **Distortion** Sines of 100 and 1000 Hz at −40, −20 and −6 dBFS and 600%: 0.003% THD+N at most.
- **A loud scene after a quiet one** At 600%, quiet dialogue has +15.6 dB. When music at −12 LUFS follows, the boost is at 4 dB after 200 ms and under 3 dB after half a second. It comes back over three to four seconds.
- **Clicks** A recording of four large steps of the slider has no jump between samples beyond what the tone itself makes.

### Presets

Speech intelligibility is estimated with the band method of ANSI S3.5 (SII, 0 to 1), after a 220 Hz high-pass for a laptop speaker, with quiet speech at a level of 85 dB for full scale and 45 dB of room noise. It ranks settings. It is not a listening test.

| Preset | Quiet speech | Speech | Speech over music | Speech −36 becomes | Music −14 becomes | Music −9 becomes | Bass against mids |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Default | 0.48 | 0.88 | 0.66 | −36.0 | −14.0 | −9.9 | 0 dB |
| Voice Boost | **0.82** | **0.97** | 0.66 | −26.4 | −19.3 | −17.9 | −3.6 dB |
| Bass Boost | 0.43 | 0.83 | 0.64 | −36.5 | −13.5 | −11.3 | **+2.5 dB** |
| Balanced | 0.68 | 0.93 | 0.65 | −30.1 | −16.8 | −15.1 | 0 dB |
| Warm | 0.37 | 0.77 | 0.61 | −37.0 | −14.3 | −11.0 | +2.0 dB |
| Night listening | 0.67 | 0.78 | 0.59 | −30.7 | −25.4 | −24.2 | −1.6 dB |
| Quiet content | 0.88 | 0.99 | 0.67 | −23.8 | −13.8 | −13.7 | 0 dB |
| Vocal, as in M4 | 0.43 | 0.83 | 0.64 | −37.8 | −18.2 | −13.3 | −2.5 dB |

- The last row is why presets now have a lift. The old curve alone made speech quieter, and by this estimate harder to follow.
- **No preset separates a voice from music that plays under it.** That column hardly moves. It would take source separation, which Alloy does not do.
- Bass Boost works at 100 to 300 Hz, because a laptop speaker plays little below that. It cannot add bass a speaker does not have.

## Speed on the video

A small number at the top left of each video says what the player does now, such as 1.00×. Pressed, it opens to −, +, 1×, five common speeds and a field for any speed from 0.1× to 16×. [ADR-042](../DECISIONS.md#adr-042--the-speed-control-is-an-element-of-alloys-above-each-video)

| Key | Does | Taken from the page when |
| --- | --- | --- |
| S | One step slower | The speed changed |
| D | One step faster | The speed changed |
| R | Back to 1× | It was not 1× before |
| V | Shows or hides the control on this page | A video is in view |

The step is 0.1× and can be 0.05, 0.25 or 0.5×. Keys never work while typing, with another key held, in an input method, or if the page already used the press. [ADR-043](../DECISIONS.md#adr-043--page-keys-are-taken-only-when-they-did-something)

| Situation | Observed |
| --- | --- |
| Changed by the site, a view of Alloy's, a key or the control | The number follows the player, and so do the views |
| A site that puts its speed back | The number shows the site's speed, not the wish |
| Several videos | One control each. A key goes to the one in full screen, else to a playing one, else to the largest |
| Previews under 200 × 110, silent loops without controls | None |
| Another film in the same player, a removed player, back and forward, a page change without loading | One control or none, never two |
| A frame of another site | Its own control, inside that frame |
| Full screen of the site's player | Works as usual |
| Full screen of the bare video | Works with the mouse and the keys. No field for other speeds |
| Site access withdrawn, extension updated | Gone at once. After an update, one control of the new version |
| Picture-in-Picture | Chrome's window has the picture only. The control stays in the page |

**Found on the way** Chrome makes everything outside the element in full screen inert. A popover is drawn above it and cannot be pressed. That is why the control moves into the site's player for the time being. Captions do not need to be pressed and stay where they were.
