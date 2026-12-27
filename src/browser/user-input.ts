import type { PageTarget } from "./page-target.js";

const BINDING = "tekmilUserInput";
const WORLD_NAME = "tekmil-user-input";

export type UserInputListener = (changesPage: boolean) => void;

type ReceivedInput = { at: number; changesPage: boolean };

function reportInput(binding: string): void {
  const EDITING_SHORTCUTS = ["v", "x", "z", "y"];
  const MODIFIERS = ["Alt", "AltGraph", "Control", "Meta", "Shift", "CapsLock"];
  const report = (changesPage: boolean) => (globalThis as any)[binding]?.(JSON.stringify({ at: Date.now(), changesPage }));
  const changesPage = ({ key, ctrlKey, metaKey, altKey }: KeyboardEvent) =>
    !MODIFIERS.includes(key) && (!(ctrlKey || metaKey || altKey) || (key.length === 1 && ctrlKey === altKey) || EDITING_SHORTCUTS.includes(key.toLowerCase()));
  addEventListener("pointerdown", (event) => { if (event.isTrusted) report(true); }, { capture: true, passive: true });
  addEventListener("keydown", (event) => { if (event.isTrusted && changesPage(event)) report(true); }, { capture: true, passive: true });
  addEventListener("wheel", (event) => { if (event.isTrusted) report(false); }, { capture: true, passive: true });
}

export async function watchUserInput(target: PageTarget, listener: UserInputListener): Promise<void> {
  target.onEveryTab("Runtime.bindingCalled", ({ name, payload }) => {
    if (name !== BINDING) return;
    const { at, changesPage }: ReceivedInput = JSON.parse(payload);
    if (!target.wasSendingInput(at)) listener(changesPage);
  });
  await target.send("Runtime.addBinding", { name: BINDING, executionContextName: WORLD_NAME });
  await target.send("Page.addScriptToEvaluateOnNewDocument", { source: `(${reportInput})(${JSON.stringify(BINDING)})`, worldName: WORLD_NAME, runImmediately: true });
}
