# Reusing Alloy's playback infrastructure in M6

The transcript of [ALLOY-M6](findings/ALLOY-M6.md#transcript) is the first client of this contract. It holds for later ones as well.

## Addressing a player

Use the existing `MediaTarget` from `listSources(state)` or a current frame observation. It carries a Chrome tab ID, a Chrome document ID and an opaque media-instance ID. The registry assigns frame IDs from Chrome results. The agent rotates its media-instance ID when the element, source, stream, document address or load changes. An in-page application can change a logical item while exposing none of these signals. A page URL, duration or title is a candidate hint only.

Keep a target with a cue or transcript while it is bound to that live source. Treat an old target as stale. A durable record cannot reconstruct a `MediaTarget`. Ask for explicit selection when reliable evidence is absent. Do not persist raw media URLs, derived fingerprints or source tokens.

## Timestamp navigation

The worker accepts the validated `media.command` request from an Alloy view.

```ts
await send('media.command', {
  target: player.target,
  action: 'seek-exact',
  value: cueStartSeconds,
});
```

In the worker use `tabs.navigate(target, seconds, beforeDispatch?)`. It samples the exact current player, requires a finite timestamp in a currently seekable range, and uses document-scoped delivery. The page agent rechecks the media instance and the range and confirms seek completion within Alloy's seek tolerance. The ordinary scrubber uses `seek`, which may clamp to a nearby reachable position. Use `seek-exact` for timestamps that must be refused when unreachable. `src/content/seek.ts` waits up to five seconds for an exact seek to settle. A return value in `currentTime` alone does not establish completion while the browser is still seeking. If Alloy returns `seek-failed`, observe the current player state before offering another action. The browser may still finish the earlier seek.

A newer navigation request for the same tab supersedes work waiting on the previous one. Callers with multi-step discovery should also keep an operation token and have `beforeDispatch` return a synchronous check after asynchronous revalidation. The registry invokes that check immediately before issuing the command. A command already dispatched cannot be undone by cancellation. Handle `cancelled`, `stale-target` and `seek-failed` through the existing structured error contract. Read availability from `player.can` and preserve permission and activation explanations. The frame-step result separately distinguishes exact evidence from an approximate step.

## Data and trust boundaries

The worker owns durable writes. Sample the live player and ask Chrome for the live tab before persisting. Treat Incognito, revoked access and stale documents as reasons to stop a write. Bookmarks keep a reviewed origin and path, title, timestamp and limited descriptive fields. Paths and titles can remain sensitive. Bookmark identity evidence and selection operations are held in worker memory and require a new selection after loss of that evidence. Remembered playback profiles apply only to eligible top-level documents in ordinary windows.

Authorized direct-file saving still requires explicit initiation, optional permissions, eligible unprotected content, credentialless staging, manual redirect refusal, validation, a bounded transfer and local Blob handoff. M6 must preserve this boundary.

## Regression tests

Use the native playback fixture and `tests/browser/support/film.ts` for observed time, frame and replacement assertions. Use `tests/integration/playback.test.ts` for delayed worker responses. `tests/browser/compatibility.spec.ts` exercises exact navigation from a synthetic future caller, including rejection after source replacement, plus native PiP and real Incognito. Keep Chrome 116 as the manifest minimum and test actual minimum-version paths before advertising support.
