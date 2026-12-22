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

## Release review

For each feature that collects, stores, or exports data, verify the user action or opt-in, the fields retained, who can access them, and what happens after revocation or deletion. Link the verification to the feature record and security review. [Feature catalogue](FEATURES.md) · [Security requirements](../SECURITY.md)

Before distribution reconcile the listing, privacy disclosures, permission justifications, data use, retention/deletion behavior, and published privacy policy with release behavior. Review applicable requirements against the [Chrome Web Store Program Policies](https://developer.chrome.com/docs/webstore/program-policies/policies).
