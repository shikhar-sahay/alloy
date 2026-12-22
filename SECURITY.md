# Security

Alloy is in product planning. Review security and privacy requirements before selecting permissions or implementing a runtime boundary.

## Vulnerability reporting

A private reporting contact remains to be configured. Once a maintainer provides an agreed private channel, send an affected version or commit, impact, concise reproduction details, and sanitized evidence there. Keep vulnerability details, credentials, media URLs, personal data, and user content out of public issues and pull requests. Maintainers should confirm receipt, assess impact, coordinate a fix, and agree disclosure timing with the reporter.

## Engineering requirements

- Justify extension API and host permissions per user action. Use narrowly scoped optional access where viable and account for denial and revocation. Treat private browsing and local file access as separate scope decisions.
- Treat page DOM, scripts, metadata, artwork URLs, captions, and downloaded resources as untrusted. Render text safely, validate URL schemes and origins, bound input sizes, and keep privileged fetching tied to a specific authorized action. Page content cannot grant privileges or set trusted source identities.
- Validate runtime messages and responses. Verify browser-provided sender context, authorize each action, and check the current tab, frame, and document scope. Keep workers, content scripts, extension UI, and processing contexts on explicit trust boundaries.
- Package executable code with the extension, follow the extension CSP, and keep embedded secrets out of source, bundles, documentation, and logs. Review dependency purpose, versions, provenance and updates. Treat imported settings as data and validate their schema.
- Minimize sensitive metadata and logs. Restrict access to capture streams and clear transient state on teardown. Keep downloads and exports within the authorization and protection boundaries in the [privacy specification](docs/PRIVACY.md).

See the [architecture](docs/ARCHITECTURE.md) and [M1 permission and security investigations](docs/FEASIBILITY.md) for validation work.
