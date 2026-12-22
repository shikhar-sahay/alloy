# Provisional architecture

This proposal describes candidate Chrome Manifest V3 boundaries. [ALLOY-M1-01](findings/ALLOY-M1-01.md) supplies the first browser evidence and M2 uses it to select the engineering foundation. See the [decision record](DECISIONS.md) for the status of each choice.

## Runtime boundaries

```mermaid
flowchart TD
  Page["Web page and media elements"] -->|Untrusted observations| Content["Content scripts"]
  UI["Popup, side panel, and settings"] <-->|Commands and snapshots| Worker["Service worker coordinator"]
  Content <-->|Validated messages| Worker
  Worker <-->|Settings and recovery data| Store["Local extension storage"]
  Worker <--> Chrome["Chrome APIs and lifecycle"]
  Worker <-->|Capture commands and status| Audio["Candidate offscreen audio context"]
  Chrome -->|Explicitly activated stream| Audio
  Audio -->|Managed output| Output["Audio device"]
```

All arrows show proposed flows. Page and media data are untrusted. Verify browser-provided sender identity and document scope before crossing into privileged coordination. OS routing and source capability remain outside the extension's control.

## Module responsibilities

| Module or context | Proposed responsibility |
| --- | --- |
| Background service worker | Register lifecycle listeners, authorize and route commands, reconcile registries, coordinate permissions and capture, and hand off eligible downloads. |
| Content and media | Discover permitted media elements, observe relevant DOM changes, report state and capability, and execute scoped page-level commands. |
| Audio | Own captured streams, processing graphs, route state, and teardown independent of UI. Evaluate an offscreen document as the runtime and Web Audio as the processing model. |
| Video and floating player | Apply supported element controls and reversible display changes. Prefer native Picture-in-Picture and evaluate Document Picture-in-Picture separately. |
| Downloads, subtitles, transcripts | Validate action scope and eligible inputs. Use separate direct-file, segmented-stream, and text-track paths with appropriate policies and resource bounds. |
| Library, settings and automation | Own their respective persistent schemas, preference intent, session records and rule definitions. Schedule bounded actions and track reversible mutations. |
| Popup and side panel | Present authoritative snapshots and per-action outcomes. Surface capability, scope, denial, errors, and capture state. |
| Shared | Define typed contracts, runtime validation, sanitized error codes, capability models, and test seams. |

## State and messaging

- Content scripts own ephemeral handles to elements. Use a candidate tab/frame/document/element identity, invalidated on navigation, document replacement, or removal. Reconcile media-source snapshots after reconnect. Never assume an old tab ID or URL identifies the same media.
- The coordinator owns the registry and command routing. Rebuild transient state from eligible live contexts when waking. Store only the minimum reconciliation information needed to distinguish live, stale, and interrupted actions.
- The audio context owns live streams and graphs. The worker and UI observe confirmed state. A durable preference may describe intended processing but cannot grant or restart capture.
- Local storage holds preferences and user-requested library data with versioned schemas. Evaluate extension session storage for temporary state and IndexedDB only when justified. Limit content-script access to protected state. Plan migrations, bounds, user resets and deletion before collecting activity data.
- Use typed requests and explicit outcomes with version, request identity, and target scope. Validate payload and sender at each trust boundary. Check permissions and target revision when executing. Design mutations for retries, stale messages, partial failure, duplicate events, and concurrent start/stop. UI surfaces refresh from confirmed outcomes.

## Evidence from M1

These constraints were observed in Chrome 159 on Linux and should shape M2 contracts. [Findings](findings/ALLOY-M1-01.md) hold the method and limits.

