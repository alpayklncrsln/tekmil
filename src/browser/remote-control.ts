import type { PageTarget } from "./page-target.js";

const KEY_CODES = {
  Backspace: 8,
  Tab: 9,
  Enter: 13,
  Escape: 27,
  PageUp: 33,
  PageDown: 34,
  End: 35,
  Home: 36,
  ArrowLeft: 37,
  ArrowUp: 38,
  ArrowRight: 39,
  ArrowDown: 40,
  Delete: 46,
} as const;

export type RemoteKey = keyof typeof KEY_CODES;

export const REMOTE_KEYS = Object.keys(KEY_CODES) as [RemoteKey, ...RemoteKey[]];

export type RemotePoint = { x: number; y: number };

export type RemoteInput =
  | { click: RemotePoint }
  | { scroll: RemotePoint & { deltaY: number } }
  | { text: string }
  | { key: RemoteKey }
  | { back: true };

export type Frame = { image: string; url: string };

const RESPONSE_TIMEOUT_MS = 2_000;
const BLANK_PAGE = "about:blank";

export class RemoteControl {
  constructor(private target: PageTarget, private frameQuality: number) {}

  async capture(): Promise<Frame | undefined> {
    const url = await this.evaluate("location.href");
    if (url === BLANK_PAGE) return undefined;
    const { data } = await this.target.send("Page.captureScreenshot", { format: "jpeg", quality: this.frameQuality }, RESPONSE_TIMEOUT_MS);
    return { image: data, url };
  }

  async apply(input: RemoteInput): Promise<void> {
    if ("click" in input) {
      const { x, y } = await this.toPixels(input.click);
      await this.click(x, y);
    } else if ("scroll" in input) {
      const point = await this.toPixels(input.scroll);
      await this.target.send("Input.dispatchMouseEvent", { type: "mouseWheel", ...point, deltaX: 0, deltaY: input.scroll.deltaY });
    } else if ("text" in input) {
      await this.insertText(input.text);
    } else if ("key" in input) {
      await this.pressKey(input.key);
    } else {
      await this.evaluate("history.back()");
    }
  }

  async click(x: number, y: number): Promise<void> {
    const press = { x, y, button: "left", clickCount: 1 };
    await this.target.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
    await this.target.send("Input.dispatchMouseEvent", { type: "mousePressed", ...press });
    await this.target.send("Input.dispatchMouseEvent", { type: "mouseReleased", ...press });
  }

  insertText(text: string): Promise<void> {
    return this.target.send("Input.insertText", { text });
  }

  async pressKey(key: RemoteKey): Promise<void> {
    const stroke = { key, code: key, windowsVirtualKeyCode: KEY_CODES[key], ...(key === "Enter" && { text: "\r" }) };
    await this.target.send("Input.dispatchKeyEvent", { type: "keyDown", ...stroke });
    await this.target.send("Input.dispatchKeyEvent", { type: "keyUp", ...stroke });
  }

  private async toPixels({ x, y }: RemotePoint): Promise<RemotePoint> {
    const { width, height } = await this.evaluate("({ width: innerWidth, height: innerHeight })");
    return { x: x * width, y: y * height };
  }

  private async evaluate(expression: string): Promise<any> {
    const { result } = await this.target.send("Runtime.evaluate", { expression, returnByValue: true }, RESPONSE_TIMEOUT_MS);
    return result.value;
  }
}
