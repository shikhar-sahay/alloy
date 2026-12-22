# Security

Alloy is in early development and has not been released. Review these requirements before changing permissions or a runtime boundary. The [M2 review](docs/PRIVACY.md#review-of-the-m2-build) records how the current build meets them.

## Vulnerability reporting

A private reporting contact remains to be configured. Once a maintainer provides an agreed private channel, include the affected version or commit, impact, concise reproduction details, and sanitized evidence. Keep vulnerability details, credentials, media URLs, personal data, and user content out of public issues and pull requests.

Maintainers should confirm receipt, assess impact, coordinate a fix, and agree disclosure timing with the reporter.

## Engineering requirements

| Boundary | Requirement |
| --- | --- |
| Permissions | Justify extension API and host access per user action. Use narrowly scoped optional grants where viable. Handle denial and revocation. Treat private browsing and local file access as separate scope decisions. |
| Page data | Treat DOM, scripts, metadata, artwork URLs, captions, and downloaded resources as untrusted. Render text safely, validate URL schemes and origins, bound inputs, and tie privileged fetching to the authorized action. Grant privileges and assign trusted identities from verified extension context. |
| Messages | Validate runtime messages and responses. Verify browser-provided sender context, authorize each action, and check the current tab, frame, and document. Keep worker, content, UI, and processing trust boundaries explicit. |
| Packages and settings | Package executable code with the extension and follow extension CSP. Keep secrets out of code, bundles, docs, and logs. Review dependency purpose, versions, provenance, and updates. Validate imported settings as data. |
| Media and capture | Minimize sensitive metadata and logs. Restrict stream access, clear transient state on teardown, and constrain downloads and exports to the authorization and protection boundaries in the [privacy specification](docs/PRIVACY.md). |

See the [architecture](docs/ARCHITECTURE.md#runtime-boundaries) and [M1 permission and security investigation](docs/FEASIBILITY.md#f-mv3--lifecycle-permissions-and-isolation) for validation work.
