// Changes how one video looks, through two properties of its own inline style: filter and transform.
//
// Who owns what: the site's own values are read first and stay part of the result, and its inline values are
// put back exactly on reset. If the site writes one of the two while Alloy holds it, the site wins and Alloy
// lets go of both. Nothing else on the page is touched.
import { isPlain, lookStyle, type Look } from '../core/playback.ts';

const PROPERTIES = ['filter', 'transform'] as const;
type Property = (typeof PROPERTIES)[number];

interface Held {
  look: Look;
  /** The site's inline values, to put back. */
  inline: Record<Property, { value: string; priority: string }>;
  /** What the site's own styles come to, to build on. */
  site: Record<Property, string>;
  hadStyle: boolean;
  /** What Alloy wrote, as the browser reads it back. */
  written: Record<Property, string>;
}

export class Pictures {
  private readonly held = new Map<HTMLVideoElement, Held>();
  private readonly styles = new MutationObserver((records) => {
    for (const el of new Set(records.map((r) => r.target)))
      if (el instanceof HTMLVideoElement) this.checkOwner(el);
  });
  // A picture on its side has to fit again when its room changes.
  private readonly sizes = new ResizeObserver((entries) => {
    for (const { target } of entries) if (target instanceof HTMLVideoElement) this.write(target);
  });
  private readonly changed: () => void;
  /** Called when the site took over. */
  constructor(changed: () => void) {
    this.changed = changed;
  }

  get busy(): boolean {
    return this.held.size > 0;
  }

  get(el: HTMLMediaElement): Look | null {
    return (el instanceof HTMLVideoElement && this.held.get(el)?.look) || null;
  }

  set(el: HTMLVideoElement, look: Look): boolean {
    if (isPlain(look)) {
      this.reset(el);
      return true;
    }
    const known = this.held.get(el);
    if (known) known.look = look;
    else {
      const computed = getComputedStyle(el);
      const inline = (p: Property) => ({
        value: el.style.getPropertyValue(p),
        priority: el.style.getPropertyPriority(p),
      });
      this.held.set(el, {
        look,
        inline: { filter: inline('filter'), transform: inline('transform') },
        site: { filter: computed.filter, transform: computed.transform },
        hadStyle: el.hasAttribute('style'),
        written: { filter: '', transform: '' },
      });
      this.styles.observe(el, { attributeFilter: ['style'] });
      this.sizes.observe(el);
    }
    this.write(el);
    const { filter, transform } = lookStyle(look, { filter: 'none', transform: 'none' }, sizeOf(el));
    const computed = getComputedStyle(el);
    // A site can still win, with an animation or a rule of its own. Then this is not a success.
    const shown =
      (filter === null || computed.filter !== 'none') &&
      (transform === null || computed.transform !== 'none');
    if (!shown) this.reset(el);
    return shown;
  }

  reset(el: HTMLVideoElement): void {
    const held = this.held.get(el);
    if (!held) return;
    this.release(el);
    for (const p of PROPERTIES) restore(el, p, held);
    if (!held.hadStyle && el.style.length === 0) el.removeAttribute('style');
  }

  sweep(keep: (el: HTMLMediaElement) => boolean): void {
    for (const el of [...this.held.keys()]) if (!keep(el)) this.reset(el);
  }

  resetAll(): void {
    this.sweep(() => false);
  }

  private write(el: HTMLVideoElement): void {
    const held = this.held.get(el);
    if (!held) return;
    const style = lookStyle(held.look, held.site, sizeOf(el));
    for (const p of PROPERTIES) {
      const value = style[p];
      if (value === null) restore(el, p, held);
      else el.style.setProperty(p, value, 'important');
      held.written[p] = el.style.getPropertyValue(p);
    }
    // These changes are Alloy's own.
    this.styles.takeRecords();
  }

  private checkOwner(el: HTMLVideoElement): void {
    const held = this.held.get(el);
    if (!held) return;
    const taken = PROPERTIES.filter((p) => el.style.getPropertyValue(p) !== held.written[p]);
    if (taken.length === 0) return;
    this.release(el);
    // What the site just wrote is the site's. The other property goes back to what it was.
    for (const p of PROPERTIES) if (!taken.includes(p)) restore(el, p, held);
    this.changed();
  }

  private release(el: HTMLVideoElement): void {
    this.held.delete(el);
    this.sizes.unobserve(el);
    // An observer cannot stop watching a single element.
    this.styles.disconnect();
    for (const other of this.held.keys()) this.styles.observe(other, { attributeFilter: ['style'] });
  }
}

const sizeOf = (el: HTMLVideoElement) => ({ width: el.offsetWidth, height: el.offsetHeight });

function restore(el: HTMLVideoElement, property: Property, held: Held): void {
  const { value, priority } = held.inline[property];
  if (value === '') el.style.removeProperty(property);
  else el.style.setProperty(property, value, priority);
}