- **Stream ownership** The worker stops after about 30 s while the offscreen document keeps processing. The audio document is the only owner of live state. The worker mirrors it in session storage and reconciles on every wake.
- **One audio document** An extension gets a single offscreen document, so all tabs share one document and one `AudioContext`, with a gain node per tab. Create it with the `USER_MEDIA` reason.
- **Activation** Each tab needs its own user invocation, and host access does not replace it. The mixer covers activated tabs, never all tabs.
- **Fail toward sound** A captured tab is silent until it is routed. On any failure after acquisition, stop the tracks first. Chrome then restores ordinary output.
- **Mute** Native tab mute has no effect on a captured tab. See [ADR-010](DECISIONS.md#adr-010--mute-captured-tabs-in-the-audio-graph).
- **Navigation** Chrome keeps capture and gain across reload and cross-origin navigation. Alloy must stop on a change of origin, which it can detect with `activeTab` alone because the tab URL becomes unreadable. See [ADR-012](DECISIONS.md#adr-012--capture-across-navigation).
- **Serialization** Run start, stop and document teardown through one queue.
- **Target identity** Tab, `documentId` and element id reject commands aimed at a page or element that has been replaced.
- **Confirm results** Some commands fail silently, such as seeking a live stream. Report the state read back, not the request.
- **Extension crash** Ordinary audio returns but the extension stays dead until the user reloads it. It cannot report this itself.

## Media paths and lifecycle

Start with accessible HTML media and update the registry as media appears, changes, or is removed. Evaluate same-origin and permitted cross-origin frames, shadow-root visibility, SPA transitions, and multiple elements. Distinguish discovered sources from individually controllable capabilities and known unsupported representations. Evaluate site metadata and Media Session without assuming extension-wide access. Justify site adapters with a reproducible compatibility gap and maintenance owner.

Distinguish element-level volume, native tab mute, and explicit tab capture. The candidate capture path is user invocation, browser grant, stream acquisition, processing graph and audible routing, then idempotent cleanup. Validate independent routing, simultaneous capture, navigation, tab closure, permission revocation, service-worker suspension, and offscreen document loss or idle timeout. Confirm ordinary playback restoration and avoid doubled or silent output. Measure latency, CPU, memory, clipping, and transition artifacts. Evaluate output-device selection subject to Chrome and OS limits.

The service worker may sleep. Install listeners at startup, handle interrupted operations explicitly, and reconcile on wake. Avoid tying processing to popup lifetime. Distinguish ineligible, denied, stale, unavailable, and interrupted states. If an action fails, preserve recoverable state and communicate the next action or safe fallback. Multi-source actions return scoped outcomes.

## Permissions and testing

Evaluate per-action API permissions, temporary active-tab access, and optional host grants. Prefer isolated content scripts, packaged code, and minimal exposed resources. Validate all messages, metadata, URLs, and imports. Keep local-first operation with no backend or telemetry by default. See the [security policy](../SECURITY.md) and [privacy specification](PRIVACY.md).

Test modules with deterministic inputs, integration tests at message and storage boundaries, and browser tests on controlled media. Include lifecycle restarts, permission denial, audio restoration, and compatible Chrome/OS combinations. See the [testing strategy](TESTING.md).

## Foundations to validate

Strict TypeScript is the engineering requirement. React and Vite are initial build/UI candidates. Chrome Extension APIs, content scripts, Chrome storage, and native Picture-in-Picture are platform candidates. Tab Capture, offscreen documents and Web Audio are candidates for independent mixing. Evaluate Vitest and Playwright or another browser harness before selecting tools and a minimum Chrome version.

| Decision area | Evidence to collect |
| --- | --- |
| Permissions and recovery | [F-MV3](FEASIBILITY.md#f-mv3--lifecycle-permissions-and-isolation) covers grant scope, isolation, worker lifecycle, and reconciliation. |
| Managed audio | [F-AUD](FEASIBILITY.md#f-aud--cross-tab-control-capture-and-routing) covers activation, playback restoration, concurrent graph limits, routing, and performance. |
| Playback and floating controls | [F-DISC](FEASIBILITY.md#f-disc--media-discovery-and-identity), [F-PLAY](FEASIBILITY.md#f-play--playback-capabilities), and [F-PIP](FEASIBILITY.md#f-pip--native-and-document-picture-in-picture) cover target identity, frame coverage, controls, and surface-specific activation. |
| Downloads and tracks | [F-DLD](FEASIBILITY.md#f-dld--direct-resource-downloads), [F-SUB](FEASIBILITY.md#f-sub--accessible-text-tracks), and [F-SEG](FEASIBILITY.md#f-seg--segmented-streams-remuxing-and-conversion) cover accessible, authorized inputs and separate processing and packaging constraints. |

A possible implementation layout is `src/` with `background/`, `content/`, `media/`, `audio/`, `video/`, `downloads/`, `subtitles/`, `transcripts/`, `library/`, `automation/`, `popup/`, `sidepanel/`, `settings/`, and `shared/`, alongside `tests/`. Create directories as their responsibilities are implemented.
