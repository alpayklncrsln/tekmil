import { sleep } from "../shared/time.js";
import { parseKeyStroke, type NamedKey } from "./keyboard.js";
import type { PageTarget } from "./page-target.js";

export type RemotePoint = { x: number; y: number };

export type RemoteInput =
  | { click: RemotePoint }
  | { scroll: RemotePoint & { deltaY: number } }
  | { text: string }
  | { key: NamedKey }
  | { back: true };

export const MODIFIER_KEYS = ["Alt", "Control", "Meta", "Shift"] as const;

export type ClickOptions = { button?: "left" | "right" | "middle"; double?: boolean; keys?: readonly (typeof MODIFIER_KEYS)[number][] };

export type Frame = { image: string; url: string };

const DRAG_MOVES = 8;
const DRAG_MOVE_MS = 15;
const RESPONSE_TIMEOUT_MS = 2_000;
const BLANK_PAGE = "about:blank";

export class RemoteControl {
  onBack?: () => Promise<void>;

  constructor(private target: PageTarget, private frameQuality: number) {}

  async capture(timeoutMs = RESPONSE_TIMEOUT_MS): Promise<Frame | undefined> {
    const url = await this.evaluate("location.href", timeoutMs);
    if (url === BLANK_PAGE) return undefined;
    const { data } = await this.target.send("Page.captureScreenshot", { format: "jpeg", quality: this.frameQuality }, timeoutMs);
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
      await this.onBack?.();
      await this.evaluate("history.back()");
    }
  }

  moveTo(x: number, y: number): Promise<void> {
    return this.target.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
  }

  async drag(from: RemotePoint, to: RemotePoint): Promise<void> {
    let data: object | undefined;
    const ignore = this.target.on("Input.dragIntercepted", (event) => { data = event.data; });
    const mouse = (type: string, point: RemotePoint) => this.target.send("Input.dispatchMouseEvent", { type, ...point, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1 });
    await this.target.send("Input.setInterceptDrags", { enabled: true });
    try {
      await this.moveTo(from.x, from.y);
      await mouse("mousePressed", from);
      for (let move = 1; move <= DRAG_MOVES; move++) {
        const progress = move / DRAG_MOVES;
        await mouse("mouseMoved", { x: from.x + (to.x - from.x) * progress, y: from.y + (to.y - from.y) * progress });
        await sleep(DRAG_MOVE_MS);
      }
      if (data) {
        for (const type of ["dragEnter", "dragOver", "drop"]) await this.target.send("Input.dispatchDragEvent", { type, ...to, data });
      }
      await mouse("mouseReleased", to);
    } finally {
      ignore();
      await this.target.send("Input.setInterceptDrags", { enabled: false });
    }
  }

  async click(x: number, y: number, { button = "left", double = false, keys = [] }: ClickOptions = {}): Promise<void> {
    const modifiers = keys.reduce((sum, key) => sum | (1 << MODIFIER_KEYS.indexOf(key)), 0);
    await this.moveTo(x, y);
    const events = (double ? [1, 2] : [1]).flatMap((clickCount) => ["mousePressed", "mouseReleased"].map((type) => ({ type, x, y, button, clickCount, modifiers })));
    await Promise.all(events.map((event) => this.target.send("Input.dispatchMouseEvent", event)));
  }

  async typeKeys(text: string): Promise<void> {
    for (const character of text) {
      const key = character === "\n" ? { key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r" } : { key: character, text: character };
      await this.target.send("Input.dispatchKeyEvent", { type: "keyDown", ...key });
      await this.target.send("Input.dispatchKeyEvent", { type: "keyUp", key: key.key });
    }
  }

  async dropFile(file: string, point: RemotePoint): Promise<void> {
    const data = { items: [], files: [file], dragOperationsMask: 1 };
    for (const type of ["dragEnter", "dragOver", "drop"]) await this.target.send("Input.dispatchDragEvent", { type, ...point, data });
  }

  insertText(text: string): Promise<void> {
    return this.target.send("Input.insertText", { text });
  }

  async pressKey(combination: string, whileDown = async () => {}): Promise<void> {
    const stroke = parseKeyStroke(combination);
    if (!stroke) throw new Error(`Unknown key "${combination}"`);
    const { text, ...released } = stroke;
    await this.target.send("Input.dispatchKeyEvent", { type: text === undefined ? "rawKeyDown" : "keyDown", ...stroke });
    try {
      await whileDown();
    } finally {
      await this.target.send("Input.dispatchKeyEvent", { type: "keyUp", ...released });
    }
  }

  private async toPixels({ x, y }: RemotePoint): Promise<RemotePoint> {
    const { width, height } = await this.evaluate("({ width: innerWidth, height: innerHeight })");
    return { x: x * width, y: y * height };
  }

  private async evaluate(expression: string, timeoutMs = RESPONSE_TIMEOUT_MS): Promise<any> {
    const { result } = await this.target.send("Runtime.evaluate", { expression, returnByValue: true }, timeoutMs);
    return result.value;
  }
}
