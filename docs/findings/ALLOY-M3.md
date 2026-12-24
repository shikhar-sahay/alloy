# ALLOY-M3 findings

This is the original M3 evidence. The [M3-02 audit](ALLOY-M3-02.md) records the current credentialless save path, tighter reconciliation, and additional validation.

Work started from `442a6d7` on 2026-12-24. The baseline passed `npm run check` with 77 unit and integration tests, and 35 browser tests.

**Environment** Chrome for Testing 159.0.8154.112 on Linux, a virtual screen and a virtual speaker, Node 22, new profiles, owned fixtures on two loopback sites. Nothing here was checked on Windows, macOS, a physical device, Chrome 116 or a public site.

## Media Centre

| Question | Result |
| --- | --- |
| Do group actions reach several players, tabs and windows? | Yes. Three players in two tabs and two windows were paused, resumed and paused again. Both surfaces followed. |
| Is a failure reported as one? | Yes. A player that starts itself again 30 ms after a pause is named, and the rest count as paused. A target from before a player was replaced is refused, and the new player keeps playing. |
| Does undoing a group mute spare earlier mutes? | Yes, by state and by recorded sound, with a captured tab in the group, after a page reload, after volume control ended and after the worker stopped. |
| Can one click start several tabs? | Yes, for the muted fixtures. Sites that demand a click on their own page refuse, and the refusal is reported. |

### Previous and next

The Media Session interface offers `setActionHandler` and nothing that lists handlers, and extensions have no API to press a media key. The remaining route is to note handlers in the page's own world as they are registered, which needs a script there before the page runs. [ADR-018](../DECISIONS.md#adr-018--track-buttons-use-the-sites-own-commands-and-are-opt-in) has the security review.

A fixture queue moved forward and back, also when the site opened a new page for each item. A second press in quick succession first failed, because the site had just replaced the player and the command was bound to it. Track commands are now bound to the document. A site that ignores the command is reported after 3 s. **Gap** no real site was tried, so MED-011 stays Implemented.

## Direct downloads

Observed in Chrome before the design was fixed:

| Observation | Consequence |
| --- | --- |
| A download started by an extension sends the site's cookies, `SameSite=Strict` ones included, and no referrer | Only addresses the player loaded, or the page listed for it on the same sites, are ever requested |
| Chrome follows a redirect to another host and reports the final address as soon as the download starts | Checked at once, and cancelled when it leaves the sites involved |
| A page of HTML at a `.mp4` address is saved as `.html` and reported as complete | The type is compared with the promise, and a finished wrong file is removed |
| A 404 first looks like a running `text/plain` download | Alloy waits until Chrome has named the file before it objects |
| Chrome refuses names such as `CON.mp4`, `x?.mp4`, `.x.mp4` and `~x.mp4`. Without a UTF-8 locale it refuses every non-ASCII name | Names are cleaned first, then a plain version is tried, then `Video` |
| `chrome.downloads` appears in the running worker when the permission is granted | No restart is needed. The listener is added then and at every later start |
| A connection that breaks is retried five times, then reported as `SERVER_CONTENT_LENGTH_MISMATCH` | Shown as a lost connection, not as a missing file |

| Check | Result |
| --- | --- |
| Integrity | MP4 and WebM fixtures saved by Chrome have the same SHA-256 as the originals, also after a pause, a slow transfer, a same-site redirect and a stopped worker |
| Real permission prompt | Escape, Deny and Allow answered with key presses. Declining changes nothing. Allowing adds `downloads` alone. After revoking, Chrome grants it again without asking |
| Duplicates | Three clicks in one task start one download |
| Refusals | Redirect to another site, wrong type, 404, 403 and a breaking connection leave no file and are never shown as saved |
| Ineligible | Media Source, blob and camera-style streams, a player with media keys, signed links, `controlslist="nodownload"`, a mislabelled type and audio each show their own reason |
| History | Off by default. On, it survives a real browser restart. An unfinished download is not called saved. Clearing left the file and Chrome's record in place |

**Policy** `downloads` is not among the [permissions Chrome excludes from optional use](https://developer.chrome.com/docs/extensions/reference/api/permissions). Store policy forbids helping people to get around access limits or to download copyrighted media [without authorization](https://developer.chrome.com/docs/webstore/program-policies/malicious-and-prohibited). The direct-file scope and its refusals follow from that. A listing still needs its own review in M9.

## Lifecycle

A newer version was put in place and loaded by Chrome while a tab was captured. Version 1 settings were migrated, the tab returned to its normal level, capture did not restart, and pages that were already open could be controlled at once. Chrome reloads an unpacked extension only in Developer mode.

## Audio regression

`src/offscreen` and `src/background/capture.ts` are unchanged. All capture tests pass with the same tolerances. One run measured 72 ms of added delay, 120–150 ms of silence at the start and 0–40 ms at the stop.

## Hosted run

The [first hosted run](https://github.com/shikhar-sahay/alloy/actions/runs/51433538802) of `129329e` passed 64 of 67 browser tests. One failure was a product flaw: with the runner's wider system font, four navigation tabs overflowed a 290 px panel. The row now wraps, and a test widens the text on purpose. The other two were test faults. One clicked Save before the worker had reported the permission. The other drove the Save As dialog by a fixed wait and the Return key, which left the dialog open on the runner although Escape closed it. It now waits for the window and also uses the button's own shortcut.

## Open

- Real sites for group playback, track buttons and saving. Saving on Windows and macOS.
- Chrome 116. The test browser could not be downloaded in this environment. The build targets 116 and uses no API newer than that by its documentation, which is not a test.
- A file behind a login that the user is signed in to looks like any other direct file. Alloy cannot tell the user's rights, and says so.
- Group records end with an extension update, so tabs muted by a group are then unmuted one by one.
