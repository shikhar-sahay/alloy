// Changes how one video looks, through two properties of its own inline style: filter and transform.
//
// Who owns what: the site's own values are read first and stay part of the result, and its inline values are
// put back exactly on reset. If the site writes one of the two while Alloy holds it, the site wins and Alloy
// lets go of both. Nothing else on the page is touched.
import { isPlain, lookStyle, type Look } from '../core/playback.ts';

const PROPERTIES = ['filter', 'transform'] as const;
type Property = (typeof PROPERTIES)[number];
type Inline = { value: string; priority: string };
const inline = (el: HTMLVideoElement, p: Property): Inline => ({
  value: el.style.getPropertyValue(p),
  priority: el.style.getPropertyPriority(p),
});
function owns(el: HTMLVideoElement, p: Property, held: Held): boolean {
  const now = inline(el, p);
  return now.value === held.written[p].value && now.priority === held.written[p].priority;
}

interface Held {
  look: Look;
  /** The site's inline values, to put back. */
  inline: Record<Property, { value: string; priority: string }>;
  /** What the site's own styles come to, to build on. */
  site: Record<Property, string>;
  hadStyle: boolean;
  /** What Alloy wrote, as the browser reads it back. */
  written: Record<Property, Inline>;
}

export class Pictures {
  private readonly held = new Map<HTMLVideoElement, Held>();
  private readonly styles = new MutationObserver((records) => {
    const restyled = new Set(
      records.filter((record) => record.attributeName === 'class').map((record) => record.target),
    );
    for (const el of new Set(records.map((r) => r.target))) {
      if (!(el instanceof HTMLVideoElement)) continue;
      if (restyled.has(el)) this.rebase(el);
      else this.checkOwner(el);
    }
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
      const original = { filter: inline(el, 'filter'), transform: inline(el, 'transform') };
      this.held.set(el, {
        look,
        inline: original,
        site: { filter: computed.filter, transform: computed.transform },
        hadStyle: el.hasAttribute('style'),
        written: { ...original },
      });
      this.styles.observe(el, { attributeFilter: ['style', 'class'] });
      this.sizes.observe(el);
    }
    const shown = this.writeAndVerify(el);
    if (!shown) this.reset(el);
    return shown;
  }

  reset(el: HTMLVideoElement): void {
    const held = this.held.get(el);
    if (!held) return;
    this.release(el);
    for (const p of PROPERTIES) if (owns(el, p, held)) restore(el, p, held);
    if (!held.hadStyle && el.style.length === 0) el.removeAttribute('style');
  }

  sweep(keep: (el: HTMLMediaElement) => boolean): void {
    for (const el of [...this.held.keys()]) if (!keep(el)) this.reset(el);
  }

  resetAll(): void {
    this.sweep(() => false);
  }

  private rebase(el: HTMLVideoElement): void {
    this.checkOwner(el);
    const held = this.held.get(el);
    if (!held) return;
    for (const property of PROPERTIES) {
      restore(el, property, held);
      held.written[property] = inline(el, property);
    }
    const computed = getComputedStyle(el);
    held.site = { filter: computed.filter, transform: computed.transform };
    if (!this.writeAndVerify(el)) {
      this.reset(el);
      this.changed();
    }
  }

  private writeAndVerify(el: HTMLVideoElement): boolean {
    const expected = this.write(el);
    if (!expected) return false;
    const computed = getComputedStyle(el);
    return (
      (expected.filter === null || canonicalFilter(expected.filter) === canonicalFilter(computed.filter)) &&
      (expected.transform === null || sameTransform(expected.transform, computed.transform))
    );
  }

  private write(el: HTMLVideoElement): ReturnType<typeof lookStyle> | null {
    this.checkOwner(el);
    const held = this.held.get(el);
    if (!held) return null;
    const style = lookStyle(held.look, held.site, sizeOf(el));
    for (const p of PROPERTIES) {
      const value = style[p];
      if (value === null) restore(el, p, held);
      else el.style.setProperty(p, value, 'important');
      held.written[p] = inline(el, p);
    }
    return style;
  }

  private checkOwner(el: HTMLVideoElement): void {
    const held = this.held.get(el);
    if (!held) return;
    const taken = PROPERTIES.filter((p) => !owns(el, p, held));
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
    const pending = this.styles.takeRecords();
    this.styles.disconnect();
    for (const other of this.held.keys()) this.styles.observe(other, { attributeFilter: ['style', 'class'] });
    for (const { target } of pending) if (target instanceof HTMLVideoElement) this.checkOwner(target);
  }
}

const sizeOf = (el: HTMLVideoElement) => ({ width: el.offsetWidth, height: el.offsetHeight });

function restore(el: HTMLVideoElement, property: Property, held: Held): void {
  const { value, priority } = held.inline[property];
  if (value === '') el.style.removeProperty(property);
  else el.style.setProperty(property, value, priority);
}

const canonicalFilter = (value: string): string => value.replace(/\s+/g, '');

function sameTransform(expected: string, actual: string): boolean {
  try {
    const a = new DOMMatrix(expected).toFloat64Array();
    const b = new DOMMatrix(actual === 'none' ? '' : actual).toFloat64Array();
    return a.every((value, i) => Math.abs(value - (b[i] ?? Infinity)) < 0.0001);
  } catch {
    return false;
  }
}
