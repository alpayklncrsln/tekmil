import type { Session } from "../browser/session.js";
import { Interruption } from "../shared/interruption.js";
import type { Lookup, Target } from "../page/page-api.js";
import { cutText } from "../shared/cut-text.js";
import { poll } from "../shared/time.js";
import { checkApi } from "./api-check.js";
import { captureJob } from "./action-job.js";
import { repeatSteps } from "./attempts.js";
import { performAll } from "./nested-steps.js";
import { MissingInput, MissingTarget, StepError, type ReportData } from "./report.js";
import type { RunControl } from "./run-control.js";
import { compareWithBaseline } from "./visual-baselines.js";
import { collectRows } from "./collector.js";
import { archivePage } from "./page-archive.js";
import { checkReference } from "./reference-check.js";
import { readDocument } from "./document-reader.js";
import { checkLinks } from "./link-checker.js";
import { handleLogin } from "./saved-logins.js";
import { approvePayment, findPayment } from "./payment-approval.js";
import { awaitBrowserPassword } from "./browser-password.js";
import { reportConsole, reportTraffic, savePicture } from "./page-details.js";
import { awaitAnswers, LONGEST_REQUEST_MS, readAnswer, readStableView, watchQuiet } from "./page-view.js";
import type { Step } from "./steps.js";
import type { TargetMemory } from "./target-memory.js";

type StepName = Step extends infer S ? (S extends unknown ? keyof S : never) : never;
type StepInput<K extends StepName> = Extract<Step, Record<K, unknown>>[K];
export type StepContext = { data: ReportData; control: RunControl; isTrial?: boolean };
type StepHandlers = { [K in StepName]: (session: Session, input: StepInput<K>, context: StepContext) => Promise<void> };

const LOOKUP_PROBLEMS: Record<Exclude<Lookup["status"], "found">, string> = {
  missing: "not found",
  ambiguous: "matches more than one element; add `near` with a text from the same row, or `nth`",
  disabled: "is disabled",
  "read-only": "is read-only; click it and choose from what opens, or use `select` if that is a list",
  covered: "is covered by another element",
  unsupported: "does not support this action",
  "option-missing": "does not have that option",
};

