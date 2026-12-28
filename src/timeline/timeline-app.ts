import type { NamedKey } from "../browser/keyboard.js";
import type { RemoteInput, RemotePoint } from "../browser/remote-control.js";
import type { ErrorEntry } from "../tasks/diagnostics.js";
import type { ErrorComparison } from "../tasks/report.js";
import type { StepPicture } from "../tasks/evidence.js";
import type { RunCommand, RunProgress } from "../tasks/run-control.js";
import type { Step } from "../tasks/steps.js";
import type { describeStep, Language } from "./step-label.js";

export type TokenUsage = { job: number; stepByStep: number; runs: number; session: number };

export type TimelineResult = { steps: Step[]; canRerun: boolean; progress: RunProgress; reason?: string; usage?: TokenUsage; errors: ErrorEntry[]; comparison?: ErrorComparison };

export type TimelineOptions = {
  language: Language;
  frameIntervalMs: number;
  responseTimeoutMs: number;
  resultKey: string;
  tools: { progress: string; control: string; frame: string; input: string; rerun: string; picture: string };
  protocolVersion: string;
  remoteKeys: NamedKey[];
};

type HostContext = { theme?: string; displayMode?: string; availableDisplayModes?: string[]; followsRuns?: boolean; isPast?: boolean };
type Message = { id?: number | string; method?: string; params?: any; result?: any; error?: any };
type Status = "preparing" | "running" | "paused" | "asking" | "done" | "failed" | "handover" | "input" | "cancelled";
type EntryState = RunProgress["states"][number] | "skipped";
type Entry = { root: HTMLElement; body: HTMLElement; picture?: HTMLElement; errors: HTMLElement; label: HTMLElement; reason: HTMLElement; attempts: HTMLElement; time: HTMLElement; block: HTMLElement };

