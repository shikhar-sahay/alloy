# Engineering privacy specification

These are intended engineering requirements. A published legal privacy policy and Chrome Web Store disclosures are M9 deliverables.

## Defaults and control

- Process media and store preferences locally by default. Telemetry and historical activity collection default to off. Avoid tracking unrelated browsing activity.
- Request permissions in context, explain purpose and scope before the request, and show the result and how to revoke access. Keep local file access user-initiated and work with the selected files.
- Capture tab audio only after explicit activation. Show the captured source and a stop action. Release streams on stop or teardown, disclose interruptions, and restore ordinary output. Capture is intended for live processing. Recording and upload would require separate approval.
- User preferences remain inspectable, editable, exportable, and resettable. Offer individual resets, a full reset, and data clearing with understandable scope.

## Data handling and retention

| Data | Intended treatment |
| --- | --- |
| Live media state and capture streams | Keep transient in the relevant runtime context. Reconcile or clear on navigation, closure, revocation, and runtime restarts. Avoid retaining raw audio. |
| Preferences and profiles | Store the minimum local fields required. Limit site identifiers to the scope needed. Evaluate optional preference sync separately, with explicit opt-in and clear data scope. |
| Pins, bookmarks, notes and local tracks | Treat titles, URLs, artwork, notes, files, captions, and transcripts as sensitive. Store only fields required for a user action. Make user-saved library items deletable and clearly identify what persists. |
| Recent media, playback history and activity summaries | Live data is transient. Durable history and derived statistics require explicit opt-in, disclosed retention, bounded collection, and user deletion. Clearing history must also clear derived records. |
| Download-manager history and diagnostics | Opt-in, as [ADR-020](DECISIONS.md#adr-020--the-list-of-saved-files-is-kept-only-on-request) defines. Keep the minimum necessary to support user actions. Prefer local sanitized diagnostics and avoid logging full URLs or credentials. Distinguish Alloy records from Chrome download history and files on disk. |

Finalize schema, retention periods and migration behavior before enabling durable collection. Deletion must reach copies and aggregates Alloy owns. Explain what clearing data affects, including exported copies or data held by Chrome. Export and import are user-directed and schema-validated.

## External services and authorization

Use no external backend by default. Any proposed remote processing, sync, telemetry, or transcription needs a concrete requirement, human approval, data-flow review, and updated disclosures before use. Avoid unnecessary requests for artwork and metadata. Keep sensitive media URLs, credentials, and metadata out of external requests and diagnostics unless specifically required, authorized, and reviewed.

Support downloads, subtitle exports, and transcript exports only for accessible media the user is authorized to save or export. Exclude DRM, paywall, authentication and other access-restriction circumvention. Treat direct files, segmented streams, and conversion as separate review decisions.

## Permissions in the extension

| Permission | Used for | When |
| --- | --- | --- |
| `activeTab` | See and control the tab where the user opens Alloy | Until that tab goes to another site |
| `scripting` | Run the page agent where access exists | On demand, and on granted sites |
| `tabCapture` | Take over a tab's sound for volume control | Only after the user turns it on in that tab |
| `offscreen` | Hold the audio, or a file being saved, while no Alloy window is open | While at least one tab is captured or a file is being saved |
| `storage` | Settings, what the user asked Alloy to keep, and the current list of media | Always |
| `sidePanel` | Show the side panel | Always |
| Site access (`http://*/*`, `https://*/*`) | Find and control players in other tabs | **Optional.** Requested by the user with a stated reason, for one site or all, and removable in Settings |

| `downloads` | Save a file the user chose, and follow that download | **Optional.** Requested in Downloads with a stated reason, and removable in Settings |

Alloy does not ask for `tabs`, `history`, `cookies` or `webRequest`. Without site access Chrome hides the address and title of other tabs. Alloy then knows only that a tab is making sound.

## Review of the M2 build

Reviewed on 2026-12-22 against this specification and [SECURITY.md](../SECURITY.md).

| Question | Finding |
| --- | --- |
| What is stored for good? | Five settings. `tests/integration/worker.test.ts` checks that nothing about pages reaches local storage. |
| What is stored for the session? | Titles, artists, sites and artwork addresses of tabs with media, in memory-backed session storage. Tabs without media are dropped. Content scripts cannot read it. |
| Is audio recorded? | No. Samples pass from the stream to the output. No recorder or analyser exists in the code. |
| Can data leave the browser? | Extension pages use `connect-src 'none'`. Artwork is on by default for new or unset preferences. The extension only assigns HTTPS image URLs initially on the media site and omits the referrer. Image requests disclose normal connection data to the site and Chrome handles redirects. Turn artwork off in Settings to suppress these requests. There is no telemetry. |
| Is capture visible and explicit? | It needs a user action in the tab. It is shown in both surfaces, by a badge on the toolbar icon, and by Chrome's own tab indicator. |
| Does capture follow the user to another site? | No. It stops, restores the tab and says why. The new site can pass through for the moment Chrome takes to report the move. |
| Can a web page command Alloy? | No page is given a channel. Page agents may send only `agent.report`, which is validated, size-limited and attributed by Chrome. No extension file is exposed to pages. |
| Is page text safe to show? | It is stripped of control and direction-changing characters, limited in length and rendered as text. A title containing HTML is part of the test fixtures. |
| Are there logs? | None in the production code. The linter forbids `console`. |
| Remote code? | None. All code is in the package, and `script-src` is `'self'`. |

**Remaining risks** A compromised page process on a granted site could send false reports about its own frame, such as a wrong title. It could not reach other tabs or start capture. If a user allows Alloy in Incognito, those titles are also held in session storage until Chrome closes. A published privacy policy is still an M9 deliverable.

The [artwork decision](DECISIONS.md#adr-016--eligible-artwork-is-on-by-default) preserves every saved v1 artwork preference, including the ambiguous old default of false. The artwork change adds no production permission, image service, persistent media records, or capture behavior.

## Review of the M3 build

Reviewed on 2026-12-24.

| Question | Finding |
| --- | --- |
| What can the download permission reach? | Chrome gives an extension with it the whole download list. Alloy looks up only IDs from its own receipts and checks extension and start identity. It ignores unrelated download events. |
| What is kept about a saved file? | During the session: name, format, sizes, times, result, the site and player it came from. If the user turns on "Keep this list": name, format, size, times, result and Chrome's number, in local storage, for 30 days and 100 entries at most. Never the address. |
| Why keep it at all? | So the user can find a file or see how it ended after closing Chrome. It is off by default. |
| What does deletion do? | Removing entries, turning the list off and resetting settings delete Alloy's copy at once. Files and Chrome's list stay. |
| What happens after a restart or update? | Without the setting the list is gone. Alloy reconciles retained records with matching Chrome receipts. An interrupted read or missing receipt remains unknown. |
| Does saving reveal anything? | The isolated agent requests the selected resource without cookies, browser-managed credentials or a referrer. It stops before following redirects. The resource host sees the request and normal network metadata. A cross-origin request includes the page's origin for CORS, and is allowed only for the loaded anonymous direct source with no query or fragment. Chrome saves a temporary copy. |
| Incognito? | Refused, because Chrome would record the file in the ordinary profile. |
| What does the track script change? | It is off by default. It replaces one function in the page, which the page could notice. It sends nothing anywhere. |

The originating site can respond through its own service worker and can encode tokens in an otherwise ordinary address. Alloy never stores the source URL. Filenames can contain sensitive details from a title or user input. Chrome maintains its own records, which can include the origin in the Blob address.

## Review of the M4 build

Reviewed on 2026-12-25.

| Question | Finding |
| --- | --- |
| Is audio recorded now that it is measured? | No. The audio thread reports the highest sample, the amounts turned down and a loudness estimate. The analyser reports forty numbers. No sample leaves the audio page, and no recorder exists in the code. |
| Where do the measurements go? | To an open Alloy view in the same browser, over a channel that only pages of the extension can join. Each reading replaces the one before. Nothing is stored. Without a visible view, nothing is measured. |
| What is new in permanent storage? | Profiles: a name the user typed and ten numbers. Sites the user pressed Remember for: the origin, a volume and sound settings. No titles, addresses, times or visits. |
| Can a site be remembered by accident? | No. There is one button for it, in the open Sound section of a managed tab. It is refused in Incognito, and also by the worker. The M4 build could miss that when it had no record of the tab. Since M4-02 the worker asks Chrome before writing, and refuses unless the tab exists, says it is not Incognito and shows the same site. |
| Does a remembered site start anything? | No. Its settings apply when the user turns on volume control there. |
| How is it removed? | Forget on each site, Delete on each profile. Resetting settings forgets all sites and keeps profiles, and says so. |
| What is in an exported file? | Names and tone values of the user's profiles. No sites. The browser saves it through an ordinary page download, without the downloads permission. |
| Can an imported file do harm? | It is limited to 64 KB, parsed as data and checked field by field. Values out of range are left out and counted. |
| New permissions? | None. |

M4-02 added time marks for the steps of a start. They exist only in unpacked development installs, hold step names and times, stay in memory and are cleared by the next start. Views now sign their meter requests with a random name that lives as long as the view.

Output device selection was left out because Chrome lists devices only to extensions with microphone permission. [ADR-026](DECISIONS.md#adr-026--no-output-device-selector-for-now)

## Review of the M5 build

Reviewed on 2026-12-26.

| Question | Finding |
| --- | --- |
| What is new in permanent storage? | Bookmarks and remembered playback, in one versioned record. Up to eight speeds and a switch for playback keys join the settings. |
| What is in a bookmark? | The reviewed web origin and path, page title, media kind, timestamp, length and time saved. Alloy removes credentials, queries and fragments. A path or title can still contain private information. Older records are migrated to this address policy. |
| What is left out of the address? | All query parameters, fragments and embedded URL credentials. A private identifier in a path can remain. The save review shows the retained address. |
| What is in remembered playback? | The origin of the site, a speed, a pitch setting and the picture values. No titles, pages, times or visits. |
| Can either be written by accident? | No. Each needs its own press. The worker reads the player and asks Chrome for the page at that moment, and refuses if the page changed in between. |
| Is this a history? | No. Nothing is recorded by playing, seeking or visiting. Positions are not remembered on their own. |
| How long is it kept? | Until the user deletes it: 200 bookmarks and 100 sites at most. A full list refuses and never drops an old entry. Deletion is immediate. Reset forgets the sites and keeps bookmarks, and says so. |
| Incognito? | Bookmark and remembered playback writes are refused. Remembered speed and picture profiles apply only in ordinary top-level documents. |
| What can a site notice? | Its video's inline style, speed and position, as with any change. A site could tell that something changed the picture. |
| What does opening a bookmark do? | It opens the kept address in a tab, like a link the user presses. Alloy can seek the original live media instance when it can verify it. Otherwise it opens the saved web address and asks you to select a player before seeking. |
| Does the floating window leave traces? | Chrome lists extension windows in its history. The window's title is always “Alloy controls”, and its address holds a tab number that means nothing after Chrome closes. |
| New permissions? External requests? | None, and none. |

## Review of the M6 build

Reviewed on 2026-12-27.

| Question | Finding |
| --- | --- |
| What is new in permanent storage? | How captions look: a size, a color, a background and a place. Nothing about any media. |
| Is caption or transcript text stored? | No. It is read when the user opens a track, goes to the view that asked, and is gone when that closes. A file the user opens stays in the page agent's memory while the player holds the same media. |
| What is in the session state? | For each track its kind, language, label, whether it shows and how many entries it has. For Alloy's captions the track number, offset and look. |
| Does opening a track cause a request? | Chrome loads the page's own caption file, as it would if the user turned captions on. Alloy requests nothing itself and does not try again another way when Chrome refuses. |
| What does an exported file contain? | The text, the page's title, the track's name and language, and a shift if there is one. No address. The browser saves it as an ordinary page download, without the downloads permission. |
| Incognito? | Reading along works. Saving is refused by the worker. |
| Is searching private? | Search runs in the open view. The words are not stored or sent. |
| What can a site notice? | A track that is switched on for a moment, its captions being hidden, and an element of Alloy's. The text inside is in a closed shadow root. |
| What does the queue keep? | Waiting files are in the worker's memory and the session list. They never reach the disk, also with “Keep this list” on. |
| New permissions? External requests? | None, and none. |

## Review of the M6.5 build

Reviewed on 2026-12-28.

| Question | Finding |
| --- | --- |
| What is new in permanent storage? | Where the speed control sits, how it looks, its step and its keys. A remembered site can hold a level above 100% and the lift of a preset. Nothing about any media. |
| Are files kept? | Only while they are being saved, in the extension's private file system on this computer. No site can see it. The file is deleted when the download ends, fails or is cancelled. After a crash it is deleted at the next start of Chrome or the next save. |
| What does Detected know, and from where? | What the players on open pages report: titles, lengths, formats, sizes of the picture, the page's label for a version, and the names of text tracks. It is in the session state, as before, without any address. No network traffic is watched. |
| Does listing something cause a request? | No. “Look up size and frame rate” asks the site for the size, without cookies or a referrer. A still is taken from the player's picture in the page, goes to the open view and is kept nowhere. Not from Incognito. |
| What does Chrome's download list show? | An address of Alloy's in place of the site's Blob address. |
| Is a file of the user's own sent anywhere? | No. Its sound is taken out in the open view. |
| What can a site notice? | New: an element called `alloy-speed` near each video, on by default wherever Alloy may already run. A site can tell from it that Alloy is installed. While the site's player is in full screen, the element is inside that player. What is in it cannot be read. The switch is in Settings. |
| Are keys recorded? | No. The page agent looks at a key press, compares it with four keys, and forgets it. It does not look while the user types. |
| What may a page agent send? | Reports, one of four corners, and the pieces of a file the worker asked that document for. |
| New permissions? External services? | None, and none. |

**Remaining risk** A compromised page process on an allowed site could answer a save the user asked for with other bytes of the same format. That was so before. It cannot start a save, choose the name, or send a file nobody asked for.

## Release review

For each feature that collects, stores, or exports data, verify the user action or opt-in, the fields retained, who can access them, and what happens after revocation or deletion. Link the verification to the feature record and security review. [Feature catalogue](FEATURES.md) · [Security requirements](../SECURITY.md)

Before distribution reconcile the listing, privacy disclosures, permission justifications, data use, retention/deletion behavior, and published privacy policy with release behavior. Review applicable requirements against the [Chrome Web Store Program Policies](https://developer.chrome.com/docs/webstore/program-policies/policies).
