import type { RemoteInput, RemoteKey, RemotePoint } from "../browser/remote-control.js";
import type { RunCommand, RunProgress } from "../tasks/run-control.js";
import type { Step } from "../tasks/steps.js";
import type { describeStep, Language } from "./step-label.js";

export type TokenUsage = { tekmil: number; stepByStep: number };

export type JobUsage = TokenUsage & { runs: number };

export type TimelineResult = { progress: RunProgress; reason?: string; usage: { job: JobUsage; total: TokenUsage } };

export type TimelineOptions = {
  language: Language;
  frameIntervalMs: number;
  resultKey: string;
  tools: { progress: string; control: string; frame: string; input: string };
  protocolVersion: string;
  remoteKeys: RemoteKey[];
};

type HostContext = { theme?: string; displayMode?: string; availableDisplayModes?: string[] };
type Message = { id?: number | string; method?: string; params?: any; result?: any; error?: any };
type Status = "preparing" | "running" | "paused" | "asking" | "done" | "failed" | "cancelled";
type EntryState = RunProgress["states"][number] | "skipped";
type Entry = { root: HTMLElement; label: HTMLElement; reason: HTMLElement; time: HTMLElement; block: HTMLElement };

export function runTimelineApp(describe: typeof describeStep, options: TimelineOptions): void {
  const POLL_MS = 200;
  const SPEEDS = [0.5, 1, 2, 5];
  const LIVE_STATUSES: Status[] = ["running", "paused", "asking"];
  const TEXT = {
    tr: {
      preparing: "İş listesi hazırlanıyor", running: "Çalışıyor", paused: "Duraklatıldı", asking: "Seni bekliyor", done: "Tamamlandı", failed: "Durdu", cancelled: "İptal edildi",
      steps: "adım", seconds: "sn", blocked: "Engellendi", block: "Engelle", allow: "Geri al", pause: "Duraklat", resume: "Devam et", stop: "Durdur", speed: "Hız",
      tokens: "Token farkı", tekmil: "Tekmil", stepByStep: "Yapay zekâ adım adım yapsaydı", less: "daha az", more: "daha fazla", noSaving: "Fark yok", noBaseline: "Henüz tamamlanan adım yok", runs: "çalıştırmanın toplamı", total: "Bu oturumda toplam", saved: "token tasarruf", lost: "token fazla harcandı",
      estimate: "Tahmini: 4 karakter 1 token sayılır. Hesap bilgisayarında yapılır, ek token harcamaz.",
      answer: "Cevabın", noFrame: "Açık bir tarayıcı yok", back: "Önceki sayfa", close: "Tarayıcıyı gizle", screen: "Canlı tarayıcı", openBrowser: "Tarayıcıyı göster",
      hint: "Tıkla, kaydır veya yaz. Müdahale edince iş duraklar.",
    },
    en: {
      preparing: "Preparing the steps", running: "Running", paused: "Paused", asking: "Waiting for you", done: "Done", failed: "Stopped", cancelled: "Cancelled",
      steps: "steps", seconds: "s", blocked: "Blocked", block: "Block", allow: "Undo", pause: "Pause", resume: "Continue", stop: "Stop", speed: "Speed",
      tokens: "Token difference", tekmil: "Tekmil", stepByStep: "If the AI had gone step by step", less: "less", more: "more", noSaving: "No difference", noBaseline: "No step completed yet", runs: "runs in total", total: "Total this session", saved: "tokens saved", lost: "extra tokens spent",
      estimate: "Estimated at 4 characters per token. Calculated on your computer, at no token cost.",
      answer: "Your answer", noFrame: "No browser is open", back: "Previous page", close: "Hide the browser", screen: "Live browser", openBrowser: "Show the browser",
      hint: "Click, scroll or type. The run pauses when you step in.",
    },
  }[options.language];

  const byId = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
  const summary = byId("summary");
  const list = byId("steps");
  const screen = byId<HTMLImageElement>("screen");
  const answer = byId<HTMLInputElement>("answer");
  const pending = new Map<number | string, { resolve: (value: any) => void; reject: (error: unknown) => void }>();
  const entries: Entry[] = [];
  const speedButtons = new Map<number, HTMLElement>();
  const inputs: RemoteInput[] = [];

  let nextId = 0;
  let canCallTools = false;
  let host: HostContext = {};
  let steps: Step[] = [];
  let status: Status = "preparing";
  let progress: RunProgress = { phase: "running", states: [], durations: [], speed: 1 };
  let reason: string | undefined;
  let usage: TimelineResult["usage"] | undefined;
  let isBrowserOpen = false;
  let isSendingInputs = false;

  const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
  const send = (message: Message) => parent.postMessage({ jsonrpc: "2.0", ...message }, "*");
  const isLive = () => canCallTools && LIVE_STATUSES.includes(status);

  function request(method: string, params: object): Promise<any> {
    const id = `tekmil-${++nextId}`;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      send({ id, method, params });
    });
  }

  async function callTool(name: string, input: object): Promise<any> {
    const result = await request("tools/call", { name, arguments: input }).catch(() => undefined);
    return result?.structuredContent;
  }

  const formatDuration = (ms: number) =>
    `${(ms / 1000).toLocaleString(options.language, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} ${TEXT.seconds}`;

  function appendElement(container: HTMLElement, tag: string, className: string): HTMLElement {
    const element = document.createElement(tag);
    element.className = className;
    container.append(element);
    return element;
  }

  function addEntry(index: number): Entry {
    const root = appendElement(list, "li", "waiting");
    const body = appendElement(root, "div", "body");
    const label = appendElement(body, "button", "label");
    const entry = { root, label, reason: appendElement(body, "span", "reason"), block: appendElement(root, "button", "block"), time: appendElement(root, "span", "time") };
    label.title = TEXT.openBrowser;
    root.addEventListener("click", openBrowser);
    entry.block.addEventListener("click", (event) => {
      event.stopPropagation();
      command({ action: progress.states[index] === "blocked" ? "allow" : "block", step: index });
    });
    return entry;
  }

  function stateOf(index: number): EntryState {
    const state = progress.states[index] ?? "waiting";
    if (status === "running" && index === 0 && state === "waiting") return "active";
    const hasEnded = status !== "preparing" && !LIVE_STATUSES.includes(status);
    return hasEnded && (state === "waiting" || state === "active") ? "skipped" : state;
  }

  function setText(element: HTMLElement, text: string): void {
    if (element.textContent !== text) element.textContent = text;
  }

  function describeOutcome(state: EntryState): string {
    if (state === "failed") return reason ?? "";
    return state === "blocked" ? TEXT.blocked : "";
  }

  function canToggleBlock(index: number, state: EntryState): boolean {
    if (!isLive() || (state === "active" && status === "asking")) return false;
    const isPassed = progress.states.slice(index + 1).some((later) => later !== "waiting" && later !== "blocked");
    return !isPassed && ["waiting", "active", "blocked"].includes(state);
  }

  function renderSteps(): void {
    while (entries.length < steps.length) entries.push(addEntry(entries.length));
    entries.splice(steps.length).forEach(({ root }) => root.remove());
    entries.forEach((entry, index) => {
      const state = stateOf(index);
      const duration = progress.durations[index] ?? undefined;
      if (entry.root.className !== state) entry.root.className = state;
      setText(entry.label, describe(steps[index], options.language));
      setText(entry.reason, describeOutcome(state));
      setText(entry.time, duration === undefined ? "" : formatDuration(duration));
      setText(entry.block, state === "blocked" ? TEXT.allow : TEXT.block);
      entry.block.hidden = !canToggleBlock(index, state);
    });
  }

  function renderSummary(): void {
    const total = progress.durations.reduce<number>((sum, duration) => sum + (duration ?? 0), 0);
    const completed = progress.states.filter((state) => state === "done").length;
    const details = status === "preparing" ? [] : [`${completed}/${steps.length} ${TEXT.steps}`, ...(total ? [formatDuration(total)] : [])];
    setText(summary, [TEXT[status], ...details].join(" · "));
  }

  function renderControls(): void {
    const isAsking = status === "asking" && Boolean(progress.question);
    byId("controls").hidden = !isLive();
    byId("pause").hidden = status !== "running";
    byId("resume").hidden = status === "running";
    byId("speed").hidden = !isLive();
    speedButtons.forEach((button, speed) => button.setAttribute("aria-pressed", String(speed === progress.speed)));
    byId("question").hidden = !isAsking;
    setText(byId("question-text"), progress.question?.text ?? "");
    answer.hidden = !progress.question?.wantsAnswer;
    byId("browser").hidden = !isBrowserOpen;
  }

  function renderBar(id: string, tokens: number, largest: number): void {
    setText(byId(`${id}-tokens`), `~${tokens.toLocaleString(options.language)}`);
    byId(`${id}-bar`).style.width = `${(tokens / Math.max(largest, 1)) * 100}%`;
  }

  function describeSaving({ tekmil, stepByStep }: TokenUsage): string {
    if (stepByStep === 0) return TEXT.noBaseline;
    const saving = 1 - tekmil / stepByStep;
    if (Math.abs(saving) < 0.01) return TEXT.noSaving;
    return `${Math.abs(saving).toLocaleString(options.language, { style: "percent", maximumFractionDigits: 0 })} ${saving > 0 ? TEXT.less : TEXT.more}`;
  }

  function renderUsage(): void {
    byId("usage").hidden = !usage;
    if (!usage) return;
    const { job, total } = usage;
    const largest = Math.max(job.tekmil, job.stepByStep);
    renderBar("tekmil", job.tekmil, largest);
    renderBar("step-by-step", job.stepByStep, largest);
    setText(byId("saving"), describeSaving(job));
    setText(byId("tekmil-label"), job.runs > 1 ? `${TEXT.tekmil} (${job.runs} ${TEXT.runs})` : TEXT.tekmil);
    byId("usage").classList.toggle("loss", job.tekmil > job.stepByStep);
    const saved = total.stepByStep - total.tekmil;
    setText(byId("total-saving"), `${TEXT.total}: ~${Math.abs(saved).toLocaleString(options.language)} ${saved < 0 ? TEXT.lost : TEXT.saved}`);
  }

  function render(): void {
    renderUsage();
    renderSteps();
    renderSummary();
    renderControls();
    document.body.className = status;
    document.documentElement.classList.toggle("live", isBrowserOpen);
  }

  function isComplete(step: Step): boolean {
    try {
      return Boolean(describe(step, options.language));
    } catch {
      return false;
    }
  }

  function showProgress(latest: RunProgress | undefined): void {
    if (!latest || !LIVE_STATUSES.includes(status)) return;
    progress = latest;
    if (latest.phase !== "finished") status = latest.phase;
    render();
  }

  async function command(action: RunCommand): Promise<void> {
    if (!isLive()) return;
    showProgress((await callTool(options.tools.control, { steps, command: action }))?.progress);
  }

  function resume(): void {
    command(status === "asking" ? { action: "answer", text: answer.value } : { action: "resume" });
    answer.value = "";
  }

  async function followRun(): Promise<void> {
    while (isLive()) {
      showProgress((await callTool(options.tools.progress, { steps }))?.progress);
      await sleep(POLL_MS);
    }
  }

  async function followBrowser(): Promise<void> {
    while (isBrowserOpen) {
      const frame = document.hidden ? undefined : (await callTool(options.tools.frame, {}))?.frame;
      if (frame) {
        screen.src = `data:image/jpeg;base64,${frame.image}`;
        setText(byId("address"), frame.url);
      } else if (!screen.src) {
        setText(byId("address"), TEXT.noFrame);
      }
      await sleep(options.frameIntervalMs);
    }
  }

  function openBrowser(): void {
    if (!canCallTools) return;
    if (host.displayMode !== "fullscreen" && host.availableDisplayModes?.includes("fullscreen")) {
      request("ui/request-display-mode", { mode: "fullscreen" }).catch(() => {});
    }
    if (isBrowserOpen) return;
    isBrowserOpen = true;
    render();
    followBrowser();
  }

  function closeBrowser(): void {
    isBrowserOpen = false;
    render();
    if (host.displayMode === "fullscreen") request("ui/request-display-mode", { mode: "inline" }).catch(() => {});
  }

  function queueInput(input: RemoteInput): void {
    const last = inputs.at(-1);
    if (last && "text" in last && "text" in input) last.text += input.text;
    else if (last && "scroll" in last && "scroll" in input) last.scroll.deltaY += input.scroll.deltaY;
    else inputs.push(input);
    sendInputs();
  }

  async function sendInputs(): Promise<void> {
    if (isSendingInputs) return;
    isSendingInputs = true;
    while (inputs.length) await callTool(options.tools.input, { input: inputs.shift() });
    isSendingInputs = false;
  }

  function pointOnScreen({ clientX, clientY }: MouseEvent): RemotePoint {
    const box = screen.getBoundingClientRect();
    const toFraction = (offset: number, size: number) => Math.min(1, Math.max(0, offset / size));
    return { x: toFraction(clientX - box.left, box.width), y: toFraction(clientY - box.top, box.height) };
  }

  function typeOnScreen(event: KeyboardEvent): void {
    const isShortcut = (event.ctrlKey || event.metaKey || event.altKey) && !event.getModifierState("AltGraph");
    if (isShortcut || event.isComposing) return;
    if (event.key.length === 1) queueInput({ text: event.key });
    else if (options.remoteKeys.includes(event.key as RemoteKey)) queueInput({ key: event.key as RemoteKey });
    else return;
    event.preventDefault();
  }

  function listenToUser(): void {
    const buttons: [string, string, () => void][] = [
      ["pause", TEXT.pause, () => command({ action: "pause" })],
      ["resume", TEXT.resume, resume],
      ["stop", TEXT.stop, () => command({ action: "stop" })],
      ["back", TEXT.back, () => queueInput({ back: true })],
      ["close", TEXT.close, closeBrowser],
    ];
    buttons.forEach(([id, label, action]) => {
      const button = byId(id);
      button.title = label;
      button.setAttribute("aria-label", label);
      if (!button.textContent) button.textContent = label;
      button.addEventListener("click", action);
    });
    setText(byId("usage-title"), TEXT.tokens);
    setText(byId("step-by-step-label"), TEXT.stepByStep);
    setText(byId("estimate"), TEXT.estimate);
    setText(byId("speed-label"), TEXT.speed);
    SPEEDS.forEach((value) => {
      const button = appendElement(byId("speed"), "button", "");
      button.textContent = `${value.toLocaleString(options.language)}x`;
      button.addEventListener("click", () => command({ action: "speed", value }));
      speedButtons.set(value, button);
    });
    answer.placeholder = TEXT.answer;
    answer.setAttribute("aria-label", TEXT.answer);
    answer.addEventListener("keydown", ({ key }) => { if (key === "Enter") resume(); });
    screen.alt = TEXT.screen;
    setText(byId("hint"), TEXT.hint);
    screen.addEventListener("click", (event) => {
      screen.focus();
      queueInput({ click: pointOnScreen(event) });
    });
    screen.addEventListener("wheel", (event) => {
      event.preventDefault();
      queueInput({ scroll: { ...pointOnScreen(event), deltaY: event.deltaY } });
    }, { passive: false });
    screen.addEventListener("keydown", typeOnScreen);
    screen.addEventListener("paste", (event) => {
      const text = event.clipboardData?.getData("text/plain");
      if (text) queueInput({ text });
    });
  }

  function showPartialInput(input: { steps?: Step[] } | undefined): void {
    if (status !== "preparing" || !Array.isArray(input?.steps)) return;
    steps = input.steps.slice(0, -1).filter(isComplete);
    render();
  }

  function showInput(input: { steps?: Step[] } | undefined): void {
    steps = (input?.steps ?? []).filter(isComplete);
    status = "running";
    render();
    followRun();
  }

  function assumeProgress(completed: number, isDone: boolean): RunProgress {
    const stateAt = (index: number) => {
      if (index < completed) return "done";
      return !isDone && index === completed ? "failed" : "waiting";
    };
    return { phase: "finished", states: steps.map((_, index) => stateAt(index)), durations: [], speed: 1 };
  }

  async function showResult(result: any): Promise<void> {
    const [, outcome, completed] = /^(done|stopped) (\d+)\//.exec(result?.content?.[0]?.text ?? "") ?? [];
    const timeline: Partial<TimelineResult> = result?._meta?.[options.resultKey] ?? {};
    status = outcome === "done" ? "done" : "failed";
    const finished = timeline.progress ?? (canCallTools ? (await callTool(options.tools.progress, { steps }))?.progress : undefined);
    progress = finished ?? assumeProgress(Number(completed ?? 0), status === "done");
    reason = timeline.reason;
    usage = timeline.usage;
    render();
  }

  function showCancellation(): void {
    status = "cancelled";
    render();
  }

  function applyHostContext(context: HostContext | undefined): void {
    host = { ...host, ...context };
    if (context?.theme) document.documentElement.style.colorScheme = context.theme;
  }

  const notifications: Record<string, (params: any) => void> = {
    "ui/notifications/tool-input-partial": (params) => showPartialInput(params?.arguments),
    "ui/notifications/tool-input": (params) => showInput(params?.arguments),
    "ui/notifications/tool-result": showResult,
    "ui/notifications/tool-cancelled": showCancellation,
    "ui/notifications/host-context-changed": applyHostContext,
  };

  function settleRequest({ id, result, error }: Message): void {
    const waiting = pending.get(id!);
    pending.delete(id!);
    if (error) waiting?.reject(error);
    else waiting?.resolve(result);
  }

  addEventListener("message", ({ source, data }: MessageEvent<Message>) => {
    if (source !== parent || !data) return;
    if (!data.method) settleRequest(data);
    else if (data.method === "ui/resource-teardown" || data.method === "ping") send({ id: data.id, result: {} });
    else notifications[data.method]?.(data.params);
  });

  new ResizeObserver(() => {
    send({ method: "ui/notifications/size-changed", params: { height: Math.ceil(document.documentElement.getBoundingClientRect().height) } });
  }).observe(document.documentElement);

  listenToUser();
  render();
  request("ui/initialize", {
    protocolVersion: options.protocolVersion,
    appInfo: { name: "tekmil-timeline", version: "0.1.0" },
    appCapabilities: { availableDisplayModes: ["inline", "fullscreen"] },
  }).then((result) => {
    canCallTools = Boolean(result?.hostCapabilities?.serverTools);
    applyHostContext(result?.hostContext);
    send({ method: "ui/notifications/initialized", params: {} });
    if (host.displayMode === "fullscreen") openBrowser();
  }).catch(() => {});
}
