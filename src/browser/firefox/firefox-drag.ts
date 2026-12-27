import type { BidiConnection } from "./bidi-connection.js";
import type { PagePoint } from "./firefox-scripts.js";

type DragState = { source?: EventTarget; data: [string, string][]; isDropped: boolean; listeners: AbortController };

const SANDBOX = "tekmil-drag";

function watchDrag(): void {
  const store = globalThis as { tekmilDrag?: DragState };
  store.tekmilDrag?.listeners.abort();
  const state: DragState = { data: [], isDropped: false, listeners: new AbortController() };
  store.tekmilDrag = state;
  const { signal } = state.listeners;
  addEventListener("dragstart", (event) => {
    const { dataTransfer, defaultPrevented } = event;
    if (defaultPrevented || !dataTransfer) return;
    state.source = event.composedPath()[0];
    state.data = [...dataTransfer.types].map((type) => [type, dataTransfer.getData(type)]);
  }, { signal });
  addEventListener("drop", () => { state.isDropped = true; }, { signal, capture: true });
}

function completeDrag(x: number, y: number): void {
  const { source, data, isDropped, listeners } = (globalThis as { tekmilDrag?: DragState }).tekmilDrag ?? {};
  listeners?.abort();
  if (!source || isDropped) return;
  const dataTransfer = new DataTransfer();
  data!.forEach(([type, value]) => dataTransfer.setData(type, value));
  const tell = (target: EventTarget, type: string) => target.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y, dataTransfer }));
  const target = document.elementFromPoint(x, y);
  if (target && !tell(target, "dragover")) tell(target, "drop");
  tell(source, "dragend");
}

export class FirefoxDrag {
  constructor(private connection: BidiConnection) {}

  watch(context: string): Promise<unknown> {
    return this.run(context, `(${watchDrag})()`);
  }

  complete({ context, x, y }: PagePoint): Promise<unknown> {
    return this.run(context, `(${completeDrag})(${x}, ${y})`);
  }

  private run(context: string, expression: string): Promise<unknown> {
    return this.connection.send("script.evaluate", { expression, target: { context, sandbox: SANDBOX }, awaitPromise: false }).catch(() => undefined);
  }
}
