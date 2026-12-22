// Injected on request into the frames the current grant allows. Runs in the isolated world.
// A classic script cannot import modules, so it returns plain facts and
// the caller classifies them with shared/classify.js.
(() => {
  const g = /** @type {any} */ (globalThis);
  if (!g.__alloySpike) {
    /** @type {Map<string, WeakRef<HTMLMediaElement>>} */
    const byId = new Map();
    /** @type {WeakMap<HTMLMediaElement, string>} */
    const ids = new WeakMap();
    let n = 0;

    /** @param {Element} el @returns {ShadowRoot|null} */
    const rootOf = (el) => (el instanceof HTMLElement ? chrome.dom.openOrClosedShadowRoot(el) : null);

    /** @param {ParentNode} root @returns {{el:HTMLMediaElement,where:string}[]} */
    const collect = (root, where = 'document') => {
      /** @type {{el:HTMLMediaElement,where:string}[]} */
      const found = [];
      for (const el of root.querySelectorAll('*')) {
        if (el instanceof HTMLMediaElement) found.push({ el, where });
        const shadow = rootOf(el);
        if (shadow) found.push(...collect(shadow, `${shadow.mode} shadow root`));
      }
      return found;
    };

    /** @param {HTMLMediaElement} el */
    const idOf = (el) => {
      let id = ids.get(el);
      if (!id) {
        id = `m${++n}`;
        ids.set(el, id);
        byId.set(id, new WeakRef(el));
      }
      return id;
    };

    g.__alloySpike = {
      scan: () => ({
        childFrames: collectFrames(document),
        session: navigator.mediaSession?.metadata
          ? { title: navigator.mediaSession.metadata.title, artist: navigator.mediaSession.metadata.artist }
          : null,
        media: collect(document).map(({ el, where }) => ({
          mediaId: idOf(el),
          tag: el.localName,
          label: el.id || null,
          where,
          paused: el.paused,
          ended: el.ended,
          muted: el.muted,
          volume: el.volume,
          rate: el.playbackRate,
          time: el.currentTime,
          textTracks: el.textTracks.length,
          facts: {
            hasSource: Boolean(el.currentSrc || el.srcObject),
            errorCode: el.error?.code ?? null,
            readyState: el.readyState,
            duration: Number.isFinite(el.duration) ? el.duration : null,
            seekableEnd: el.seekable.length ? finiteOr0(el.seekable.end(el.seekable.length - 1)) : 0,
          },
        })),
      }),
      /** @param {string} id @param {string} action @param {number|null} value */
      command: async (id, action, value) => {
        const el = byId.get(id)?.deref();
        if (!el || !el.isConnected) return { ok: false, error: 'Stale target' };
        try {
          if (action === 'play') await el.play();
          else if (action === 'pause') el.pause();
          else if (value === null) return { ok: false, error: 'Missing value' };
          else if (action === 'rate') el.playbackRate = value;
          else if (action === 'volume') el.volume = value;
          else if (action === 'seek') {
            const done = new Promise((r) => el.addEventListener('seeked', r, { once: true }));
            el.currentTime = value;
            await Promise.race([done, new Promise((r) => setTimeout(r, 2000))]);
          }
          return { ok: true, paused: el.paused, time: el.currentTime, rate: el.playbackRate, volume: el.volume };
        } catch (e) {
          return { ok: false, error: String(e) };
        }
      },
    };

    /** @param {number} x */
    function finiteOr0(x) { return Number.isFinite(x) ? x : 0; }
    /** @param {ParentNode} root @returns {number} */
    function collectFrames(root) {
      let count = 0;
      for (const el of root.querySelectorAll('*')) {
        if (el instanceof HTMLIFrameElement) count++;
        const shadow = rootOf(el);
        if (shadow) count += collectFrames(shadow);
      }
      return count;
    }
  }
  return g.__alloySpike.scan();
})();
