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
| Download-manager history and diagnostics | Keep the minimum necessary to support user actions. Prefer local sanitized diagnostics and avoid logging full URLs or credentials. Distinguish Alloy records from Chrome download history and files on disk. |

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
| `offscreen` | Hold the audio while no Alloy window is open | While at least one tab is captured |
| `storage` | Settings, and the current list of media | Always |
| `sidePanel` | Show the side panel | Always |
| Site access (`http://*/*`, `https://*/*`) | Find and control players in other tabs | **Optional.** Requested by the user with a stated reason, for one site or all, and removable in Settings |

Alloy does not ask for `tabs`, `history`, `cookies`, `webRequest` or `downloads`. Without site access Chrome hides the address and title of other tabs. Alloy then knows only that a tab is making sound.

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

## Release review

For each feature that collects, stores, or exports data, verify the user action or opt-in, the fields retained, who can access them, and what happens after revocation or deletion. Link the verification to the feature record and security review. [Feature catalogue](FEATURES.md) · [Security requirements](../SECURITY.md)

Before distribution reconcile the listing, privacy disclosures, permission justifications, data use, retention/deletion behavior, and published privacy policy with release behavior. Review applicable requirements against the [Chrome Web Store Program Policies](https://developer.chrome.com/docs/webstore/program-policies/policies).
