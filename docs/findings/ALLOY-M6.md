# ALLOY-M6 — Download queue, subtitles and transcripts

2026-12-27 · version 0.6.0 · **complete within verified scope, owner acceptance pending**

Everything below was observed on fixtures made for this repository, in real Chrome. No real site was tried. [Limits](#limits)

[Baseline](#baseline) · [Scope](#scope) · [Subtitle feasibility](#subtitle-feasibility) · [Queue](#download-queue) · [Subtitles](#subtitles) · [Transcript](#transcript) · [Security and privacy](#security-and-privacy) · [Advanced processing](#advanced-processing) · [Performance](#performance) · [Evidence](#evidence) · [Limits](#limits) · [Owner acceptance](#owner-acceptance) · [For the next reviewer](#for-the-next-reviewer)

## Baseline

| | |
| --- | --- |
| Start | `4edc8e7`, version 0.5.1, clean and in step with `origin/main` |
| Environment | Linux 6.18, two cores, no graphics processor. Node 22.24, npm 10.9.9, Chrome for Testing 159.0.8154.112, a virtual screen and speaker |
| Before any change | `npm ci` found no vulnerabilities. `npm run check` passed with 312 unit and integration tests. 148 of 149 browser tests passed |
| Catalogue | 88 of 171 features with production code: 83 Tested, five Implemented |

Two problems were there before M6 and are fixed in commits of their own.

- **The one failing browser test** pressed a button that closes the window it is in. Chrome often closed it before Playwright had finished the click. The test now waits for the window to close.
- **A repeated part could run far past its end mark after a change of speed.** Chrome says “playing” about 25 ms before the position moves. The repeat took that for a stall and waited for the next `timeupdate`, a quarter of a second later. At 16× that is several seconds of media. On `4edc8e7` the existing test failed 7 times out of 8 on this machine. With the fix it passed 10 out of 10. It had passed in earlier full runs, so timing decides whether it shows.

## Scope

| Feature | Before | Now |
| --- | --- | --- |
| DLD-006 Download queue | Planned | Tested |
| SUB-001 to 008, SUB-010 | Planned | Tested |
| TRN-001 to 005 | Planned | Tested |
| DLD-009, 010, 011, 012, 014 | Planned, M6 follow-up | Planned. Reviewed, with a [decision for each](#advanced-processing) |
| SUB-009 Dual-language captions | Planned, M6 follow-up | Planned. Not started |
| TRN-006, 007 | Planned, M7 | Planned |

Now 103 features have code: 98 Tested, five Implemented (MED-011, AUD-007, DLD-003, INT-005, INT-009). 68 are Planned.

## Subtitle feasibility

F-SUB came before the engine. What Chrome 159 lets an extension's isolated world see and read:

| Source | Track exists | Language and label | Cues readable | What Alloy does |
| --- | --- | --- | --- | --- |
| `<track>`, off | Yes | Yes | After its mode is `hidden` | Reads it when the user opens it, then sets it to off again |
| `<track>`, showing or hidden | Yes | Yes | Yes | Reads it and leaves its mode alone |
| `<track>` without language or label | Yes | Empty | Yes | Names it by kind and number, says the language is not given |
| Script-made (`addTextTrack`) | Yes | Yes | Yes | The same. Cues added later are picked up |
| Some entries malformed | Yes | Yes | The good ones | Opens those |
| File missing, or not WebVTT | Yes | Yes | No, `readyState` 3 | Says why. No action to open or save |
| File on another site without CORS | Yes | Yes | No, `readyState` 3 | The same. Alloy does not fetch it another way |
| Loaded but empty | Yes | Yes | None | Says that it has no text |
| Inside an MP4 (`mov_text`) or WebM | **No** | No | No | Says that the browser has no track |
| Drawn by the site itself | No | No | No | The same, and suggests a file of the user's own |

- Turning a track on for a moment fires `change` on the page's track list, twice. A site can notice. Nothing stays changed.
- A cue read this way is what Chrome parsed. Comments, styles, regions and cue names of the original file are not in it.
- An element shown as a popover stays above a video in full screen, and above a container in full screen, if it is raised again on `fullscreenchange`. Alloy's captions rely on that.

“Embedded” in the acceptance of SUB-001 is met for tracks a page embeds in its player. Tracks inside a media file cannot be met in Chrome.

## Download queue

![Queue with one file being read and three waiting](../assets/screenshots/m6-queue.png)

| Question | Answer |
| --- | --- |
| Order | First asked, first read. “Save all” asks in the order shown |
| At once | One file is read at a time, because a read is held in memory, up to 64 MiB. Chrome may write several finished reads to disk together |
| Asking twice | The same file of the same player has one place, also while it waits |
| Size | 25 may wait. The next one is refused, and nothing is dropped |
| At its turn | Permission, tab, site, Incognito, document, player and file are all checked again. A reloaded page is a new document and is refused, even at the same address |
| Failure | Stands in the list with its reason. The next file starts |
| Cancel | Works while waiting, during the read and in Chrome |
| Permission withdrawn | The line empties, with that reason. The active read stops |
| Worker ends | Chrome keeps a worker for as long as a read lasts, because progress is asked for every ten seconds. If it ends all the same, what waited is **Interrupted** and nothing starts by itself |
| Try again | A new request by the user. It takes the old entry's place and passes every check |
| Kept on disk | Never while waiting, also with “Keep this list” on |

The queue itself is a list in the worker's memory. The records views see are in session storage. A record is a description and never an instruction: nothing reads a target out of one except the user's own Try again, and the page agent then has to recognise it.

Progress is shown only for the file being read, from counted bytes. Files that wait show their place.

## Subtitles

![Subtitles view with an open transcript](../assets/screenshots/m6-transcript.png)

**One cue model.** Start, end, WebVTT cue markup and cue settings. It serves the transcript, the captions, search and every file. Limits: 32 tracks, 20,000 cues, 4,000 characters a cue, 4 million in all, 5 MB a file. An entry that breaks a rule is left out and counted, and the others stay.

**Identity.** A track gets a number from the page agent for as long as the page's own track object lives. What was read has a revision, a hash of its times and text. An export names both and is refused if the text changed since the user saw it.

### Files

| | WebVTT | SubRip | Text |
| --- | --- | --- | --- |
| Times, order, overlaps | Kept to the millisecond | Kept to the millisecond | Start time in whole seconds |
| Bold, italic, underline | Kept | Kept | Left out |
| Speaker | Kept | Becomes “Name: ” | Becomes “Name: ” |
| Position and alignment | Kept | **Lost** | Lost |
| Classes, language spans, ruby | Kept | **Lost**. The reading aid of ruby is left out | Lost |
| `<` that looks like a tag | Kept | Becomes `‹`, because players would hide the word | Kept |
| Language, label, kind | In a note, and the language in the file name | Language in the file name | In the head |
| A shift | In the times, and in a note | In the times | In the times and the head |

- Reading a WebVTT file drops comments, `STYLE` and `REGION`. Reading SubRip drops fonts, colours and `{\an8}`-style positions. SubRip has no standard, so Alloy reads what players agree on: a comma or a full stop, short fractions, missing numbers.
- What SubRip loses is said before saving, for the track that is open.
- A file from a site's track says in a note that it is not a copy of the original.
- The browser test saves through the interface, reads the file from disk, and lets Chrome's own WebVTT parser read it back. Text, times, position and alignment are equal.
- Files opened by the user must be UTF-8 or UTF-16. Any other encoding is refused, because guessing garbles names. The file on disk is never written to.

### Timing

The offset is one number, applied where times are used: transcript, seeking, captions and files. The cues keep their own times, so an offset cannot add up and Reset is exact. The site's cues are never written to. An offset lasts while the transcript is open or the captions are on the video.

### On the video

Chrome gives an extension no way to restyle or shift a site's native captions without rewriting them. Alloy draws its own instead, in one element of its own with a closed shadow root. It follows the video, stays above it in full screen, lets clicks through, and goes away with the media, the element, site access or the extension. Native captions can step aside meanwhile, and come back unless the site changed them.

Size, colour, background and place are one setting for every site, stored with the other settings. A timer aims at the next change of text. Nothing polls.

![Alloy's captions in large yellow type](../assets/screenshots/m6-captions.png)

## Transcript

- **Search** ignores case and accents, treats line breaks as spaces, and finds a phrase that begins in one segment and ends in the next. It is indexed once per transcript.
- **Seeking** sends `media.command` with `seek-exact` from M5.5. There is no second way to seek. The view says “Going to” until the worker confirms the landing. After an unconfirmed one it reads the player again.
- **Segments** are one stop for the Tab key. Arrow keys, Page Up and Down, Home and End move, Enter goes there, and focus stays. Previous and Next segment go by the player's position.
- **Following** marks the present segment, two of them where cues overlap, and scrolls the list alone. It pauses when the user scrolls, searches or picks something.
- **Bound to its media.** The transcript closes, and says so, when the player moves on, the track goes, or the tab leaves. The same address, length and tracks do not bring it back.

## Security and privacy

| Question | Finding |
| --- | --- |
| Can cue text run anything? | No. It is parsed to pieces of plain text and set with `textContent` or by React. No `innerHTML`. Tests use script and image tags in cues, names and searches |
| Can a page forge an answer? | It can lie about its own text. Shape, sizes, times and the track number are checked in the worker. A lie reaches only the view of that tab |
| Where does text live? | In the page agent for a file the user opened or captions being shown, and in the open view. It passes through the worker. A test looks for it in both storage areas and finds none |
| Does Alloy fetch subtitles? | No. Chrome loads a page's own track after the user opens it, under Chrome's own rules |
| When is saving refused? | Protected media, players with `controlslist=nodownload`, Incognito, changed text, and tracks that cannot be read. The worker decides, not the button |
| Incognito | Reading along works. Saving is refused. Tested in a real Incognito window |
| What can a site notice? | A track switched on for a moment, and an element named `alloy-captions`. It cannot read what is inside |
| Direct downloads | The boundary of [ADR-019](../DECISIONS.md#adr-019--save-direct-files-through-chrome-and-check-what-arrives) is unchanged: loaded same-origin MP4 or WebM, 64 MiB, no credentials, no referrer, no redirects, a checked Blob to Chrome |
| Permissions, requests, dependencies | None new |

## Advanced processing

Five decisions, each on its own. None is implemented. No library was added.

**Policy.** The [Chrome Web Store policies](https://developer.chrome.com/docs/webstore/program-policies/policies), read on 2026-12-27, forbid products that enable unauthorized download of copyrighted media or get around paywalls and logins. They ask for one narrow purpose, the least permissions, and all logic inside the package.

**Lab.** Outside the repository, on 60 seconds of generated 1280 × 720 H.264 and AAC, 23.6 MB, in headless Chrome 159 on two cores without a graphics processor. It used [mediabunny](https://www.npmjs.com/package/mediabunny) 1.66.8, all in memory. The picture is a test pattern, which is easy to encode, so real film will take longer. Outputs were checked for tracks, length and that Chrome loads them, and not frame by frame. Memory was not measured.

| Step | Time | Result |
| --- | --- | --- |
| Join HLS with fMP4 segments | 0.2 s | Plays, 60.02 s |
| Join HLS with MPEG-TS segments | 0.2 s | Chrome cannot open it |
| Join the video of a DASH stream | 0.2 s | Plays, without sound |
| Repackage MP4 to MP4, streams copied | 0.2 s | Both tracks |
| Repackage MPEG-TS to MP4, streams copied | 0.3 s | Both tracks |
| Sound only, AAC copied | 0.05 s | 60.0 s, no video |
| Sound only, to Opus | 0.3 s | 60.0 s, no video |
| Convert to VP9 and Opus | 11.7 s | Both tracks |
| Convert to H.264, AAC copied | 5.1 s | Both tracks |

| Candidate | Size, plain and gzip | License |
| --- | --- | --- |
| mediabunny 1.66.8 | 0.77 MB, 0.20 MB | MPL-2.0 |
| hls.js 1.7.5 | 0.62 MB, 0.19 MB | Apache-2.0 |
| dash.js 5.3.0 | 0.83 MB, 0.24 MB | BSD-3-Clause |
| ffmpeg.wasm core 0.13.0 | 34.7 MB, 12.2 MB | GPL-2.0-or-later |

### DLD-009 — Unprotected HLS

| | |
| --- | --- |
| **Recommendation** | **Do not build now.** Keep as Exploratory |
| Scope if approved | A finished playlist (`EXT-X-ENDLIST`) on the page's own site, opened by the user, one rendition, fMP4 with both tracks |
| Excluded | Any `EXT-X-KEY` or `EXT-X-SESSION-KEY`, live playlists, other origins, signed or credentialed addresses, players under EME |
| Evidence | fMP4 joins and plays. MPEG-TS needs repackaging. Separate sound needs DLD-014 |
| Specification | [RFC 8216](https://www.rfc-editor.org/rfc/rfc8216.html). Keys, `EXT-X-MAP`, byte ranges and discontinuities all have to be honoured or refused |
| Resources | The file is held whole. An hour at this bitrate is about 1.4 GB, far beyond the 64 MiB limit, so it needs writing to disk as it goes, resuming and a new budget |
| Security, privacy | Alloy would have to learn playlist addresses. Extensions see them only through network observation or page-world code, and both are ruled out today. Segments usually sit on another origin, which means wider access. Many addresses carry tokens |
| Why not | Nothing in a playlist says whether the user may keep the media. Most sites that use HLS chose it over a file. The store's rule makes that Alloy's problem |
| Needs first | A maintainer decision on authorization, a policy opinion, and DLD-014 |

### DLD-010 — Unprotected DASH

| | |
| --- | --- |
| **Recommendation** | **Do not build now.** Decide after DLD-009, not together with it |
| Scope if approved | A static MPD on the page's own site, one period, numbered or listed segments, one picture and one sound representation |
| Excluded | `ContentProtection`, dynamic manifests, several periods, other origins, signed addresses |
| Evidence | Joining the segments of one representation plays, without sound. DASH keeps sound apart, so every useful result needs DLD-014 |
| Specification | ISO/IEC 23009-1. The manifest is XML with templates, inheritance and timelines, so a larger parser than for HLS |
| Resources | As for HLS, plus two streams to align |
| Security, privacy | As for HLS. The manifest is untrusted XML |
| Why not | More work than HLS, the same authorization problem, and most players use Media Source, where the manifest is not visible to an extension |
| Needs first | DLD-009 approved and shipped, and DLD-014 |

### DLD-011 — Audio-only export

| | |
| --- | --- |
| **Recommendation** | **The best candidate.** Propose for its own milestone, limited to files Alloy may already save |
| Scope if approved | The sound of a direct file that passes every check of ADR-019, copied without re-encoding: AAC to `.m4a`, Opus or Vorbis to `.webm` |
| Excluded | Everything ADR-019 refuses, any re-encoding, and recording from tab capture |
| Evidence | 0.05 s for a minute of film, right length, no video track |
| Specification | ISO BMFF and WebM containers |
| Resources | The present 64 MiB stays. Source and result are held together, so up to twice that |
| Security, privacy | No new access and no new request. A parser for untrusted containers enters the package. It belongs in a worker of an extension page, away from the page and the service worker |
| Needs first | Approval of the dependency and its MPL-2.0 license, or of a small parser of Alloy's own. A decision whether sound without the picture is a use the maintainers want to offer |

### DLD-012 — Format conversion

| | |
| --- | --- |
| **Recommendation** | **Do not build now.** Belongs with the local player (LOC), for files the user owns |
| Scope if approved | Files the user picks from disk, WebM with VP9 and Opus or MP4 with H.264, through WebCodecs |
| Excluded | Anything from a page, HEVC, and ffmpeg.wasm |
| Evidence | 5 to 12 s for a minute of test pattern on two cores. This Chrome encodes Opus, H.264, VP9 and AV1, and not AAC, MP3, FLAC or HEVC. MDN reports [no AAC encoder on desktop Linux in any browser](https://developer.mozilla.org/en-US/docs/Web/API/WebCodecs_API/Codec_selection) |
| Resources | Minutes of full load for ordinary films, heat and battery. It needs progress, cancel, and a page that stays open |
| Security, privacy | Local. The result differs by machine, because encoders do |
| Why not | ffmpeg.wasm adds 34.7 MB and the GPL. WebCodecs gives different answers on different systems. The value is small while Chrome plays both formats |
| Needs first | LOC-001, a license decision, and a tested list of codecs per system |

### DLD-014 — Remuxing

| | |
| --- | --- |
| **Recommendation** | **Feasible, but not alone.** Take it up as the engine of DLD-011, and nothing more until HLS or DASH is approved |
| Scope if approved | Copying compatible streams between MP4 and WebM or into MP4, without re-encoding |
| Excluded | Incompatible streams, which would be a conversion, and protected samples |
| Evidence | 0.2 to 0.3 s a minute of film, both tracks, length within 0.03 s |
| Resources | Bounded by reading and writing, not by the processor. Two copies in memory |
| Security, privacy | As for DLD-011 |
| Why not alone | A direct MP4 or WebM already plays. Repackaging it gives the user nothing they can see |
| Needs first | DLD-011 approved |

## Performance

Read from the processes themselves, six seconds a line, one 640 × 360 video repeating. One core is 100%. `cost.spec.ts` keeps the method. [Commands](../TESTING.md#m6-text-and-queue)

| Situation | Processor | Memory | State writes |
| --- | --- | --- | --- |
| Playing, Settings open | 0% | 44 MB | 2 |
| Subtitles open, no transcript | 0% | 45 MB | 2 |
| 5 segments, following | 0.5% | 47 MB | 2 |
| 3,000 segments, following | 0.5% | 72 MB | 2 |
| 20,000 segments, following | 4.8% | 195 MB | 1 |
| Captions on the video, Settings open | 0.2% | 53 MB | 1 |
| Downloads open, no queue | 0% | 52 MB | 2 |
| One file being read, three waiting | 2.7% | 52 MB | 22 |
| After the queue | 0.3% | 53 MB | 7 |

| | 3,000 segments | 20,000 segments |
| --- | --- | --- |
| Open | 0.23 s | 1.4 s |
| Search with one match, slowest of five | 0.03 s | 0.14 s |
| Search that marks every segment | 0.09 s | 0.28 s |
| Switch to a short track | 0.05 s | 0.12 s |

3,000 segments of two seconds are a film of 100 minutes. The state writes in the first rows are the video starting over, and none come from the transcript.

Two defects showed only at 20,000 segments and are fixed. A search could fail to finish, because React started over with every update from the player. Segments are now drawn in blocks of a hundred, and a search touches only the blocks whose marks change. And closing the list took five seconds: Chrome is slow to remove list items that use `content-visibility`. The rows are blocks now, and it takes 0.12 s.

## Evidence

| Check | Result |
| --- | --- |
| `npm run check` | Passes. 357 unit and integration tests |
| Full browser suite on Linux, Chrome 159 | 169 of 169 passed in one run, 18.7 minutes, on `a523424` |
| After the last source change | It concerns two views reading one track at once. The subtitles, downloads, compatibility and lifecycle files ran again with two new tests, 47 of 47 passed. The suite now has 171 tests, and hosted CI runs them all |

An earlier full run had three failures. Two came from a new button whose name began like the Save button's, and it was renamed. The third was the repeat problem described under [Baseline](#baseline).

| Case of the assignment | Where |
| --- | --- |
| Find, name and choose tracks | `subtitles.spec.ts`, first three tests |
| Transcript, search, seeking, keys | `subtitles.spec.ts`: search, segment |
| Replaced media, stale targets | `subtitles.spec.ts`: a transcript ends with its media |
| WebVTT, SubRip, round trip | `subtitles.spec.ts`: saved files, a file of the user's own. `timedtext.test.ts` |
| Offset, look, full screen | `subtitles.spec.ts`: a shift, Alloy's captions |
| Queue, cancel, failure, restart, stale files | `downloads.spec.ts`: last five before history. `queue.test.ts` |
| Direct-file boundary | `downloads.spec.ts` and `portable.spec.ts`, assertions unchanged |
| Incognito, 200% zoom, update | `compatibility.spec.ts`, `subtitles.spec.ts`, `lifecycle.spec.ts` |
| Widths, themes, accessibility audit | `surfaces.spec.ts`, `subtitles.spec.ts` at 290, 320, 400 and 600 px |

## Limits

- **No real site was tried.** This workspace cannot reach any. Many large sites draw captions themselves, and there Alloy shows no track. How often a real player exposes one is unknown.
- Chrome 116 was not available here, so the minimum version was not run. The code uses nothing newer: the popover API came with Chrome 114. The `minimum` suite now also reads a track and refuses its export in Incognito.
- Windows runs in the `windows` suite, which includes the new tests, and was not run for M6. macOS is untested.
- Nobody has read along with a real film, or used a screen reader.
- Picture-in-Picture shows neither Alloy's captions nor Chrome's.
- If a site draws captions itself, the user has to turn those off in the player. Alloy cannot hide what it cannot see.
- In a live stream, a cue without an end is left out until it has one.
- Closed shadow roots keep caption text from ordinary page scripts. They are no defence against another extension.
- Waiting files are lost when Chrome ends the worker or restarts, by design.

## Owner acceptance

| Try | Expect |
| --- | --- |
| A site you may use whose player has captions through Chrome, for example a lecture page or MDN's video examples | Subtitles lists the tracks. Open one, search a word, press a segment: the video goes there |
| A large video site | Most likely “The browser has no text track for this player”, and no way to save |
| Open a `.srt` of your own on any video, and turn on Show on the video | Your captions, also in full screen. Shift them until they fit, then Reset |
| Look: largest, yellow, no background, on a bright scene | You can read it |
| Save as WebVTT and SubRip, and open both in VLC or another player | The same text at the same times |
| Downloads: press Save all with several of your own videos open, cancel one, close the tab of another | The others arrive. The two say what happened |
| Use the transcript with the keyboard only, then with a screen reader | Every step can be reached and is announced |
| Read the [five decisions](#advanced-processing) | Agree, or say which one should go ahead |

## For the next reviewer

Start at `4edc8e7`. The commits are in reading order: the repeat fix, the floating test, the queue, the text engine, the view, the documents.

| Read | For |
| --- | --- |
| `src/core/timedtext.ts` | The cue model, parsers, writers, search. Pure |
| `src/content/text.ts`, `overlay.ts` | What touches the page |
| `src/background/text.ts` | Who may export |
| `src/background/downloads.ts` | `start`, `advance`, `transfer`, `refresh` |
| `src/ui/components/transcript.tsx` | Blocks, playhead, focus |
| [ADR-035 to ADR-039](../DECISIONS.md#adr-035--the-queue-lives-in-the-workers-memory) | Why |

Worth attacking:

1. A page that changes a track while it is being read, or answers with a different one.
2. A queue that is cancelled, withdrawn and restarted at the same moment.
3. A site that moves its video, or rewrites track modes, while Alloy's captions are shown.
4. Files in the wild: unusual SubRip, very long lines, mixed encodings.
5. Whether `controlslist=nodownload` is the right signal for refusing text.
6. Chrome 116, Windows, macOS and real sites.
