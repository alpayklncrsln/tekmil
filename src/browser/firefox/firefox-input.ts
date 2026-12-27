import type { BidiConnection } from "./bidi-connection.js";
import { FirefoxDrag } from "./firefox-drag.js";
import type { FirefoxScripts, PagePoint } from "./firefox-scripts.js";
import type { Commands } from "./firefox-tabs.js";

type MouseEvent = { type: string; x: number; y: number; button?: keyof typeof BUTTONS; modifiers?: number; deltaX?: number; deltaY?: number };
type ButtonBatch = { context: string; events: MouseEvent[]; done: Promise<void> };
type KeyAction = { type: "keyDown" | "keyUp"; value: string };

const BUTTONS = { left: 0, middle: 1, right: 2 } as const;
const MODIFIERS = [[1, "\uE00A"], [2, "\uE009"], [4, "\uE03D"], [8, "\uE008"]] as const;
const FIRST_FUNCTION_KEY = 0xe031;
const NAMED_KEYS: Record<string, string> = {
  Backspace: "\uE003", Tab: "\uE004", Enter: "\uE007", Escape: "\uE00C", PageUp: "\uE00E", PageDown: "\uE00F", End: "\uE010", Home: "\uE011",
  ArrowLeft: "\uE012", ArrowUp: "\uE013", ArrowRight: "\uE014", ArrowDown: "\uE015", Delete: "\uE017",
};
const NO_FILE_DROP = "Firefox cannot drop a file onto the page; use an `upload` step with the page's file field";
const NO_TOUCH = "Firefox cannot imitate touch gestures; use Chrome, Edge or Brave for `swipe` and `pinch`";

const pointer = (actions: object[]): object => ({ type: "pointer", id: "mouse", parameters: { pointerType: "mouse" }, actions });

function toKeyValue(key: string): string {
  const [, number] = /^F(\d{1,2})$/.exec(key) ?? [];
  return NAMED_KEYS[key] ?? (number ? String.fromCharCode(FIRST_FUNCTION_KEY + Number(number) - 1) : key);
}

const holdModifiers = (modifiers = 0, type: KeyAction["type"]): KeyAction[] => MODIFIERS.filter(([bit]) => modifiers & bit).map(([, value]) => ({ type, value }));

export class FirefoxInput {
  private queue: Promise<unknown> = Promise.resolve();
  private keyContext?: string;
  private pressed?: string;
  private waiting?: ButtonBatch;
  private drag: FirefoxDrag;

  constructor(private connection: BidiConnection, private scripts: FirefoxScripts) {
    this.drag = new FirefoxDrag(connection);
  }

  readonly commands: Commands = {
    "Input.dispatchMouseEvent": (params, context) => this.mouse(params, context),
    "Input.dispatchKeyEvent": (params, context) => this.key(params, context),
    "Input.insertText": ({ text }, context) => this.insert(text, context),
    "Input.setInterceptDrags": () => ({}),
    "Input.dispatchDragEvent": () => { throw new Error(NO_FILE_DROP); },
    "Input.dispatchTouchEvent": () => { throw new Error(NO_TOUCH); },
  };

  private enqueue<T>(job: () => Promise<T>): Promise<T> {
    const result = this.queue.then(job);
    this.queue = result.catch(() => {});
    return result;
  }

  private perform(context: string, actions: object[]): Promise<unknown> {
    return this.enqueue(() => this.connection.send("input.performActions", { context, actions }));
  }

  private mouse(event: MouseEvent, context: string): Promise<unknown> {
    if (event.type === "mouseWheel" || event.type === "mouseMoved") return this.enqueue(() => this.move(event, context));
    if (this.waiting?.context === context) this.waiting.events.push(event);
    else {
      const batch: ButtonBatch = { context, events: [event], done: Promise.resolve() };
      this.waiting = batch;
      batch.done = this.enqueue(() => this.pressTogether(batch));
    }
    return this.waiting.done;
  }

  private async findPlace(context: string, { x, y }: MouseEvent): Promise<PagePoint> {
    const place = this.pressed ? await this.scripts.toFramePoint(this.pressed, { context, x, y }) : await this.scripts.findPlace({ context, x, y });
    return { context: place.context, x: Math.round(place.x), y: Math.round(place.y) };
  }

  private async move(event: MouseEvent, context: string): Promise<void> {
    const { context: place, ...point } = await this.findPlace(context, event);
    const action = event.type === "mouseMoved"
      ? pointer([{ type: "pointerMove", ...point }])
      : { type: "wheel", id: "wheel", actions: [{ type: "scroll", ...point, deltaX: Math.round(event.deltaX ?? 0), deltaY: Math.round(event.deltaY ?? 0) }] };
    await this.connection.send("input.performActions", { context: place, actions: [action] });
  }

  private async pressTogether(batch: ButtonBatch): Promise<void> {
    const [first] = batch.events;
    const place = await this.findPlace(batch.context, first);
    const { context } = place;
    if (this.waiting === batch) this.waiting = undefined;
    const presses = batch.events.map(({ type, button = "left" }) => ({ type: type === "mousePressed" ? "pointerDown" : "pointerUp", button: BUTTONS[button] }));
    const isPressed = first.type === "mousePressed";
    const isReleased = batch.events.at(-1)!.type === "mouseReleased";
    this.pressed = isReleased ? undefined : context;
    if (isPressed && !isReleased) await this.drag.watch(context);
    const pauses = (count: number) => Array.from({ length: count }, () => ({ type: "pause" }));
    const held = isPressed ? holdModifiers(first.modifiers, "keyDown") : [];
    const freed = isReleased ? holdModifiers(first.modifiers, "keyUp") : [];
    const keyboard = { type: "key", id: "keyboard", actions: [...held, ...pauses(presses.length), ...freed] };
    await this.connection.send("input.performActions", { context, actions: [...(first.modifiers ? [keyboard] : []), pointer([...pauses(held.length), ...presses])] });
    if (!isPressed && isReleased) await this.drag.complete(place);
  }

  private async key({ type, key, modifiers }: any, context: string): Promise<void> {
    const isRelease = type === "keyUp";
    if (!isRelease || !this.keyContext) this.keyContext = await this.scripts.findFocusedContext(context);
    const value = toKeyValue(key);
    const actions = isRelease
      ? [{ type: "keyUp", value }, ...holdModifiers(modifiers, "keyUp")]
      : [...holdModifiers(modifiers, "keyDown"), { type: "keyDown", value }];
    await this.perform(this.keyContext, [{ type: "key", id: "keyboard", actions }]);
  }

  private async insert(text: string, context: string): Promise<void> {
    await this.queue;
    const focused = await this.scripts.findFocusedContext(context);
    const isInserted = await this.scripts.read(focused, `document.execCommand("insertText", false, ${JSON.stringify(text)})`);
    if (isInserted) return;
    const actions = [...text].flatMap((character) => {
      const value = character === "\n" ? NAMED_KEYS.Enter : character;
      return [{ type: "keyDown", value }, { type: "keyUp", value }];
    });
    await this.perform(focused, [{ type: "key", id: "keyboard", actions }]);
  }
}
