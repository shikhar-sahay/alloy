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

## Downloads

One view with three pages. **Detected** lists what the players report, in Video, Audio, Streaming media and Subtitles, with counts, stills, search, three filters and Look again. **Queue** has what is on its way and what did not arrive. **History** has the rest, as before. [ADR-044](../DECISIONS.md#adr-044--detected-media-is-a-list-of-what-players-report-with-more-formats-and-versions)

| Fact | From | Otherwise |
| --- | --- | --- |
| Title, site | The page and Chrome | The tab's title |
| Length, resolution | The player, for the loaded file | Not known |
| Format | Declared or served type, name, and first bytes when it is read | Refused |
| Version | The page's `label`, `title`, `res` or `size` on a `<source>` | Only its format |
| Size | A `HEAD` request without credentials, when the user asks | Not known |
| Frame rate | The times of frames while it plays at 1×, when the user asks | Not known |
| Still | The player's present frame, if Chrome allows reading it | A symbol. Also for a black frame |
| Language of a text track | The page | “language not given” |

### Formats

Tried in Chrome 159 on Linux with files made by ffmpeg from a test pattern and tones. Each was saved and compared by hash, except Matroska, which was only played.

| Format | Types accepted | First bytes | Chrome plays it | Saved |
| --- | --- | --- | --- | --- |
| MP4 | `video/mp4`, `video/x-m4v` | `ftyp` | Yes | Same hash |
| WebM | `video/webm` | EBML with `webm` | Yes | Same hash |
| QuickTime | `video/quicktime` | `ftyp` | Yes, with H.264. `canPlayType` says no | Same hash |
| Matroska | `video/x-matroska` | EBML with `matroska` | Yes, with H.264. Not in Chrome 116 as far as we know | Rules unit-tested only |
| MP3 | `audio/mpeg`, `audio/mp3` | `ID3` or a frame header | Yes | Same hash |
| M4A | `audio/mp4`, `audio/x-m4a` | `ftyp` | Yes | Same hash. Chrome calls it `audio/x-m4a` in its list |
| AAC | `audio/aac`, `audio/aacp` | `ID3` or a frame header | Yes | Same hash |
| Ogg | `audio/ogg`, `application/ogg` | `OggS` | Yes. Without range requests its length is unknown, and it is treated as live | Same hash |
| FLAC | `audio/flac` | `fLaC` | Yes | Same hash |
| WAV | `audio/wav` and three more | `RIFF`, `WAVE` | Yes | Arrives. Compared by name only |
| WebM audio | `audio/webm` | EBML with `webm` | Yes | Same hash |

`application/octet-stream`, AVI and MPEG-TS are refused. Whether a system decodes H.264 and AAC depends on the Chrome build. Alloy offers a file only after the player has loaded it, so a build that cannot play it does not offer it.

### Which media can be saved

| Media | Listed | Saved | Why not |
| --- | --- | --- | --- |
| A file on the page's own origin | Yes | Yes | |
| Another version in the same player, same origin | Yes | Yes | |
| Text tracks of the page | Yes | As VTT, SRT or text | |
| **A file from another host** | Yes | **No** | Outside ADR-019. The most common case on large sites |
| HLS, DASH, Media Source, live | Yes, named if the page says so | No | No single file |
| Camera, call, canvas | Yes | No | Not a file |
| Protected, saving turned off, signed links | Yes | No | Refused on purpose |
| Anything in Incognito | Yes | No | Chrome would list it in the ordinary profile |

### Large files

The page reads, the hidden page writes to disk, Chrome copies from there. [ADR-045](../DECISIONS.md#adr-045--a-file-waits-on-the-extensions-disk-not-in-the-pages-memory)

| | Observed |
| --- | --- |
| 1,000 MB | 37 s from the click to the finished file, from a server on the same machine. **112 MB** more memory at most, over all processes of the browser. Same hash |
| 300 MB | About 11 s. Same hash, 10 of 10 |
| 20 MB, 100 times in a row | 100 of 100 arrived, 0.7 s each, no slower at the end |
| 360 MB at 1 MB a second, no Alloy view on the download | Arrived after 361 s. Chrome's five-minute limit for one request does not apply, because no request stays open |
| Cancel, tab closed, worker stopped | The read ends, the temporary file is gone, the hidden page closes, and the next save works |
| Volume control stopped during a save, and the other way round | Neither ends the other |

- The limit is now 2 GiB. It was not tried at that size. 1,000 MB is the largest file that was saved.
- Alloy asks for twice the file's size in free space, when the size is known.
- The first version sometimes refused a file with “Alloy could not do that”. One read from the network can bring more than a megabyte at once, and such a message was over the limit for one piece. 100 saves in a row found it. Pieces are cut to size now.

### Only the sound

| | |
| --- | --- |
| Input | MP4 and QuickTime with an index, AAC, ALAC or MP3 inside |
| Output | M4A with the same compressed sound |
| Conversion | None. ffmpeg finds identical packets and identical samples before and after, for six files, one of them with sound that starts late |
| In Chrome | `decodeAudioData` gives the same samples for both. No picture in the result |
| Time | 3 to 12 ms for files of six seconds in Node. A 300 MB film takes as long as saving it, because the file is read first |
| Memory | The index, at most 48 MB, and none of the media |
| Package | 10 KB of source of our own, no dependency |
| Systems | Plain JavaScript and Blob, nothing newer than Chrome 116. Run on Linux only so far |
| Refused | Fragmented files, uncompressed or protected sound, several sample descriptions, media in another file, WebM |

300 randomly damaged files were refused or stayed within their bounds.

## Advanced processing

[ADR-047](../DECISIONS.md#adr-047--advanced-processing-revisited) has the proposals. The lab of [M6](ALLOY-M6.md#advanced-processing) still holds, and nothing about HLS, DASH or conversion was measured again.

| | Can it be done | What stands against it | In this build |
| --- | --- | --- | --- |
| DLD-009 HLS | Yes for unprotected fMP4. With DLD-014 for MPEG-TS | A playlist does not say what may be kept | No |
| DLD-010 DASH | Yes, with sound and picture joined | The same | No |
| DLD-011 Only the sound | Yes | Approval is open | **Yes**, MP4 and QuickTime |
| DLD-012 Conversion | Yes, slowly | Size and license, or differences between systems | No |
| DLD-014 Remuxing | Yes | No use of its own | Only within DLD-011 |

What M6 still lacked for long streams, writing to disk with bounded memory, exists now.

## Queue

| Audited | Result |
| --- | --- |
| Order, one at a time, 25 waiting, one place for a double request | As in M6 |
| Cancel while waiting, reading, handing over | Works. A cancelled read now also deletes what was on disk |
| Retry | A new request in every way. It keeps whether the whole file or its sound was meant |
| Permission withdrawn | Ends the read and empties the line |
| Player changed, tab moved on or closed | Refused at its turn, or ended at once. The next file goes on |
| Worker stopped | Nothing starts again by itself. The temporary file is found and deleted |
| Late events of Chrome | Ignored unless the record is still open and the start time matches |
| Progress | Bytes that are on disk, then Chrome's own. A slow site shows some after a quarter of a second |
| One failure | Does not hold up the others |

A view that asked for a file gets its answer after 20 seconds at most. After that the record tells how it went.

## Review of M6

| Defect | Seen | Now |
| --- | --- | --- |
| Alloy's captions kept the cues they began with. A live track that grew, or one that the page filled anew, was not followed on the video | Test fails on `d4088f0` | They follow, within one update of the player |
| Captions stayed where the video had been, if the page moved it without scrolling or resizing | Same test | They move with the next update |
| Choosing another segment before the first was reached showed an error for a moment, and wiped the text about the new one | 3 of 3 on `d4088f0` | One jump, no error. The same for frame steps |

Reviewed without finding a defect: track identity, loading, switching and removal, putting the site's captions back, full screen, withdrawn access, offsets, both parsers with their limits, export, search across segments, keyboard use, and drawing in blocks.
