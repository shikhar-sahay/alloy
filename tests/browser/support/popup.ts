import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { expect } from '@playwright/test';

export const DEBUG_PORT = 9444;

interface Reply {
  id?: number;
  result?: unknown;
  error?: { message: string };
}

/**
 * The real toolbar popup. Playwright does not expose popup windows, so this speaks to it directly.
 * Clicks and keys are browser input events, not scripted DOM calls.
 */
export class Popup {
  private nextId = 1;
  private readonly waiting = new Map<number, (reply: Reply) => void>();
  private readonly socket: WebSocket;
  private constructor(socket: WebSocket) {
    this.socket = socket;
    socket.onmessage = ({ data }) => {
      const reply = JSON.parse(String(data)) as Reply;
      if (reply.id !== undefined) this.waiting.get(reply.id)?.(reply);
    };
    socket.onclose = () => {
      for (const done of this.waiting.values()) done({ error: { message: 'The popup closed' } });
    };
  }

  static async find(url: string): Promise<Popup> {
    const popup = await Popup.connect(url);
    await expect.poll(() => popup.text()).toMatch(/Reset|Go to tab|No media found/);
    return popup;
  }

  /** Any other page of the extension that Playwright does not show, such as the docked side panel. */
  static at(url: string): Promise<Popup> {
    return Popup.connect(url);
  }

  private static async connect(url: string): Promise<Popup> {
    let address = '';
    await expect
      .poll(async () => {
        const list = (await (await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/list`)).json()) as {
          url: string;
          webSocketDebuggerUrl: string;
        }[];
        address = list.find((t) => t.url.split('?')[0] === url)?.webSocketDebuggerUrl ?? '';
        return address;
      })
      .not.toBe('');
    const socket = new WebSocket(address);
    await new Promise((resolve, reject) => {
      socket.onopen = resolve;
      socket.onerror = () => reject(new Error('Cannot reach the page'));
    });
    return new Popup(socket);
  }

  /** Runs an expression in a page of the extension that Playwright does not show, such as the audio page. */
  static async inside<T>(url: string, expression: string): Promise<T> {
    const page = await Popup.connect(url);
    const value = await page.evaluate<T>(expression);
    page.socket.close();
    return value;
  }

  private async send(method: string, params: object = {}): Promise<unknown> {
    const id = this.nextId++;
    const reply = await new Promise<Reply>((resolve) => {
      this.waiting.set(id, resolve);
      this.socket.send(JSON.stringify({ id, method, params }));
    });
    this.waiting.delete(id);
    if (reply.error) throw new Error(reply.error.message);
    return reply.result;
  }

  async evaluate<T>(expression: string): Promise<T> {
    const r = (await this.send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
    })) as {
      result: { value: T };
      exceptionDetails?: { text: string };
    };
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.text);
    return r.result.value;
  }

  text(): Promise<string> {
    return this.evaluate<string>('document.body.innerText');
  }

  /** Finds a control by its accessible name, either its label or its text. */
  private find(name: string): string {
    return `[...document.querySelectorAll('button, input, select')].find((e) => (e.ariaLabel ?? e.textContent) === ${JSON.stringify(name)})`;
  }

  async click(name: string): Promise<void> {
    const locate = `(() => { const e = ${this.find(name)}; e?.scrollIntoView({ block: 'center' }); const r = e?.getBoundingClientRect(); return r ? { x: r.x + r.width / 2, y: r.y + r.height / 2 } : null; })()`;
    const where = () => this.evaluate<{ x: number; y: number } | null>(locate);
    await expect.poll(where, { message: `"${name}" in the popup` }).not.toBeNull();
    const mouse = { ...(await where()), button: 'left', clickCount: 1 };
    await this.send('Input.dispatchMouseEvent', { type: 'mousePressed', ...mouse });
    await this.send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...mouse }).catch(() => undefined);
  }

  /** Moves a fader with the keyboard: End, then one arrow key press per percent. */
  async setVolume(name: string, percent: number): Promise<void> {
    await expect
      .poll(() => this.evaluate<boolean>(`Boolean(${this.find(name)} && !${this.find(name)}.disabled)`))
      .toBe(true);
    await this.evaluate(`${this.find(name)}.focus()`);
    await this.key('End', 35);
    // The level control ends at 600%, which is 200 steps up.
    for (let p = 200; p > percent; p--) await this.key('ArrowLeft', 37);
  }

  private async key(key: string, code: number): Promise<void> {
    for (const type of ['keyDown', 'keyUp']) {
      await this.send('Input.dispatchKeyEvent', { type, key, code: key, windowsVirtualKeyCode: code });
    }
  }

  async screenshot(path: string): Promise<void> {
    const { data } = (await this.send('Page.captureScreenshot')) as { data: string };
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, Buffer.from(data, 'base64'));
  }

  async close(): Promise<void> {
    await this.evaluate('window.close()').catch(() => undefined);
    this.socket.close();
  }
}
