globalThis.tekmilPage ??= (() => {
  const handles = new Map();
  const names = new WeakMap();
  const KEYS = {
    "\uE003": "Backspace", "\uE004": "Tab", "\uE007": "Enter", "\uE008": "Shift", "\uE009": "Control", "\uE00A": "Alt", "\uE00C": "Escape", "\uE00E": "PageUp", "\uE00F": "PageDown",
    "\uE010": "End", "\uE011": "Home", "\uE012": "ArrowLeft", "\uE013": "ArrowUp", "\uE014": "ArrowRight", "\uE015": "ArrowDown", "\uE017": "Delete", "\uE03D": "Meta",
  };
  const FIRST_FUNCTION_KEY = 0xe031;
  const DOUBLE_CLICK_MS = 500;
  const FOCUSABLE = 'a[href], button, input:not([type="hidden"]), select, textarea, summary, iframe, [tabindex], [contenteditable=""], [contenteditable="true"]';
  const TEXT_FIELD = /^(?:text|search|url|tel|email|password|number|date|time|datetime-local|month|week)$/;
  const SPECIAL_NUMBERS = [NaN, Infinity, -Infinity, -0];
  const sent = new WeakSet();
  const held = new Set();
  let tabName = "";
  const mouse = { x: 0, y: 0, buttons: 0, over: null, down: null, clicks: 0, clickedAt: 0, clickedOn: null, drag: null, source: null };

  function toRemote(value, depth = 0) {
    if (value === undefined || value === null) return { type: String(value) };
    if (typeof value === "number") return { type: "number", value: SPECIAL_NUMBERS.some((special) => Object.is(special, value)) ? (Object.is(value, -0) ? "-0" : String(value)) : value };
    if (typeof value === "bigint") return { type: "bigint", value: String(value) };
    if (["string", "boolean"].includes(typeof value)) return { type: typeof value, value };
    if (typeof value !== "object") return { type: typeof value };
    const frameId = readFrameId(value);
    if (frameId !== undefined) return { type: "window", value: { context: frameId ? `${tabName}-${frameId}` : tabName } };
    if (value instanceof Node) return { type: "node", sharedId: nameOf(value) };
    if (value instanceof Promise) return { type: "promise" };
    if (value instanceof Date) return { type: "date", value: value.toISOString() };
    if (depth > 20) return { type: "object" };
    if (Array.isArray(value) || value instanceof NodeList || value instanceof HTMLCollection) return { type: "array", value: [...value].map((entry) => toRemote(entry, depth + 1)) };
    return { type: "object", value: Object.entries(value).map(([key, entry]) => [key, toRemote(entry, depth + 1)]) };
  }

  function readFrameId(value) {
    if (Object.prototype.toString.call(value) !== "[object Window]" && !isForeignWindow(value)) return undefined;
    const frameId = browser.runtime.getFrameId(value);
    return frameId < 0 ? undefined : frameId;
  }

  function isForeignWindow(value) {
    try {
      return value.window === value;
    } catch {
      return true;
    }
  }

  function nameOf(node) {
    if (!names.has(node)) names.set(node, `${Math.random()}`);
    handles.set(names.get(node), new WeakRef(node));
    return names.get(node);
  }

  function fromRemote({ type, value, sharedId }) {
    if (type === "channel") return (data) => { browser.runtime.sendMessage({ channel: value.channel, data: toRemote(data) }).catch(() => {}); };
    if (!sharedId) return value;
    const node = handles.get(sharedId)?.deref();
    if (!node) throw new Error("The element is no longer on the page");
    return node;
  }

  async function answer(job, awaitPromise) {
    try {
      const result = job();
      return { result: toRemote(awaitPromise ? await result : result) };
    } catch (error) {
      return { exceptionDetails: { text: String(error) } };
    }
  }

  const noteTab = (context) => { tabName = context.split("-").slice(0, 2).join("-"); };

  const evaluate = ({ context, expression, awaitPromise }) => noteTab(context) ?? answer(() => (0, eval)(expression), awaitPromise);

  const call = ({ context, functionDeclaration, self, values = [], awaitPromise }) => noteTab(context) ?? answer(() => (0, eval)(`(${functionDeclaration}\n)`).apply(self && fromRemote(self), values.map(fromRemote)), awaitPromise);

  function elementAt(x, y) {
    let element = document.elementFromPoint(x, y);
    while (element) {
      const inner = (element.openOrClosedShadowRoot ?? element.shadowRoot)?.elementFromPoint(x, y);
      if (!inner || inner === element) break;
      element = inner;
    }
    return element ?? document.documentElement;
  }

  const modifiers = () => ({ altKey: held.has("Alt"), ctrlKey: held.has("Control"), metaKey: held.has("Meta"), shiftKey: held.has("Shift") });

  function send(target, event) {
    sent.add(event);
    return target.dispatchEvent(event);
  }

  function tellMouse(target, type, details = {}) {
    const isPointer = type.startsWith("pointer");
    const Kind = isPointer ? PointerEvent : type === "wheel" ? WheelEvent : MouseEvent;
    const doesBubble = !/(?:enter|leave)$/.test(type);
    return send(target, new Kind(type, {
      bubbles: doesBubble, cancelable: doesBubble, composed: true, view: window, clientX: mouse.x, clientY: mouse.y, screenX: mouse.x + mozInnerScreenX, screenY: mouse.y + mozInnerScreenY,
      buttons: mouse.buttons, ...modifiers(), ...(isPointer && { pointerId: 1, pointerType: "mouse", isPrimary: true }), ...details,
    }));
  }

  const ancestorsOf = (element) => {
    const found = [];
    for (let current = element; current; current = current.parentElement ?? current.getRootNode().host) found.push(current);
    return found;
  };

  function moveOver(target) {
    const { over } = mouse;
    if (over === target) return;
    mouse.over = target;
    const [before, after] = [ancestorsOf(over?.isConnected ? over : null), ancestorsOf(target)];
    if (before.length) {
      for (const kind of ["pointer", "mouse"]) tellMouse(before[0], `${kind}out`, { relatedTarget: target });
      for (const element of before.filter((candidate) => !after.includes(candidate))) for (const kind of ["pointer", "mouse"]) tellMouse(element, `${kind}leave`, { relatedTarget: target });
    }
    for (const kind of ["pointer", "mouse"]) tellMouse(target, `${kind}over`, { relatedTarget: over });
    for (const element of after.filter((candidate) => !before.includes(candidate)).reverse()) for (const kind of ["pointer", "mouse"]) tellMouse(element, `${kind}enter`, { relatedTarget: over });
  }

  function move({ x, y }) {
    Object.assign(mouse, { x, y });
    const target = elementAt(x, y);
    if (mouse.drag) return void tellDrag(target, "dragover");
    moveOver(target);
    tellMouse(target, "pointermove", { button: -1 });
    tellMouse(target, "mousemove");
    if (mouse.buttons && mouse.down) startDrag(mouse.down);
  }

  const tellDrag = (target, type) => target.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, composed: true, clientX: mouse.x, clientY: mouse.y, dataTransfer: mouse.drag }));

  function startDrag(element) {
    const source = ancestorsOf(element).find(({ draggable, localName }) => draggable && !["a", "img"].includes(localName));
    if (!source) return;
    mouse.drag = new DataTransfer();
    mouse.source = source;
    if (!tellDrag(source, "dragstart")) mouse.drag = null;
  }

  function drop(target) {
    if (!tellDrag(target, "dragover")) {
      tellDrag(target, "drop");
      if (mouse.source.isConnected) tellDrag(mouse.source, "dragend");
    }
    mouse.drag = null;
  }

  function press({ button }) {
    const target = elementAt(mouse.x, mouse.y);
    const now = Date.now();
    const isRepeated = mouse.clickedOn === target && now - mouse.clickedAt < DOUBLE_CLICK_MS;
    mouse.clicks = isRepeated ? mouse.clicks + 1 : 1;
    Object.assign(mouse, { down: target, buttons: [1, 4, 2][button], clickedAt: now, clickedOn: target });
    tellMouse(target, "pointerdown", { button });
    if (tellMouse(target, "mousedown", { button, detail: mouse.clicks })) focusFrom(target);
    if (button === 2) tellMouse(target, "contextmenu", { button });
  }

  function focusFrom(target) {
    const field = ancestorsOf(target).find((element) => element.matches(FOCUSABLE) && !element.disabled) ?? target.closest("label")?.control;
    if (field) field.focus({ preventScroll: true });
    else if (document.activeElement !== document.body) document.activeElement?.blur();
  }

  function release({ button }) {
    const target = elementAt(mouse.x, mouse.y);
    const { down, clicks } = mouse;
    mouse.buttons = 0;
    mouse.down = null;
    if (mouse.drag) return drop(target);
    tellMouse(target, "pointerup", { button });
    tellMouse(target, "mouseup", { button, detail: clicks });
    const shared = down?.isConnected ? ancestorsOf(down).find((element) => ancestorsOf(target).includes(element)) : undefined;
    if (!shared) return;
    tellMouse(shared, button ? "auxclick" : "click", { button, detail: clicks });
    if (!button && clicks === 2) tellMouse(shared, "dblclick", { button, detail: clicks });
  }

  function scroll({ x, y, deltaX, deltaY }) {
    Object.assign(mouse, { x, y });
    const target = elementAt(x, y);
    if (!tellMouse(target, "wheel", { deltaX, deltaY })) return;
    const canScroll = (element) => {
      const { overflowY, overflowX } = getComputedStyle(element);
      const fits = (overflow, size, shown, place, delta) => /auto|scroll/.test(overflow) && delta !== 0 && (delta > 0 ? place + shown < size - 1 : place > 0);
      return fits(overflowY, element.scrollHeight, element.clientHeight, element.scrollTop, deltaY) || fits(overflowX, element.scrollWidth, element.clientWidth, element.scrollLeft, deltaX);
    };
    (ancestorsOf(target).find(canScroll) ?? document.scrollingElement ?? document.documentElement).scrollBy({ left: deltaX, top: deltaY, behavior: "instant" });
  }

  function focused() {
    let element = document.activeElement ?? document.body;
    while (element.shadowRoot?.activeElement) element = element.shadowRoot.activeElement;
    return element;
  }

  const isEditable = (element) => element.isContentEditable || element.localName === "textarea" || (element.localName === "input" && TEXT_FIELD.test(element.type));

  const toKey = (value) => KEYS[value] ?? (value.charCodeAt(0) >= FIRST_FUNCTION_KEY && value.charCodeAt(0) < FIRST_FUNCTION_KEY + 12 ? `F${value.charCodeAt(0) - FIRST_FUNCTION_KEY + 1}` : value);

  function toCode(key) {
    if (/^[a-z]$/i.test(key)) return `Key${key.toUpperCase()}`;
    if (/^\d$/.test(key)) return `Digit${key}`;
    return { " ": "Space", Control: "ControlLeft", Shift: "ShiftLeft", Alt: "AltLeft", Meta: "MetaLeft" }[key] ?? (key.length > 1 ? key : "");
  }

  const tellKey = (target, type, key) => target.dispatchEvent(new KeyboardEvent(type, { key, code: toCode(key), bubbles: true, cancelable: true, composed: true, view: window, ...modifiers() }));

  function keyDown({ value }) {
    const key = toKey(value);
    if (["Shift", "Control", "Alt", "Meta"].includes(key)) held.add(key);
    const target = focused();
    if (!tellKey(target, "keydown", key)) return;
    if (held.has("Control") || held.has("Meta")) return void useShortcut(key.toLowerCase());
    if (held.has("Alt")) return;
    if ((key.length === 1 || key === "Enter") && !tellKey(target, "keypress", key)) return;
    useKey(focused(), key);
  }

  function useShortcut(key) {
    const command = { a: "selectAll", c: "copy", x: "cut", z: "undo", y: "redo" }[key];
    if (command) document.execCommand(command);
  }

  function useKey(target, key) {
    if (key === "Tab") return focusNext(target, held.has("Shift") ? -1 : 1);
    if (key === "Enter") return useEnter(target);
    if (isEditable(target)) return edit(target, key);
    if (key === " " && target.matches("button, summary, input")) return target.click();
    if (target.localName === "select") return moveOption(target, key);
    if (target.localName === "input" && target.type === "radio") return moveRadio(target, key);
    scrollWithKey(key);
  }

  function useEnter(target) {
    if (target.isContentEditable) return document.execCommand(held.has("Shift") ? "insertLineBreak" : "insertParagraph");
    if (target.localName === "textarea") return document.execCommand("insertText", false, "\n");
    if (target.matches("a[href], button, summary")) return target.click();
    if (target.localName !== "input" || !target.form) return undefined;
    target.dispatchEvent(new Event("change", { bubbles: true }));
    const button = [...target.form.elements].find(({ type }) => type === "submit" || type === "image");
    const fields = [...target.form.elements].filter(({ localName, type }) => localName === "input" && TEXT_FIELD.test(type));
    if (button) return button.click();
    if (fields.length === 1) target.form.requestSubmit();
    return undefined;
  }

  function edit(target, key) {
    if (key.length === 1) return document.execCommand("insertText", false, key);
    if (key === "Backspace") return document.execCommand("delete");
    if (key === "Delete") return document.execCommand("forwardDelete");
    const way = { ArrowLeft: ["backward", "character"], ArrowRight: ["forward", "character"], ArrowUp: ["backward", "line"], ArrowDown: ["forward", "line"], Home: ["backward", "lineboundary"], End: ["forward", "lineboundary"] }[key];
    if (!way) return undefined;
    if (target.isContentEditable) return getSelection().modify(held.has("Shift") ? "extend" : "move", ...way);
    if (target.selectionStart === null) return undefined;
    const place = { ArrowLeft: Math.max(0, target.selectionStart - 1), ArrowRight: target.selectionEnd + 1, ArrowUp: 0, Home: 0 }[key] ?? target.value.length;
    return target.setSelectionRange(place, place);
  }

  function choose(field, action) {
    action();
    for (const type of ["input", "change"]) field.dispatchEvent(new Event(type, { bubbles: true }));
  }

  function moveOption(list, key) {
    const step = { ArrowDown: 1, ArrowUp: -1 }[key];
    const options = [...list.options];
    const start = key === "Home" ? 0 : key === "End" ? options.length - 1 : list.selectedIndex + (step ?? 0);
    const wanted = key.length === 1 ? options.findIndex(({ text }) => text.trim().toLocaleLowerCase().startsWith(key.toLocaleLowerCase())) : start;
    if (options[wanted] && !options[wanted].disabled && wanted !== list.selectedIndex) choose(list, () => { list.selectedIndex = wanted; });
  }

  function moveRadio(radio, key) {
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[key];
    if (!step) return;
    const group = [...radio.getRootNode().querySelectorAll('input[type="radio"]')].filter(({ name, form, disabled }) => name === radio.name && form === radio.form && !disabled);
    const next = group[(group.indexOf(radio) + step + group.length) % group.length];
    next.focus();
    next.click();
  }

  function focusNext(target, step) {
    const all = [...document.querySelectorAll(FOCUSABLE)].filter((element) => element.tabIndex >= 0 && !element.disabled && element.getClientRects().length);
    const index = all.indexOf(target);
    const next = all[index < 0 ? (step > 0 ? 0 : all.length - 1) : (index + step + all.length) % all.length];
    next?.focus();
    if (next?.localName === "input" && TEXT_FIELD.test(next.type)) next.select();
  }

  function scrollWithKey(key) {
    const page = innerHeight * 0.9;
    const distance = { ArrowDown: 40, ArrowUp: -40, PageDown: page, PageUp: -page, " ": held.has("Shift") ? -page : page, Home: -1e9, End: 1e9 }[key];
    if (distance) scrollBy({ top: distance, behavior: "instant" });
  }

  function keyUp({ value }) {
    const key = toKey(value);
    tellKey(focused(), "keyup", key);
    held.delete(key);
  }

  const HANDLERS = { pointerMove: move, pointerDown: press, pointerUp: release, scroll, keyDown, keyUp };

  const perform = ({ actions }) => answer(() => {
    const longest = Math.max(...actions.map((source) => source.actions.length));
    for (let tick = 0; tick < longest; tick++) for (const source of actions) HANDLERS[source.actions[tick]?.type]?.(source.actions[tick]);
  });

  return { evaluate, call, perform, hasSent: (event) => sent.has(event) };
})();
undefined;
