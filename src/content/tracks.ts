// Runs in the page's own world, only on sites the user allowed and only while "Previous and next" is on.
// Chrome offers no way to ask which track commands a site registered, so this notes them as they are
// registered. It holds no privileges and has no channel to the extension. It answers three DOM events, and
// the most any of them can do is run a function the page itself gave to Chrome. See ADR-018.
import { TRACK_EVENTS } from '../core/tracks.ts';

const handlers = new Map<string, MediaSessionActionHandler>();
const flags = () => `${handlers.has('previoustrack') ? 'p' : ''}${handlers.has('nexttrack') ? 'n' : ''}`;
const tell = () => void document.dispatchEvent(new CustomEvent(TRACK_EVENTS.tell, { detail: flags() }));

// eslint-disable-next-line @typescript-eslint/unbound-method -- it is called with the page's session below
const register = MediaSession.prototype.setActionHandler;
MediaSession.prototype.setActionHandler = function setActionHandler(
  this: MediaSession,
  ...args: Parameters<typeof register>
) {
  // Chrome goes first, so a bad call fails exactly as it would without Alloy.
  register.apply(this, args);
  const [action, handler] = args;
  if (action !== 'previoustrack' && action !== 'nexttrack') return;
  if (handler) handlers.set(action, handler);
  else handlers.delete(action);
  tell();
};

document.addEventListener(TRACK_EVENTS.ask, tell);
document.addEventListener(TRACK_EVENTS.run, (event) => {
  const action: unknown = event instanceof CustomEvent ? event.detail : null;
  if (action === 'previoustrack' || action === 'nexttrack') handlers.get(action)?.({ action });
});
