import { readFile } from "node:fs/promises";
import type { Session } from "../browser/session.js";
import { renderCsv } from "../shared/csv.js";
import { NamedFiles } from "../shared/named-files.js";
import { poll } from "../shared/time.js";
import type { Row } from "../page/page-api.js";
import { compareRows, findRowProblems, type RowChanges } from "./row-checks.js";
import { describeTotals, selectRows } from "./column-totals.js";
import { tidyColumns } from "./labelled-text.js";
import { performNested, resumable, type Perform } from "./nested-steps.js";
import { watchQuiet } from "./page-view.js";
import { StepError, type ReportData } from "./report.js";
import type { StepContext } from "./step-handlers.js";
import type { Step } from "./steps.js";

type CollectInput = Extract<Step, { collect: unknown }>["collect"];
type SourcePage = { url: string; collectedAt: string; rows: number };
type SavedRows = { pages: SourcePage[]; problems?: string[]; rows: Row[] };

const SAMPLE_ROWS = 3;
const SAMPLE_LENGTH = 300;
const MAX_CHANGES = 10;
const DEFAULT_PAGES = 20;
const DEFAULT_REDRAWS = 1_000;
const DEFAULT_WAIT_MS = 1_000;
const REDRAW_WAIT_MS = 200;
const END_OF_LIST_MS = 3_000;
const END_OF_LOCAL_LIST_MS = 1_000;
const END_WITHOUT_REQUEST_MS = 1_500;
const REDRAW_POLL_MS = 25;
const MAX_SCROLL_RETRIES = 2;
const PAGE_NUMBER = /^\d{1,4}$/;

const isSame = (first: Row[], second: Row[]) => JSON.stringify(first) === JSON.stringify(second);
const continues = (previous: Row[], current: Row[]) => current.length > previous.length && isSame(previous, current.slice(0, previous.length));

const dropsRows = (previous: Row[], current: Row[]) => current.length < previous.length || !current.some((row) => isSame([row], [previous[0]]));

function joinOverlapping(collected: Row[], shown: Row[]): Row[] {
  let overlap = Math.min(collected.length, shown.length);
  while (overlap && !isSame(collected.slice(-overlap), shown.slice(0, overlap))) overlap--;
  return [...collected, ...shown.slice(overlap)];
}

function nextOnPage(next: CollectInput["next"], page: number): CollectInput["next"] {
  if (next === undefined || next === "scroll") return next;
  const kind = (["button", "link", "element"] as const).find((key) => PAGE_NUMBER.test(next[key] ?? ""));
  return kind ? { ...next, [kind]: String(Number(next[kind]) + page - 1) } : next;
}

async function findNext(session: Session, next: CollectInput["next"]): Promise<"ready" | "missing" | "none"> {
  if (next === undefined) return "none";
  if (next === "scroll") return "ready";
  const { status } = await session.callPage("prepareClick", next);
  if (status === "missing") return "missing";
  return status === "disabled" ? "none" : "ready";
}

async function findLastRows(files: NamedFiles, name: string): Promise<SavedRows | undefined> {
  for (const path of await files.readEarlier(name, ".json")) {
    const saved: SavedRows | undefined = await readFile(path, "utf8").then(JSON.parse).catch(() => undefined);
    if (saved?.rows && !saved.problems) return saved;
  }
  return undefined;
}

function describeChanges(last: SavedRows, { added, removed, changed }: RowChanges): string[] {
  const samples = [
    ...changed.map(({ before, after }) => `changed ${JSON.stringify(before)} to ${JSON.stringify(after)}`),
    ...added.map((row) => `added ${JSON.stringify(row)}`),
    ...removed.map((row) => `removed ${JSON.stringify(row)}`),
  ];
  return [
    `since ${last.pages[0].collectedAt}: ${added.length} added, ${removed.length} removed, ${changed.length} changed`,
    ...samples.slice(0, MAX_CHANGES).map((sample) => sample.slice(0, SAMPLE_LENGTH)),
  ];
}

