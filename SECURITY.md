# Security

Alloy is in early development and has not been released. Review these requirements before changing permissions or a runtime boundary. The [M2](docs/PRIVACY.md#review-of-the-m2-build), [M3](docs/PRIVACY.md#review-of-the-m3-build), [M4](docs/PRIVACY.md#review-of-the-m4-build), [M5](docs/PRIVACY.md#review-of-the-m5-build) and [M6](docs/PRIVACY.md#review-of-the-m6-build) reviews record how the current build meets them.

## Vulnerability reporting

A private reporting contact remains to be configured. Once a maintainer provides an agreed private channel, include the affected version or commit, impact, concise reproduction details, and sanitized evidence. Keep vulnerability details, credentials, media URLs, personal data, and user content out of public issues and pull requests.

Maintainers should confirm receipt, assess impact, coordinate a fix, and agree disclosure timing with the reporter.

## Engineering requirements

| Boundary | Requirement |
| --- | --- |
| Permissions | Justify extension API and host access per user action. Use narrowly scoped optional grants where viable. Handle denial and revocation. Treat private browsing and local file access as separate scope decisions. |
| Page data | Treat DOM, scripts, metadata, artwork URLs, captions, and downloaded resources as untrusted. Render text safely, validate URL schemes and origins, bound inputs, and tie privileged fetching to the authorized action. Grant privileges and assign trusted identities from verified extension context. |
| Messages | Validate runtime messages and responses. Verify browser-provided sender context, authorize each action, and check the current tab, frame, and document. Keep worker, content, UI, and processing trust boundaries explicit. |
| Page's own world | Scripts there hold no privileges and no secrets. Their only link is a fixed set of DOM events with the page agent, validated as page data. Nothing from there may start capture, a download or an action in another tab. [ADR-018](docs/DECISIONS.md#adr-018--track-buttons-use-the-sites-own-commands-and-are-opt-in) |
| Downloads | Revalidate the selected document and loaded same-origin file on Save. The isolated agent reads it without credentials or redirect following and checks bounded size, MIME, and header. Chrome receives only an approved Blob URL and a sanitized basename. A file that waited passes every check again at its turn, and no stored record starts a transfer. [ADR-019](docs/DECISIONS.md#adr-019--save-direct-files-through-chrome-and-check-what-arrives) |
| Timed text | Cues, labels and subtitle files are page data. Check shape, times and sizes in the worker, and show them only as text. Read a track only when the user opens it, and write no cue of the site's. The worker decides about export and refuses protected, disabled, changed and Incognito text. [ADR-036](docs/DECISIONS.md#adr-036--text-is-read-on-demand-and-kept-nowhere) |
| Packages and settings | Package executable code with the extension and follow extension CSP. Keep secrets out of code, bundles, docs, and logs. Review dependency purpose, versions, provenance, and updates. Validate imported settings as data. |
| Sound | Keep the limiter inside the only path to the output, and refuse to start without it. A processor that fails while playing gives its tabs back to Chrome and is never bypassed. Check every level and filter value against its range in the message contract. Levels sent to views are numbers, never samples, and the channel that carries them accepts no commands. [ADR-022](docs/DECISIONS.md#adr-022--a-limiter-ends-the-graph-and-boosts-bring-their-own-headroom) |
| Media and capture | Minimize sensitive metadata and logs. Restrict stream access, clear transient state on teardown, and constrain downloads and exports to the authorization and protection boundaries in the [privacy specification](docs/PRIVACY.md). |

See the [architecture](docs/ARCHITECTURE.md#runtime) and [M1 permission and security investigation](docs/FEASIBILITY.md#f-mv3--lifecycle-permissions-and-isolation) for validation work.
