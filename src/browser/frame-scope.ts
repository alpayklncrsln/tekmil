import type { PageTarget } from "./page-target.js";
import { installScriptHelpers } from "./script-helpers.js";

const MAIN_FRAME = "main";
const WORLD_NAME = "tekmil";
const SCRIPT_WORLD_NAME = "tekmil-script";
const MAX_DEPTH = 3;
const MAX_SEARCHED_FRAMES = 20;

type EnteredFrame = { name: string; frameId: string; ownerId: string; parent?: EnteredFrame };

function findFrames(name: string): HTMLIFrameElement[] {
  const wanted = name.toLowerCase();
  const describe = (frame: HTMLIFrameElement) => [frame.name, frame.id, frame.title, frame.getAttribute("aria-label") ?? "", frame.src];
  return [...document.querySelectorAll<HTMLIFrameElement>("iframe,frame")].filter((frame) => describe(frame).some((text) => text.toLowerCase().includes(wanted)));
}

function findShownFrames(): HTMLIFrameElement[] {
  return [...document.querySelectorAll<HTMLIFrameElement>("iframe,frame")].filter((frame) => {
    const { width, height } = frame.getBoundingClientRect();
    return width > 1 && height > 1 && frame.checkVisibility({ visibilityProperty: true });
  });
}

function showPoint(this: HTMLIFrameElement, x: number, y: number): { x: number; y: number } {
  const measure = () => {
    const { left, top } = this.getBoundingClientRect();
    const { paddingLeft, paddingTop } = getComputedStyle(this);
    return { x: left + this.clientLeft + parseFloat(paddingLeft) + x, y: top + this.clientTop + parseFloat(paddingTop) + y };
  };
  const isOutside = () => {
    const point = measure();
    return point.x < 0 || point.y < 0 || point.x >= innerWidth || point.y >= innerHeight;
  };
  if (isOutside()) this.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "instant" });
  if (isOutside()) scrollBy({ left: measure().x - innerWidth / 2, top: measure().y - innerHeight / 2, behavior: "instant" });
  return measure();
}

export class FrameScope {
  private entered?: EnteredFrame;
  private enteredBehindPopups: (EnteredFrame | undefined)[] = [];

  constructor(private target: PageTarget) {
    target.onTabChange((change) => {
      if (change === "opened") this.enteredBehindPopups.push(this.entered);
      this.entered = change === "closed" ? this.enteredBehindPopups.pop() : undefined;
    });
  }

  get name(): string | undefined {
    return this.entered?.name;
  }

  leave(): void {
    this.entered = undefined;
  }

  async enter(name: string): Promise<boolean> {
    if (name === MAIN_FRAME) {
      this.leave();
      return true;
    }
    const found = (this.entered && await this.findDeep(name, this.entered)) ?? await this.findDeep(name);
    if (found) this.entered = found;
    return found !== undefined;
  }

  evaluate(params: object): Promise<any> {
    return this.evaluateIn(this.entered, params);
  }

  async evaluateApart(params: object): Promise<any> {
    const { executionContextId: contextId } = await this.sendTo(this.entered, "Page.createIsolatedWorld", { frameId: this.entered?.frameId ?? this.target.mainFrameId, worldName: SCRIPT_WORLD_NAME });
    await this.sendTo(this.entered, "Runtime.evaluate", { contextId, expression: `(${installScriptHelpers})()` });
    return this.sendTo(this.entered, "Runtime.evaluate", { ...params, contextId });
  }

  send(method: string, params: object): Promise<any> {
    return this.sendTo(this.entered, method, params);
  }

  async toPagePoint(x: number, y: number): Promise<{ x: number; y: number }> {
    let point = { x, y };
    for (let frame = this.entered; frame; frame = frame.parent) {
      const { result } = await this.sendTo(frame.parent, "Runtime.callFunctionOn", { objectId: frame.ownerId, functionDeclaration: String(showPoint), arguments: [{ value: point.x }, { value: point.y }], returnByValue: true });
      point = result.value;
    }
    return point;
  }

  someInner(isMatch: (evaluate: (params: object) => Promise<any>) => Promise<boolean>): Promise<boolean> {
    return this.someWithin(isMatch, this.entered);
  }

  private async someWithin(isMatch: (evaluate: (params: object) => Promise<any>) => Promise<boolean>, parent?: EnteredFrame, depth = 0): Promise<boolean> {
    for (let index = 0; index < MAX_SEARCHED_FRAMES; index++) {
      const child = await this.locate(`(${findShownFrames})()[${index}]`, "", parent);
      if (!child) return false;
      if (await isMatch((params) => this.evaluateIn(child, params)).catch(() => false)) return true;
      if (depth < MAX_DEPTH && await this.someWithin(isMatch, child, depth + 1).catch(() => false)) return true;
    }
    return false;
  }

  private async findDeep(name: string, parent?: EnteredFrame, depth = 0): Promise<EnteredFrame | undefined> {
    const direct = await this.find(name, parent);
    if (direct || depth === MAX_DEPTH) return direct;
    for (let index = 0; index < MAX_SEARCHED_FRAMES; index++) {
      const child = await this.find("", parent, index);
      if (!child) return undefined;
      const inner = await this.findDeep(name, child, depth + 1).catch(() => undefined);
      if (inner) return inner;
    }
    return undefined;
  }

  private find(name: string, parent?: EnteredFrame, index = 0): Promise<EnteredFrame | undefined> {
    return this.locate(`(${findFrames})(${JSON.stringify(name)})[${index}]`, name, parent);
  }

  private async locate(expression: string, name: string, parent?: EnteredFrame): Promise<EnteredFrame | undefined> {
    const { result } = await this.evaluateIn(parent, { expression });
    if (!result.objectId) return undefined;
    const { node } = await this.sendTo(parent, "DOM.describeNode", { objectId: result.objectId });
    return { name, frameId: node.frameId, ownerId: result.objectId, parent };
  }

  private async evaluateIn(frame: EnteredFrame | undefined, params: object): Promise<any> {
    if (!frame || this.target.hasChild(frame.frameId)) return this.sendTo(frame, "Runtime.evaluate", params);
    const { executionContextId } = await this.sendTo(frame, "Page.createIsolatedWorld", { frameId: frame.frameId, worldName: WORLD_NAME });
    return this.sendTo(frame, "Runtime.evaluate", { ...params, contextId: executionContextId });
  }

  private sendTo(frame: EnteredFrame | undefined, method: string, params: object): Promise<any> {
    if (!frame) return this.target.send(method, params);
    return this.target.hasChild(frame.frameId) ? this.target.sendToChild(frame.frameId, method, params) : this.sendTo(frame.parent, method, params);
  }
}