export async function collectRows(session: Session, input: CollectInput, context: StepContext, perform: Perform): Promise<void> {
  const { name, next, maxRows = Infinity, waitMs, like, table, rows: selector, columns } = input;
  const { control, data } = context;
  const { elementTimeoutMs, missingStableMs, waitTimeoutMs, pollIntervalMs: intervalMs } = session.settings.timing;
  let pattern: string | undefined;
  const extract = async (): Promise<Row[] | null> => {
    const rows = await session.callPage("extractRows", { like, pattern, table, rows: selector, columns });
    return rows?.map((cells) => Object.fromEntries(cells)) ?? null;
  };
  const hasRows = (rows: Row[] | null) => Boolean(rows?.length);
  const pages: SourcePage[] = [];
  let collected: Row[] = [];
  let ending = "";
  let keepsOnlyVisible = false;
  let sentForPage = 0;
  let asksOnEveryPage = true;
  const startedAt = Date.now();
  const sentBefore = session.errors.sentRequests;
  const isLocal = () => session.errors.sentRequests === sentBefore;
  const pageLimit = () => input.maxPages ?? (keepsOnlyVisible ? DEFAULT_REDRAWS : DEFAULT_PAGES);
  const quietFor = watchQuiet(session);
  const attempt = async () => {
    const rows = await extract();
    return { rows, isFinal: hasRows(rows) || await quietFor() >= missingStableMs };
  };
  let shown = (await resumable(control, () => poll(attempt, { until: ({ isFinal }) => isFinal, timeoutMs: elementTimeoutMs, intervalMs }))).rows ?? [];
  if (!shown.length) throw new StepError(`Nothing to collect for ${JSON.stringify(like ?? selector ?? `table ${table ?? 1}`)}; the texts that repeat on this page are in`, await session.callPage("suggestRows"));

  const otherTables = like === undefined && selector === undefined ? await resumable(control, () => session.callPage("describeOtherTables", table ?? 1)) : null;
  if (like !== undefined && next !== undefined) pattern = await resumable(control, () => session.callPage("listPattern", like)) ?? undefined;

  async function awaitNewRows(previous: Row[]): Promise<Row[]> {
    const startedAt = Date.now();
    const asksNothing = () => pages.length > 1 && asksOnEveryPage && session.errors.sentRequests === sentForPage;
    const longest = () => (isLocal() ? END_OF_LOCAL_LIST_MS : asksNothing() ? END_WITHOUT_REQUEST_MS : END_OF_LIST_MS);
    const isOver = () => next === "scroll" && Date.now() - startedAt >= longest() && !session.errors.isFetching;
    const rows = await resumable(control, () => poll(extract, { until: (current) => isOver() || (hasRows(current) && !isSame(previous, current!)), timeoutMs: waitTimeoutMs, intervalMs: keepsOnlyVisible ? REDRAW_POLL_MS : intervalMs }));
    return rows ?? [];
  }

  const first = shown;
  let askedAt = startedAt;
  for (;;) {
    const { url } = await resumable(control, () => session.location());
    const known = collected.length;
    if (keepsOnlyVisible) collected = joinOverlapping(collected, shown);
    else collected = next === "scroll" || continues(collected, shown) ? shown : [...collected, ...shown];
    pages.push({ url, collectedAt: new Date().toISOString(), rows: collected.length - known });
    if (pages.length >= pageLimit() || collected.length >= maxRows) break;
    const target = nextOnPage(next, pages.length);
    const following = await resumable(control, () => findNext(session, target));
    if (following === "missing" && pages.length > 1 && target !== next) ending = ` (up to the last page number shown, ${pages.length})`;
    if (following === "missing" && pages.length === 1) ending = ` (only this page: ${JSON.stringify(next)} is not on it; if there are more pages, name what leads to them as the page view shows it)`;
    if (following !== "ready") break;
    const pause = waitMs ?? (keepsOnlyVisible ? REDRAW_WAIT_MS : DEFAULT_WAIT_MS);
    await control.rest(isLocal() ? 0 : Math.max(0, pause - (Date.now() - askedAt)));
    askedAt = Date.now();
    sentForPage = session.errors.sentRequests;
    const unansweredBefore = session.errors.unansweredRequests;
    await performNested(session, next === "scroll" ? { scroll: keepsOnlyVisible ? "down" : "bottom" } : { click: target as Exclude<typeof target, "scroll" | undefined> }, context, perform);
    const previous = shown;
    let latest = await awaitNewRows(previous);
    const isUnanswered = () => next === "scroll" && latest.length > 0 && isSame(previous, latest) && session.errors.unansweredRequests > unansweredBefore;
    for (let retry = 0; retry < MAX_SCROLL_RETRIES && isUnanswered(); retry++) {
      await performNested(session, { scroll: "up" }, context, perform);
      await performNested(session, { scroll: keepsOnlyVisible ? "down" : "bottom" }, context, perform);
      latest = await awaitNewRows(previous);
    }
    const hasMore = latest.length > 0 && !isSame(previous, latest);
    if (hasMore) asksOnEveryPage &&= session.errors.sentRequests > sentForPage;
    if (!hasMore) {
      if (!latest.length) ending = " (stopped: the list could not be found any more, so rows may be missing)";
      else if (isUnanswered()) ending = " (stopped: the site did not answer when more rows were asked for, so rows may be missing)";
      else if (next !== "scroll") ending = " (stopped: the next page showed no new rows)";
      break;
    }
    if (next === "scroll" && !keepsOnlyVisible && dropsRows(previous, latest)) {
      keepsOnlyVisible = true;
      collected = [];
      pages.length = 0;
      await performNested(session, { scroll: "top" }, context, perform);
      shown = await resumable(control, () => poll(extract, { until: (rows) => hasRows(rows) && isSame(first, rows!.slice(0, first.length)), timeoutMs: waitTimeoutMs, intervalMs })) ?? latest;
    } else shown = latest;
  }

  if (next === undefined && like === undefined) {
    const rest = await session.callPage("findRest");
    if (rest && collected.length < maxRows) ending = ` (only this page: ${rest})`;
  }
  const emptyColumns = selector === undefined ? [] : Object.keys(columns ?? {}).filter((column) => collected.every((row) => !row[column]));
  if (emptyColumns.length && emptyColumns.length === Object.keys(columns ?? {}).length) {
    throw new StepError(`Every column is empty in all ${collected.length} rows: ${JSON.stringify(columns)}`, [`a row holds ${await session.callPage("describeParts", selector!)}`]);
  }
  if (emptyColumns.length) session.monitor.addNote(`collect "${name}": ${emptyColumns.map((column) => `"${column}" (${columns![column]})`).join(", ")} is empty in every row; a row holds ${await session.callPage("describeParts", selector!)}`);
  const all = like === undefined ? collected.slice(0, maxRows) : tidyColumns(collected.slice(0, maxRows));
  const wanted = [...Object.keys(input.where ?? {}), ...(input.sort ? [input.sort in all[0] ? input.sort : input.sort.replace(/^-/, "")] : [])];
  const unknown = wanted.find((column) => !(column in all[0]));
  if (unknown !== undefined) throw new StepError(`There is no column "${unknown}"`, Object.keys(all[0]));
  const rows = selectRows(all, input.where, input.sort);
  const { title } = await session.location();
  const files = new NamedFiles(session.settings.data.directory, "data", "");
  const last = input.compareWithLast ? await findLastRows(files, name) : undefined;
  const changes = last && compareRows(last.rows, rows, input.key);
  if (changes && (changes.added.length || changes.removed.length || changes.changed.length)) control.changes.push(...describeChanges(last!, changes));
  const problems = findRowProblems(all, input);
  const path = await files.writeNew(name, {
    ".csv": renderCsv(rows),
    ".json": `${JSON.stringify({ name, title, pages, ...(problems.length && { problems }), ...(changes && { changes }), rows }, null, 2)}\n`,
  });
  if (pages.length >= pageLimit() && next !== undefined) ending = " (stopped at maxPages)";
  data[name] = [
    `${input.where ? `${rows.length} of ${all.length}` : rows.length} rows from ${pages.length} pages${ending}`,
    `${path}.csv and .json`,
    ...(otherTables ? [otherTables] : []),
    ...describeTotals(rows, input.key),
    ...(changes ? describeChanges(last!, changes) : rows.slice(0, input.sample ?? SAMPLE_ROWS).map((row) => JSON.stringify(row).slice(0, SAMPLE_LENGTH))),
  ];
  if (problems.length) throw new StepError(`The collected rows of "${name}" are not as expected: ${problems.join("; ")}`);
}