const ASKS_BACK = /\?[\s\S]*\[button: [^\]]+\][\s\S]*\[button: /;
const SENDING_KEY = /(?:^|\+)Enter$/i;
const CONTAINERS = ["repeat", "when", "capture"];
const OPTION_TIMEOUT_MS = 1_500;
const TICK_ATTEMPTS = 3;
const MAX_SCRIPT_RESULT = 3_000;

const TEXT_MATCH_QUIET_MS = 600;
const WHEN_TIMEOUT_MS = 2_000;

const FINAL_STATUSES: Lookup["status"][] = ["found", "ambiguous", "unsupported"];

async function locate(session: Session, target: Target, lookUp: (target: Target) => Promise<Lookup>): Promise<Lookup> {
  const { elementTimeoutMs, missingStableMs, pollIntervalMs } = session.settings.timing;
  const deadline = session.now() + elementTimeoutMs;
  const quietFor = watchQuiet(session);
  const attempt = async (): Promise<{ lookup: Lookup; isFinal: boolean }> => {
    const lookup = await lookUp(target);
    if (lookup.status === "read-only") return { lookup, isFinal: await quietFor() >= missingStableMs };
    if (lookup.status !== "missing") return { lookup, isFinal: FINAL_STATUSES.includes(lookup.status) };
    const quietMs = await quietFor();
    if (target.element !== undefined && (quietMs >= TEXT_MATCH_QUIET_MS || session.now() >= deadline)) {
      const shown = await lookUp({ ...target, byText: true });
      if (shown.status !== "missing") return { lookup: shown, isFinal: FINAL_STATUSES.includes(shown.status) };
    }
    return { lookup, isFinal: quietMs >= missingStableMs };
  };
  const { lookup } = await poll(attempt, { until: ({ isFinal }) => isFinal, timeoutMs: elementTimeoutMs, intervalMs: pollIntervalMs, now: session.now });
  if (lookup.status !== "found") {
    const { status, closer, candidates } = lookup;
    const advice = closer ? `; if that is a notice, put this before the step: ${JSON.stringify({ when: { element: closer, steps: [{ click: closer }] } })}` : "";
    const problem = `${JSON.stringify(target)} ${LOOKUP_PROBLEMS[status]}${advice}`;
    throw status === "missing" ? new MissingTarget(target, problem, candidates) : new StepError(problem, candidates);
  }
  session.witness?.located(target);
  await session.onLocated?.(target);
  return lookup;
}

const isShown = async (session: Session, target: Target) =>
  await session.callPage("hasElement", target) || (target.element !== undefined && session.callPage("hasElement", { ...target, byText: true }));

async function findPoint(session: Session, target: Target): Promise<{ x: number; y: number }> {
  const { x, y } = await locate(session, target, (wanted) => session.callPage("prepareClick", wanted));
  return { x: x!, y: y! };
}

async function clickTarget(session: Session, target: Target, control: RunControl): Promise<string[]> {
  if (target.nth !== undefined) await awaitAnswers(session);
  let deadline = Date.now() + session.settings.timing.elementTimeoutMs;
  let approved: string | undefined;
  for (;;) {
    const { x, y, aim, emptyFields = [] } = await locate(session, target, (wanted) => session.callPage("aimClick", wanted));
    const payment = await findPayment(session, target);
    if (payment !== approved && payment !== undefined) {
      await control.ask(payment);
      approved = payment;
      deadline = Date.now() + session.settings.timing.elementTimeoutMs;
      continue;
    }
    await session.click(x!, y!);
    const outcome = await session.callPage("clickOutcome", aim!).catch((error: unknown) => {
      if (error instanceof Interruption) throw error;
      return "delivered" as const;
    });
    if (outcome === "lost" && await session.callPage("hasElement", target).catch(() => false)) session.monitor.addNote(`The click on ${JSON.stringify(target)} may not have counted, because the page was replacing it or was too slow; check the result before clicking again`);
    if (outcome !== "missed") return emptyFields;
    if (Date.now() >= deadline) throw new StepError(`${JSON.stringify(target)} kept moving away from the pointer; nothing was clicked`);
  }
}

async function chooseFromCustomList(session: Session, field: Target, option: string, control: RunControl): Promise<void> {
  const choice = { element: option };
  const isOffered = (timeoutMs: number) => poll(() => session.callPage("hasElement", choice), { until: Boolean, timeoutMs, intervalMs: session.settings.timing.pollIntervalMs });
  if (!await isOffered(0)) await clickTarget(session, field, control);
  if (!await isOffered(OPTION_TIMEOUT_MS)) {
    const { status } = await session.callPage("prepareType", field, "");
    if (status === "found") await session.replaceSelection(option);
  }
  await clickTarget(session, choice, control);
}

const handlers: StepHandlers = {
  goto: (session, url) => session.navigate(url),

  async click(session, target, { isTrial, control }) {
    const emptyFields = await clickTarget(session, target, control);
    if (emptyFields.length && !isTrial) throw new MissingInput(emptyFields);
  },

  async submit(session, { on, result }, context) {
    const before = await session.callPage("snapshot");
    const refusedBefore = session.monitor.refusedDialogs.length;
    await handlers.click(session, on, context);
    const { answer, view } = await readAnswer(session, before, refusedBefore);
    context.data[result] = answer;
    if (ASKS_BACK.test(answer) && await session.callPage("openWindow")) session.monitor.addNote("The page asks a question before it goes on; nothing is done until you click the answer");
    if (!context.isTrial) context.control.givenAnswer = { result, view, url: (await session.location()).url, isLast: true };
  },

  async fill(session, fields, context) {
    for (const [field, content] of Object.entries(fields)) {
      const { kind } = await locate(session, { field }, (wanted) => session.callPage("fieldKind", wanted));
      if (typeof content === "boolean") await handlers.tick(session, { field, on: content }, context);
      else if (kind === "choice") await handlers.select(session, { field, option: content }, context);
      else await handlers.type(session, { field, text: content, ...(content === "" && { clear: true as const }) }, context);
    }
  },

  async mouse(session, { on, ...options }, { control }) {
    await findPoint(session, on);
    await approvePayment(session, control, on);
    const { x, y } = await findPoint(session, on);
    await session.click(x, y, options);
  },

  async drop(session, { on, file }) {
    const { x, y } = await findPoint(session, on);
    await session.dropFile(file, x, y);
  },

  back: (session) => session.goBack(),

  traffic: (session, input, { data }) => reportTraffic(session, input, data),

  console: (session, input, { data }) => reportConsole(session, input, data),

  picture: (session, input, { data }) => savePicture(session, input, data),

  async type(session, { text = "", clear, slowly, ...target }, { isTrial, control }) {
    if (!text && !clear && !isTrial) {
      const { x, y } = await locate(session, target, (wanted) => session.callPage("prepareClick", wanted));
      if (control.passwordQuestion) return awaitBrowserPassword(session, target, { x: x!, y: y! }, control, control.passwordQuestion);
      throw new MissingInput([target.field]);
    }
    session.errors.beginAction();
    const { assigned, isSecret } = await locate(session, target, (wanted) => session.callPage("prepareType", wanted, text));
    if (isSecret && text) session.typedSecrets.add(text);
    if (!assigned) await session.replaceSelection(text, slowly);
    const actual = await session.callPage("typedValueMismatch", text);
    if (actual === "") throw new StepError(`Field "${target.field}" did not accept the text and is still empty${assigned ? "; write a date as 2027-01-31 and a time as 14:30" : ""}`);
    if (actual !== null) session.monitor.addNote(`Field "${target.field}" now contains "${actual}", not the typed text`);
  },

  async select(session, { option, ...target }, { control }) {
    session.errors.beginAction();
    const { isCustom } = await locate(session, target, (wanted) => session.callPage("selectOption", wanted, option));
    if (isCustom && Array.isArray(option)) throw new StepError(`Field "${target.field}" is a list of the site's own; choose its options one by one`);
    if (isCustom) return chooseFromCustomList(session, target, option as string, control);
    await session.settle();
  },

  async tick(session, { on = true, ...target }, { control }) {
    const wanted = on ? "checked" : "unchecked";
    await awaitAnswers(session);
    const { elementTimeoutMs: timeoutMs, pollIntervalMs: intervalMs, missingStableMs } = session.settings.timing;
    const readState = () => session.callPage("fieldContent", target);
    for (let attempt = 0; attempt < TICK_ATTEMPTS; attempt++) {
      await findPoint(session, target);
      const state = await poll(readState, { until: (content) => content !== null, timeoutMs, intervalMs });
      if (state === wanted) return;
      if (state !== "checked" && state !== "unchecked") throw new StepError(`Field "${target.field}" cannot be ticked`);
      await clickTarget(session, target, control);
      const quietFor = watchQuiet(session);
      const check = async () => ({ isReached: await readState() === wanted, isQuiet: await quietFor() >= missingStableMs });
      const { isReached } = await poll(check, { until: ({ isReached, isQuiet }) => isReached || isQuiet, timeoutMs, intervalMs });
      if (isReached) return;
    }
    throw new StepError(`Field "${target.field}" stayed ${on ? "unchecked" : "checked"}`);
  },

  async hover(session, target) {
    const { x, y } = await locate(session, target, (wanted) => session.callPage("prepareClick", wanted));
    await session.hover(x!, y!);
  },

  async script(session, { name, code }, { data }) {
    await awaitAnswers(session);
    const result = await session.runScript(code);
    if (result === undefined) throw new StepError("The script returned nothing; end it with `return` and a value");
    const text = typeof result === "string" ? result : JSON.stringify(result);
    data[name] = text.length > MAX_SCRIPT_RESULT ? `${text.slice(0, MAX_SCRIPT_RESULT)}… (${text.length} characters; return less)` : text;
  },

  dialog: async (session, answer) => session.monitor.answerNextDialog(answer),

  async press(session, key, { control }) {
    if (SENDING_KEY.test(key)) await approvePayment(session, control);
    await session.pressKey(key);
  },

  hold: (session, { key, ms }, { control }) => session.pressKey(key, () => control.rest(ms)),

  async scroll(session, destination) {
    session.errors.beginAction();
    await session.callPage("scroll", destination);
    await session.settle();
  },

  async upload(session, { file, ...target }) {
    await locate(session, target, (wanted) => session.callPage("prepareUpload", wanted));
    await session.attachFile(file);
  },

  async download(session, { name, ...target }, { data }) {
    const { x, y } = await locate(session, target, (wanted) => session.callPage("prepareClick", wanted));
    data[name] = await session.download(x!, y!);
  },

  async frame(session, name) {
    const { elementTimeoutMs, pollIntervalMs } = session.settings.timing;
    const isFound = await poll(() => session.frame.enter(name), { until: Boolean, timeoutMs: elementTimeoutMs, intervalMs: pollIntervalMs });
    if (!isFound) throw new StepError(`No iframe matches "${name}"`);
  },

  async collect(session, input, context) {
    await awaitAnswers(session);
    await collectRows(session, input, context, executeStep);
  },

  async archive(session, input, { data }) {
    await session.finishLoading();
    await archivePage(session, input, data);
  },

  links: (session, input, { data, control }) => checkLinks(session, input, data, control),

  document: (session, input, { data }) => readDocument(session, input, data),

  async drag(session, { from, to }) {
    const first = await findPoint(session, from);
    const seen = await findPoint(session, to);
    const source = await findPoint(session, from);
    const destination = source.x === first.x && source.y === first.y ? seen : await findPoint(session, to);
    await session.drag(source, destination);
  },

  request: (session, input, context) => checkApi(session, input, context),

  login: (session, input) => handleLogin(session, input),

  environment: (session, options) => session.environment.apply(options),

  network: (session, condition) => session.requests.setCondition(condition),

  async clipboard(session, { set, expect }) {
    if (set !== undefined) return session.clipboard.set(set);
    if (session.clipboard.text === undefined) throw new StepError("Give the page a clipboard first, with `clipboard.set` before goto");
    const { waitTimeoutMs: timeoutMs, pollIntervalMs: intervalMs } = session.settings.timing;
    const copied = await poll(async () => session.clipboard.text, { until: (text) => text === expect, timeoutMs, intervalMs });
    if (copied !== expect) throw new StepError(`The clipboard contains ${JSON.stringify(copied)}, not ${JSON.stringify(expect)}`);
  },

  socket: (session, fake) => session.sockets.add(fake),

  swipe: async (session, { direction, on }) => session.swipe(direction, on && await findPoint(session, on)),

  pinch: async (session, { scale, on }) => session.pinch(scale, on && await findPoint(session, on)),

  reference: (session, input, { data }) => checkReference(session, input, data),

  passkey: (session, state) => session.passkeys.set(state === "on"),

  mock: (session, { body = "", delayMs = 0, ...mock }) => session.requests.mock({ ...mock, body, delayMs }),

  async check(session, subject, { data }) {
    await session.finishLoading();
    const findings = await session.callPage(subject === "speed" ? "measureSpeed" : "auditAccessibility");
    data[subject] = findings.length ? findings : "No problems found";
  },

  async compare(session, input, { data }) {
    await session.finishLoading();
    data[input.name] = await compareWithBaseline(session, input);
  },

  screen: (session, name) => session.screen.use(name),

  async wait(session, { text, element, url, message, stableMs = 0, timeoutMs = session.settings.timing.waitTimeoutMs }) {
    if (message) await session.live.requireSupport();
    let lastView: string | undefined;
    const isUnchanged = async () => {
      const previous = lastView;
      lastView = await session.callPage("snapshot");
      return lastView === previous && !session.errors.isAwaitingAnswer(LONGEST_REQUEST_MS);
    };
    const isMet = async () => {
      if (text) return session.showsText(text);
      if (element) return isShown(session, element);
      if (message) return session.live.includes(message);
      if (url) return (await session.location()).url.includes(url);
      return isUnchanged();
    };
    let since: number | undefined;
    const isStable = async () => {
      since = await isMet() ? since ?? Date.now() : undefined;
      return since !== undefined && Date.now() - since >= stableMs;
    };
    const met = await poll(isStable, { until: Boolean, timeoutMs: timeoutMs + stableMs, intervalMs: session.settings.timing.pollIntervalMs });
    const awaited = text ?? element ?? url ?? message;
    if (!met && awaited === undefined) throw new StepError(`The page was still changing after ${timeoutMs} ms`);
    if (!met) throw new StepError(`Waited ${timeoutMs} ms but this did not appear${stableMs ? ` and stay for ${stableMs} ms` : ""}: ${JSON.stringify(awaited)}`);
  },

  async expect(session, { text, absent, field, value, selector, count, nth }, context) {
    if (text !== undefined) return handlers.wait(session, { text }, context);
    await awaitAnswers(session);
    const { waitTimeoutMs: timeoutMs, pollIntervalMs: intervalMs } = session.settings.timing;
    if (absent !== undefined) {
      const isPresent = await poll(() => session.showsText(absent), { until: (present) => !present, timeoutMs, intervalMs });
      if (isPresent) throw new StepError(`${JSON.stringify(absent)} should not be on the page, but it is`);
    } else if (field !== undefined) {
      const content = await poll(() => session.callPage("fieldContent", { field, nth }), { until: (current) => current === value, timeoutMs, intervalMs });
      if (content !== value) throw new StepError(`Field "${field}" ${content === null ? "was not found" : "does not contain the expected value"}`);
    } else {
      const found = await poll(() => session.callPage("countVisible", selector!), { until: (current) => current === count, timeoutMs, intervalMs });
      if (found !== count) throw new StepError(`Expected ${count} of ${selector}, found ${found}`);
    }
  },

  async when(session, { text, element, steps, timeoutMs = WHEN_TIMEOUT_MS }, context) {
    const isPresent = await poll(() => (text ? session.callPage("hasText", text) : isShown(session, element!)), {
      until: Boolean,
      timeoutMs,
      intervalMs: session.settings.timing.pollIntervalMs,
    });
    if (isPresent) await performAll(session, steps, context, executeStep);
    else session.monitor.addNote(`Skipped the steps for ${JSON.stringify(text ?? element)}, which did not show up`);
  },

  async read(session, { name, ...request }, { data, isTrial }) {
    const { elementTimeoutMs, pollIntervalMs } = session.settings.timing;
    const { text, section, selector, maxLength } = request;
    if ((text ?? section ?? selector) === undefined) {
      const view = await readStableView(session);
      data[name] = cutText(view, maxLength);
      if (!isTrial && data[name] === view) session.lastView = view;
      return;
    }
    await awaitAnswers(session);
    const value = await poll(() => session.callPage("read", request), {
      until: (content) => content !== null,
      timeoutMs: elementTimeoutMs,
      intervalMs: pollIntervalMs,
    });
    if (value === null) throw new StepError(`Nothing to read for ${JSON.stringify(request)}`);
    data[name] = value;
  },

  ask: (_session, { question, name }, { control }) => control.ask(question, name),

  capture: (session, input, context) => captureJob(session, input, context),

  repeat: (session, input, context) => repeatSteps(session, input, context, executeStep),
};

function perform(session: Session, step: Step, context: StepContext): Promise<void> {
  const [name, input] = Object.entries(step)[0] as [StepName, never];
  return handlers[name](session, input, context);
}

async function performRepaired(session: Session, step: Step, context: StepContext, memory: TargetMemory): Promise<void> {
  const { currentStep } = context.control;
  session.onLocated = (target) => memory.note(session, currentStep, target);
  try {
    await perform(session, step, context);
  } catch (error) {
    if (!(error instanceof MissingTarget)) throw error;
    const repaired = await memory.repair(session, currentStep, step, error.target);
    if (!repaired) throw error;
    await performRepaired(session, repaired, context, memory);
  } finally {
    session.onLocated = undefined;
  }
}

export function executeStep(session: Session, step: Step, context: StepContext): Promise<void> {
  const { memory } = context.control;
  return memory && !CONTAINERS.some((kind) => kind in step) ? performRepaired(session, step, context, memory) : perform(session, step, context);
}
