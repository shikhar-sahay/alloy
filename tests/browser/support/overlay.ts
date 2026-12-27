// Looks into what Alloy draws on a page. It is in a closed shadow tree, which page scripts and Playwright cannot
// enter, so this asks the debugger where things are and then uses the real mouse.
import type { CDPSession, Page } from '@playwright/test';
import { expect } from '@playwright/test';

interface DomNode {
  backendNodeId: number;
  localName: string;
  nodeType: number;
  nodeValue: string;
  attributes?: string[];
  children?: DomNode[];
  shadowRoots?: DomNode[];
  contentDocument?: DomNode;
}
export interface Part {
  id: number;
  name: string;
  text: string;
  attribute: (name: string) => string | null;
}

const below = (n: DomNode): DomNode[] => [
  ...(n.children ?? []),
  ...(n.shadowRoots ?? []),
  ...(n.contentDocument ? [n.contentDocument] : []),
];
const all = (n: DomNode): DomNode[] => [n, ...below(n).flatMap(all)];
const words = (n: DomNode): string => (n.nodeType === 3 ? n.nodeValue : below(n).map(words).join(''));
const part = (n: DomNode): Part => {
  const attribute = (name: string) => {
    const at = n.attributes?.findIndex((a, i) => i % 2 === 0 && a === name) ?? -1;
    return at < 0 ? null : (n.attributes?.[at + 1] ?? '');
  };
  return { id: n.backendNodeId, name: n.localName, text: words(n), attribute };
};

async function withSession<T>(page: Page, job: (cdp: CDPSession) => Promise<T>): Promise<T> {
  const cdp = await page.context().newCDPSession(page);
  try {
    return await job(cdp);
  } finally {
    await cdp.detach();
  }
}

/** Everything inside each of Alloy's elements with this tag. */
export const parts = (page: Page, tag: string): Promise<Part[][]> =>
  withSession(page, async (cdp) => {
    const { root } = (await cdp.send('DOM.getDocument', { depth: -1, pierce: true })) as { root: DomNode };
    return all(root)
      .filter((n) => n.localName === tag)
      .map((n) => all(n).map(part));
  });

const SPEED = 'alloy-speed';
/** What the numbers on the videos say, in the order they were put there. */
export const speeds = async (page: Page) =>
  (await parts(page, SPEED)).map((p) => p.find((x) => x.attribute('class') === 'badge')?.text);

export async function find(page: Page, label: string | RegExp, nth = 0): Promise<Part> {
  const matches = (x: Part) => {
    const own = x.attribute('aria-label') ?? '';
    return typeof label === 'string' ? own === label : label.test(own);
  };
  await expect.poll(async () => (await parts(page, SPEED))[nth]?.some(matches)).toBe(true);
  const found = (await parts(page, SPEED))[nth]?.find(matches);
  if (!found) throw new Error(`No ${String(label)}`);
  return found;
}

/** The middle of a part in the window, or null if it is not drawn. */
export const middle = (page: Page, id: number): Promise<{ x: number; y: number } | null> =>
  withSession(page, async (cdp) => {
    await cdp.send('DOM.getDocument', { depth: 0 });
    const box = await cdp.send('DOM.getBoxModel', { backendNodeId: id }).catch(() => null);
    const b = box?.model.border;
    return b ? { x: ((b[0] ?? 0) + (b[4] ?? 0)) / 2, y: ((b[1] ?? 0) + (b[5] ?? 0)) / 2 } : null;
  });

export async function press(page: Page, label: string | RegExp, nth = 0): Promise<void> {
  const at = await middle(page, (await find(page, label, nth)).id);
  if (!at) throw new Error(`${String(label)} is not drawn`);
  await page.mouse.click(at.x, at.y);
}