export function runTimelineApp(describe: typeof describeStep, options: TimelineOptions): void {
  const POLL_MS = 200;
  const SPEEDS = [0.5, 1, 2, 5];
  const LIVE_STATUSES: Status[] = ["running", "paused", "asking"];
  const TEXT = {
    tr: {
      preparing: "İş listesi hazırlanıyor", running: "Çalışıyor", paused: "Durduruldu", asking: "Seni bekliyor", done: "Tamamlandı", failed: "Tamamlanmadı", handover: "Yapay zekâya devredildi", input: "Yapay zekâya soruldu", missingValue: "Değeri bilinmeyen alan", cancelled: "İptal edildi",
      steps: "adım", seconds: "sn", blocked: "Engellendi", block: "Engelle", allow: "Geri al", pause: "Durdur", resume: "Devam et", stop: "İşi bitir", rerun: "Tekrar çalıştır", copy: "Kopyala", copied: "Kopyalandı", fixed: "düzeldi", remaining: "sürüyor", new: "yeni", notReached: "denenemedi", errorChanges: "Hatalar", passed: "geçti", failedAttempts: "kaldı", speed: "Hız",
      tokens: "Token harcaması", tekmil: "Tekmil", stepByStep: "Tekmil'siz", inexact: "Tahmindir, kesin değildir.", less: "daha az", more: "daha fazla", noSaving: "Fark yok", estimated: "tahminen", runs: "çalıştırmanın toplamı", total: "Bu oturumda toplam",
      estimate: "Tekmil'e giden ve ondan dönen metinden hesaplanır; 4 karakter 1 token sayıldığı için yaklaşıktır. Tekmil'siz sayısı, sayfanın her adımda baştan okunduğunu varsayan bir tahmindir; az okuyan bir yapay zekâda gerçek fark daha küçük olabilir.",
      pausedHint: (minutes: number) => `${minutes} dakika içinde devam etmezsen iş biter.`,
      willHandOver: "Devam edince kalan iş sayfanın yeni haline göre planlanır.", handedOver: "Kalan iş sayfanın yeni haline göre planlanacak.",
      stoppedByUser: "İşi sen bitirdin", notFound: "Sayfada bulunamadı", ambiguous: "Birden fazla eşleşme var", disabled: "Şu an kullanılamıyor", covered: "Üstünü başka bir öğe kapatıyor", neverAppeared: "Beklenen içerik görünmedi", noResponse: "Zamanında yanıt gelmedi", browserClosed: "Tarayıcı kapandı",
      answer: "Cevabın", noFrame: "Açık bir tarayıcı yok", back: "Önceki sayfa", close: "Tarayıcıyı gizle", screen: "Canlı tarayıcı", info: "Bilgi", openBrowser: "Tarayıcıyı göster", enlarge: "Fotoğrafı büyüt",
      hint: "Tıkla, kaydır veya yaz. Müdahale edince iş durur.",
    },
    en: {
      preparing: "Preparing the steps", running: "Running", paused: "Stopped", asking: "Waiting for you", done: "Done", failed: "Not completed", handover: "Handed back to the AI", input: "The AI was asked", missingValue: "Field without a known value", cancelled: "Cancelled",
      steps: "steps", seconds: "s", blocked: "Blocked", block: "Block", allow: "Undo", pause: "Stop", resume: "Continue", stop: "End the run", rerun: "Run again", copy: "Copy", copied: "Copied", fixed: "fixed", remaining: "remaining", new: "new", notReached: "not reached", errorChanges: "Errors", passed: "passed", failedAttempts: "failed", speed: "Speed",
      tokens: "Tokens spent", tekmil: "Tekmil", stepByStep: "Without Tekmil", inexact: "This is an estimate, not an exact figure.", less: "less", more: "more", noSaving: "No difference", estimated: "about", runs: "runs in total", total: "Total this session",
      estimate: "Calculated from the text sent to Tekmil and back, at about 4 characters per token. The number without Tekmil is an estimate that assumes the page is read again after every step; with an AI that reads less, the real difference can be smaller.",
      pausedHint: (minutes: number) => `The run ends if you do not continue within ${minutes} minutes.`,
      willHandOver: "When you continue, the rest is planned from the page as it is now.", handedOver: "The rest will be planned from the page as it is now.",
      stoppedByUser: "You ended the run", notFound: "Not found on the page", ambiguous: "More than one match", disabled: "Not available right now", covered: "Covered by another element", neverAppeared: "The expected content did not appear", noResponse: "No response in time", browserClosed: "The browser was closed",
      answer: "Your answer", noFrame: "No browser is open", back: "Previous page", close: "Hide the browser", screen: "Live browser", info: "Info", openBrowser: "Show the browser", enlarge: "Enlarge the picture",
      hint: "Click, scroll or type. The run stops when you step in.",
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
  let progress: RunProgress = { phase: "running", states: [], durations: [], speed: 1, attempts: [] };
  let reason: string | undefined;
  let usage: TimelineResult["usage"];
  let errors: ErrorEntry[] = [];
  let comparison: ErrorComparison | undefined;
  let isRepeatable = false;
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
    document.documentElement.classList.toggle("compact", Boolean(result?.structuredContent?.isWatched));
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
    const entry = { root, body, label, reason: appendElement(body, "span", "reason"), attempts: appendElement(body, "span", "attempts"), errors: appendElement(body, "div", "errors"), block: appendElement(root, "button", "block"), time: appendElement(root, "span", "time") };
    label.title = TEXT.openBrowser;
    root.addEventListener("click", openBrowser);
    entry.errors.addEventListener("click", (event) => event.stopPropagation());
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

  function describeReason(text: string): string {
    const known: [RegExp, string][] = [
      [/Stopped by the user$/, TEXT.stoppedByUser],
      [/ not found$/, TEXT.notFound],
      [/matches more than one element/, TEXT.ambiguous],
      [/ is (?:disabled$|read-only)/, TEXT.disabled],
      [/ is covered by another element/, TEXT.covered],
      [/this did not appear/, TEXT.neverAppeared],
      [/did not respond within/, TEXT.noResponse],
      [/Browser connection is closed$/, TEXT.browserClosed],
    ];
    return known.find(([pattern]) => pattern.test(text))?.[1] ?? text.replace(/^Step \d+: /, "");
  }

  const findAttempts = (index: number) => progress.attempts?.find(({ step }) => step === index);

  function describeAttempts(index: number): string {
    const attempts = findAttempts(index);
    if (!attempts) return "";
    const { total, passed, failures } = attempts;
    return [`${passed + failures.length}/${total}`, `${passed} ${TEXT.passed}`, ...(failures.length ? [`${failures.length} ${TEXT.failedAttempts}`] : [])].join(" · ");
  }

  function describeOutcome(state: EntryState, index: number): string {
    if (state === "failed" && findAttempts(index)?.failures.length) return "";
    if (state === "failed") return describeReason(reason ?? "");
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
      setText(entry.reason, describeOutcome(state, index));
      setText(entry.attempts, describeAttempts(index));
      setText(entry.time, duration === undefined || duration < 50 ? "" : formatDuration(duration));
      setText(entry.block, state === "blocked" ? TEXT.allow : TEXT.block);
      entry.block.hidden = !canToggleBlock(index, state);
      if (canCallTools && !entry.picture && ["done", "failed"].includes(state) && progress.pictures?.includes(index)) showPicture(entry, index);
    });
  }

  function drawPicture(container: HTMLElement, { image, marks }: StepPicture, name: string): void {
    const picture = appendElement(container, "img", "") as HTMLImageElement;
    picture.src = `data:image/jpeg;base64,${image}`;
    picture.alt = name;
    marks.forEach(({ x, y, width, height }) => {
      const mark = appendElement(container, "span", "mark");
      Object.entries({ left: x, top: y, width, height }).forEach(([side, share]) => mark.style.setProperty(side, `${share * 100}%`));
    });
  }

  async function showPicture(entry: Entry, index: number): Promise<void> {
    const root = appendElement(entry.body, "button", "picture");
    entry.picture = root;
    root.hidden = true;
    const picture: StepPicture | undefined = (await callTool(options.tools.picture, { steps, step: index }))?.picture;
    if (!picture) return;
    const name = describe(steps[index], options.language);
    drawPicture(root, picture, name);
    root.title = TEXT.enlarge;
    root.hidden = false;
    root.addEventListener("click", (event) => {
      event.stopPropagation();
      const enlarged = byId<HTMLDialogElement>("enlarged");
      enlarged.replaceChildren();
      drawPicture(appendElement(enlarged, "div", "picture"), picture, name);
      enlarged.showModal();
    });
  }

  async function copyDetails(button: HTMLElement, details: HTMLElement): Promise<void> {
    try {
      await navigator.clipboard.writeText(details.textContent!);
      setText(button, TEXT.copied);
    } catch {
      getSelection()?.selectAllChildren(details);
    }
  }

  function describeFailures(index: number): ErrorEntry[] {
    const failures = findAttempts(index)?.failures ?? [];
    const label = (value: string | Record<string, string> | undefined) => (typeof value === "object" ? Object.values(value).join(", ") : value);
    return failures.map(({ attempt, value, reason: cause }) => {
      const title = `#${attempt}${value === undefined ? "" : ` “${label(value)}”`}`;
      return { text: `${title}: ${describeReason(cause)}`, count: 1, details: `${title}\n${cause}` };
    });
  }

  function addError(container: HTMLElement, { text, location, count, details }: ErrorEntry): void {
    const root = appendElement(container, "details", "error");
    const title = appendElement(root, "summary", "");
    appendElement(title, "span", "").textContent = count > 1 ? `${text} ×${count}` : text;
    if (location) appendElement(title, "code", "").textContent = location;
    const content = appendElement(root, "pre", "");
    content.textContent = details;
    const copy = appendElement(root, "button", "copy");
    copy.textContent = TEXT.copy;
    copy.addEventListener("click", () => copyDetails(copy, content));
  }

  function renderErrors(): void {
    entries.forEach((entry, index) => {
      entry.errors.replaceChildren();
      [...describeFailures(index), ...errors.filter(({ step = 0 }) => step === index)].forEach((error) => addError(entry.errors, error));
    });
  }

  function describeComparison({ fixed, remaining, new: added, notReached = 0 }: ErrorComparison): string {
    const parts: [number, string][] = [[fixed, TEXT.fixed], [remaining, TEXT.remaining], [added, TEXT.new], [notReached, TEXT.notReached]];
    return `${TEXT.errorChanges}: ${parts.filter(([count]) => count > 0).map(([count, label]) => `${count} ${label}`).join(", ")}`;
  }

  function canRerun(): boolean {
    return Boolean(host.followsRuns && isRepeatable) && ["done", "failed", "handover"].includes(status);
  }

  function renderSummary(): void {
    const total = progress.durations.reduce<number>((sum, duration) => sum + (duration ?? 0), 0);
    const completed = progress.states.filter((state) => state === "done").length;
    const details = status === "preparing" ? [] : [`${completed}/${steps.length} ${TEXT.steps}`, ...(total ? [formatDuration(total)] : [])];
    setText(summary, [TEXT[status], ...details].join(" · "));
  }

  function describeSituation(): string {
    if (status === "handover") return TEXT.handedOver;
    if (status === "input") return `${TEXT.missingValue}: ${(reason ?? "").replace(/^.*needs a value: /, "")}`;
    if (comparison) return describeComparison(comparison);
    if (status !== "paused") return "";
    const timeLimit = TEXT.pausedHint(Math.max(1, Math.round(options.responseTimeoutMs / 60_000)));
    return progress.willHandOver ? TEXT.willHandOver : timeLimit;
  }

  function renderControls(): void {
    const isAsking = status === "asking" && Boolean(progress.question);
    byId("actions").hidden = !isLive() && !canRerun();
    byId("rerun").hidden = !canRerun();
    setText(byId("status-hint"), describeSituation());
    byId("status-hint").hidden = describeSituation() === "";
    byId("pause").hidden = status !== "running";
    byId("resume").hidden = !isLive() || status === "running";
    byId("stop").hidden = !isLive() || status === "running";
    byId("speed").hidden = status !== "running";
    speedButtons.forEach((button, speed) => button.setAttribute("aria-pressed", String(speed === progress.speed)));
    byId("question").hidden = !isAsking;
    setText(byId("question-text"), progress.question?.text ?? "");
    answer.hidden = !progress.question?.wantsAnswer;
    byId("browser").hidden = !isBrowserOpen;
  }

  const formatTokens = (tokens: number) => `~${tokens.toLocaleString(options.language)}`;

  function describeSaving({ job, stepByStep }: TokenUsage): string {
    if (stepByStep === 0) return "";
    const saving = 1 - job / stepByStep;
    if (Math.abs(saving) < 0.01) return TEXT.noSaving;
    return `${TEXT.estimated} ${Math.abs(saving).toLocaleString(options.language, { style: "percent", maximumFractionDigits: 0 })} ${saving > 0 ? TEXT.less : TEXT.more}`;
  }

  function renderUsage(): void {
    byId("usage").hidden = !usage;
    if (!usage) return;
    const { job, stepByStep } = usage;
    setText(byId("tekmil-tokens"), formatTokens(job));
    setText(byId("step-by-step-tokens"), formatTokens(stepByStep));
    byId("track").hidden = byId("step-by-step").hidden = byId("inexact").hidden = stepByStep === 0;
    byId("tekmil-bar").style.width = `${(Math.min(job, stepByStep) / Math.max(job, stepByStep)) * 100}%`;
    setText(byId("saving"), describeSaving(usage));
    byId("usage").classList.toggle("loss", stepByStep > 0 && job > stepByStep);
    const session = `${TEXT.total}: ${formatTokens(usage.session)}.`;
    setText(byId("usage-details"), [...(usage.runs > 1 ? [`${usage.runs} ${TEXT.runs}.`] : []), session, TEXT.estimate].join(" "));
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
      const frame = document.hidden ? undefined : (await callTool(options.tools.frame, { steps }))?.frame;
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
    if (!canCallTools || host.isPast) return;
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
    while (inputs.length) await callTool(options.tools.input, { input: inputs.shift(), steps });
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
    else if (options.remoteKeys.includes(event.key as NamedKey)) queueInput({ key: event.key as NamedKey });
    else return;
    event.preventDefault();
  }

  function listenToUser(): void {
    const buttons: [string, string, () => void][] = [
      ["pause", TEXT.pause, () => command({ action: "pause" })],
      ["resume", TEXT.resume, resume],
      ["stop", TEXT.stop, () => command({ action: "stop" })],
      ["rerun", TEXT.rerun, () => void callTool(options.tools.rerun, { steps })],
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
    setText(byId("tekmil-label"), TEXT.tekmil);
    setText(byId("inexact"), TEXT.inexact);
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
    byId("enlarged").addEventListener("click", () => byId<HTMLDialogElement>("enlarged").close());
    screen.alt = TEXT.screen;
    setText(byId("hint"), TEXT.hint);
    document.querySelectorAll<HTMLElement>(".info button").forEach((button) => {
      button.setAttribute("aria-label", TEXT.info);
      button.addEventListener("click", () => button.focus());
      button.addEventListener("keydown", ({ key }) => { if (key === "Escape") button.blur(); });
    });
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

  function assumeProgress(completed: number, hasFailed: boolean): RunProgress {
    const stateAt = (index: number) => {
      if (index < completed) return "done";
      return hasFailed && index === completed ? "failed" : "waiting";
    };
    return { phase: "finished", states: steps.map((_, index) => stateAt(index)), durations: [], speed: 1, attempts: [] };
  }

  async function showResult(result: any): Promise<void> {
    const [, outcome, completed] = /^(done|stopped|handover|input) (\d+)\//.exec(result?.content?.[0]?.text ?? "") ?? [];
    const timeline: Partial<TimelineResult> = result?._meta?.[options.resultKey] ?? {};
    status = outcome === "done" || outcome === "handover" || outcome === "input" ? outcome : "failed";
    const finished = timeline.progress ?? (canCallTools ? (await callTool(options.tools.progress, { steps }))?.progress : undefined);
    progress = finished ?? assumeProgress(Number(completed ?? 0), status === "failed");
    reason = timeline.reason;
    if (timeline.steps) steps = timeline.steps;
    isRepeatable = timeline.canRerun ?? false;
    usage = timeline.usage;
    errors = timeline.errors ?? [];
    comparison = timeline.comparison;
    render();
    renderErrors();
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
    appInfo: { name: "tekmil-timeline", version: "0.3.0" },
    appCapabilities: { availableDisplayModes: ["inline", "fullscreen"] },
  }).then((result) => {
    canCallTools = Boolean(result?.hostCapabilities?.serverTools);
    applyHostContext(result?.hostContext);
    send({ method: "ui/notifications/initialized", params: {} });
    if (host.displayMode === "fullscreen") openBrowser();
  }).catch(() => {});
}
