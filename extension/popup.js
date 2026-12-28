const DEFAULT_PORT = 47_653;
const REFRESH_MS = 700;

const TEXTS = {
  tr: {
    offline: "Tekmil çalışmıyor.", offlineHelp: "Tekmil bilgisayarında kurulu değil ya da bu tarayıcıya tanıtılmamış. Kurulum komutunu bir kez çalıştır.",
    jobs: "Kayıtlı işler", noJobs: "Henüz kayıtlı iş yok.", run: "Çalıştır",
    record: "Yeni iş kaydet", recordHelp: "Bu sekmede yaptıkların kaydedilir. Şifreler kaydedilmez.", name: "İşin adı", browserPassword: "Boşsa tarayıcının kayıtlı şifresi", search: "İş ara", here: "Bu sitede", other: "Diğer", seconds: "sn", details: "Tam ayrıntı", noDetails: "Bu çalışmanın ayrıntı sayfası artık yok.", pictures: "Fotoğraf çek", video: "Video kaydet", keep: "Geçmiş süresi", days: (count) => (count ? `${count} gün` : "Tutma"), noSteps: "Bu çalışmanın adımları kaydedilmemiş.", noMatch: "Bu adla iş yok.", script: "Playwright kodu", guide: "Rehber", changed: "Sonuç değişti", collected: "Tablo kaydedildi.", past: (isDone, hasChanged) => (isDone ? (hasChanged ? "Tamamlandı, sonuç değişti" : "Tamamlandı") : "Tamamlanamadı"), start: "Kaydı başlat",
    recording: (name, count) => `"${name}" kaydediliyor · ${count} adım`, save: "Bitir ve kaydet", cancel: "Vazgeç",
    running: (name, count, total) => `"${name}" çalışıyor · ${count}/${total}`, starting: "Başlıyor…", approve: "Devam et", stop: "İşi bitir",
    done: (name) => `"${name}" tamamlandı.`, saved: (name) => `"${name}" kaydedildi.`, failed: (name) => `"${name}" tamamlanamadı.`, close: "Tamam",
    problems: { table: "Seçtiğin yer bir tablonun içinde değil.", busy: "Şu an başka bir iş sürüyor.", exists: "Bu adla bir iş var. Başka bir ad yaz.", page: "Bu sayfa kaydedilemez. Bir web sitesi aç.", empty: "Kaydedilecek bir işlem yapılmadı.", attached: "Bu sekmeyi geliştirici araçları ya da başka bir eklenti kullanıyor. Onu kapatıp yeniden dene.", link: "Tekmil'e bağlanılamadı. Yeniden dene.", name: "Ad harf ya da rakamla başlamalı; harf, rakam, boşluk, - ve _ kullanılabilir." },
  },
  en: {
    offline: "Tekmil is not running.", offlineHelp: "Tekmil is not installed on this computer or this browser does not know it yet. Run the installation command once.",
    jobs: "Saved jobs", noJobs: "No saved jobs yet.", run: "Run",
    record: "Record a new job", recordHelp: "What you do in this tab is recorded. Passwords are not.", name: "Name of the job", browserPassword: "Empty: your browser's saved password", search: "Search jobs", here: "On this site", other: "Other", seconds: "s", details: "Full details", noDetails: "The details of this run are no longer here.", pictures: "Take pictures", video: "Record a video", keep: "Keep history", days: (count) => (count ? `${count} days` : "Do not keep"), noSteps: "The steps of this run were not kept.", noMatch: "No job with this name.", script: "Playwright code", guide: "Guide", changed: "The result changed", collected: "The table is saved.", past: (isDone, hasChanged) => (isDone ? (hasChanged ? "Done, the result changed" : "Done") : "Not finished"), start: "Start recording",
    recording: (name, count) => `Recording "${name}" · ${count} steps`, save: "Finish and save", cancel: "Discard",
    running: (name, count, total) => `Running "${name}" · ${count}/${total}`, starting: "Starting…", approve: "Continue", stop: "End the run",
    done: (name) => `"${name}" is done.`, saved: (name) => `"${name}" is saved.`, failed: (name) => `"${name}" could not be finished.`, close: "OK",
    problems: { table: "What you selected is not inside a table.", busy: "Another job is running now.", exists: "A job with this name exists. Choose another name.", page: "This page cannot be recorded. Open a website.", empty: "You did nothing that could be recorded.", attached: "Developer tools or another extension is using this tab. Close it and try again.", link: "Could not connect to Tekmil. Try again.", name: "Start the name with a letter or digit; use letters, digits, spaces, - and _." },
  },
};

const port = Number(new URLSearchParams(location.search).get("port")) || DEFAULT_PORT;
const address = `127.0.0.1:${port}`;
const view = document.getElementById("view");
const isValidName = (name) => /^[\p{L}\p{N}][\p{L}\p{N} _-]{0,59}$/u.test(name);

let texts = TEXTS[navigator.language.startsWith("tr") ? "tr" : "en"];
let shown = "";
let hasTriedStart = false;

async function ask(path, input = null) {
  const response = await fetch(`http://${address}/${path}`, { method: "POST", body: JSON.stringify(input) });
  const answer = await response.json();
  if (!response.ok) throw new Error(answer.problem);
  return answer;
}

function make(tag, properties = {}, ...children) {
  const element = Object.assign(document.createElement(tag), properties);
  element.append(...children);
  return element;
}

const describeProblem = (reason = "") => texts.problems[reason] ?? (/already attached/.test(reason) ? texts.problems.attached : /Cannot (?:access|attach)/.test(reason) ? texts.problems.page : reason);
const makeProblem = () => make("p", { className: "problem", hidden: true });

async function start(order, problem, button) {
  button.disabled = true;
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const { ticket } = await ask("order", order);
    const isOpen = await chrome.runtime.sendMessage({ address: `${address}/${ticket}`, isAllowed: true, tabId: order.kind === "record" ? tab.id : undefined });
    if (!isOpen) throw new Error("link");
    await refresh();
  } catch ({ message }) {
    button.disabled = false;
    problem.textContent = describeProblem(message);
    problem.hidden = false;
  }
}

const command = (name) => ask("command", name).then(refresh, refresh);

function makeForm(parts, order, buttonText) {
  const problem = makeProblem();
  const button = make("button", { className: "main", textContent: buttonText });
  const form = make("form", {}, ...parts, problem, button);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const wanted = order();
    if (isValidName(wanted.name)) return start(wanted, problem, button);
    problem.textContent = texts.problems.name;
    problem.hidden = false;
  });
  return form;
}

async function save(name, format, problem) {
  try {
    const { file, content } = await ask("export", { name, format });
    const url = URL.createObjectURL(new Blob([content], { type: "text/plain;charset=utf-8" }));
    make("a", { href: url, download: file }).click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  } catch ({ message }) {
    problem.textContent = describeProblem(message);
    problem.hidden = false;
  }
}

function makeExports(name) {
  const problem = makeProblem();
  const buttons = [[texts.guide, "guide"], [texts.script, "playwright"]].map(([text, format]) => {
    const button = make("button", { type: "button", textContent: text });
    button.addEventListener("click", () => save(name, format, problem));
    return button;
  });
  return [make("div", { className: "row" }, ...buttons), problem];
}

const describeTime = (at) => new Date(at).toLocaleString(document.documentElement.lang, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

const makeHistory = (runs) => make("ul", { className: "history" }, ...runs.map(makePastRun));

const describeStep = ({ text, state, ms }) => `${{ done: "✓", failed: "✕" }[state] ?? "–"} ${text}${ms === null ? "" : ` · ${(ms / 1_000).toLocaleString(document.documentElement.lang, { maximumFractionDigits: 1 })} ${texts.seconds}`}`;

async function openDetails(id, problem) {
  try {
    const { path } = await ask("details", id);
    await chrome.tabs.create({ url: `http://${address}/${path}` });
  } catch {
    problem.textContent = texts.noDetails;
    problem.hidden = false;
  }
}

function makeDetailsLink(id) {
  const problem = makeProblem();
  const link = make("button", { type: "button", className: "link", textContent: texts.details });
  link.addEventListener("click", () => openDetails(id, problem));
  return [link, problem];
}

function makePastRun({ id, at, isDone, hasChanged, reason, lines, steps = [] }) {
  const details = make("div", { className: "details", hidden: true },
    ...(reason ? [make("p", { className: "problem", textContent: reason })] : []),
    makeLines(steps.length ? steps.map(describeStep) : [texts.noSteps]),
    ...(lines.length ? [makeLines(lines)] : []),
    ...(id ? makeDetailsLink(id) : []));
  const title = make("button", { type: "button", className: isDone ? "quiet" : "problem", ariaExpanded: "false", textContent: `${isDone ? "✓" : "✕"} ${describeTime(at)} · ${texts.past(isDone, hasChanged)}` });
  title.addEventListener("click", () => {
    details.hidden = !details.hidden;
    title.ariaExpanded = String(!details.hidden);
  });
  return make("li", {}, title, details);
}

function makeJob({ name, inputs, runs }) {
  const fields = inputs.map((input) => ({ name: input.name, field: make("input", { type: input.isSecret ? "password" : "text", autocomplete: "off", required: !input.isSecret, placeholder: input.isSecret ? texts.browserPassword : "" }) }));
  const proof = ["pictures", "video"].map((kind) => ({ kind, box: make("input", { type: "checkbox" }) }));
  const choices = make("div", { className: "row" }, ...proof.map(({ kind, box }) => make("label", { className: "choice" }, box, texts[kind])));
  const form = makeForm([...fields.map(({ name: label, field }) => make("label", {}, label, field)), choices], () => ({
    proof: Object.fromEntries(proof.map(({ kind, box }) => [kind, box.checked])),
    kind: "run",
    name,
    inputs: Object.fromEntries(fields.filter(({ field }) => field.value).map(({ name: key, field }) => [key, field.value])),
  }), texts.run);
  form.append(...makeExports(name), ...(runs.length ? [makeHistory(runs)] : []));
  form.hidden = true;
  const title = make("button", { type: "button", textContent: name, ariaExpanded: "false" });
  if (runs[0]?.isDone === false) title.append(make("span", { className: "problem", textContent: " ✕", title: runs[0].reason ?? "" }));
  title.addEventListener("click", () => {
    form.hidden = !form.hidden;
    title.ariaExpanded = String(!form.hidden);
    if (!form.hidden) (fields[0]?.field ?? form.querySelector("button")).focus();
  });
  return Object.assign(make("li", {}, title, form), { start: () => (fields.some(({ field }) => field.required) ? form.hidden && title.click() : form.requestSubmit()) });
}

const toKey = (text) => text.toLocaleLowerCase("tr").normalize("NFKD").replace(/\p{M}/gu, "").replaceAll("ı", "i");

function makeJobList(jobs, site) {
  const groups = Map.groupBy(jobs.toSorted((first, second) => first.name.localeCompare(second.name, "tr")), (job) => job.site);
  const order = [...groups.keys()].sort((first, second) => (second === site) - (first === site) || !first - !second || first.localeCompare(second));
  const sections = order.map((key) => {
    const items = groups.get(key).map((job) => ({ key: toKey(`${job.name} ${job.site}`), item: makeJob(job) }));
    const heading = make("h3", { textContent: key && key === site ? `${texts.here} · ${key}` : key || texts.other });
    return { items, section: make("section", {}, heading, make("ul", {}, ...items.map(({ item }) => item))) };
  });
  const empty = make("p", { className: "quiet", textContent: texts.noMatch, hidden: true });
  const search = make("input", { type: "search", placeholder: texts.search, ariaLabel: texts.search, autofocus: true });
  const listFound = () => sections.flatMap(({ items }) => items).filter(({ item }) => !item.hidden);
  search.addEventListener("input", () => {
    for (const { items, section } of sections) {
      for (const { key, item } of items) item.hidden = !key.includes(toKey(search.value.trim()));
      section.hidden = items.every(({ item }) => item.hidden);
    }
    empty.hidden = listFound().length > 0;
  });
  search.addEventListener("keydown", ({ key }) => {
    if (key === "Enter" && search.value.trim()) listFound()[0]?.item.start();
  });
  return [search, make("div", { className: "jobs" }, ...sections.map(({ section }) => section), empty)];
}

const HISTORY_DAYS = [7, 30, 90, 365, 0];

function makeHistoryChoice(current) {
  const values = [...new Set([...HISTORY_DAYS, current])].sort((first, second) => !first - !second || first - second);
  const choice = make("select", {}, ...values.map((days) => make("option", { value: days, textContent: texts.days(days), selected: days === current })));
  choice.addEventListener("change", () => ask("history", Number(choice.value)).then(refresh, refresh));
  return make("label", { className: "choice quiet keep" }, texts.keep, choice);
}

function showHome({ jobs, site, historyDays }) {
  const name = make("input", { maxLength: 60, required: true, autocomplete: "off" });
  view.replaceChildren(
    make("h2", { textContent: texts.jobs }),
    ...(jobs.length ? makeJobList(jobs, site) : [make("p", { className: "quiet", textContent: texts.noJobs })]),
    make("h2", { textContent: texts.record }),
    make("p", { className: "quiet", textContent: texts.recordHelp }),
    makeForm([make("label", {}, texts.name, name)], () => ({ kind: "record", name: name.value.trim() }), texts.start),
    ...(jobs.length ? [makeHistoryChoice(historyDays)] : []),
  );
  view.querySelector("[type=search]")?.focus();
}

function makeButtons(...buttons) {
  return make("div", { className: "row" }, ...buttons.map(([text, name, isMain]) => {
    const button = make("button", { type: "button", textContent: text, className: isMain ? "main" : "" });
    button.addEventListener("click", () => {
      button.disabled = true;
      void command(name);
    });
    return button;
  }));
}

const makeLines = (lines) => make("p", { className: "quiet", textContent: lines.join("\n") });

function showWork({ kind, name, count, total, lines = [], question }) {
  if (kind === "start") return view.replaceChildren(make("p", { textContent: texts.starting }));
  if (kind === "record") return view.replaceChildren(make("p", { textContent: texts.recording(name, count) }), makeLines(lines), makeButtons([texts.save, "finish", true], [texts.cancel, "cancel"]));
  view.replaceChildren(make("p", { textContent: texts.running(name, count, total) }), question ? make("p", { textContent: question }) : makeLines(lines), makeButtons(...(question ? [[texts.approve, "approve", true]] : []), [texts.stop, "refuse"]));
}

function showOutcome({ kind, name, isDone, reason, hasChanged, lines }) {
  const success = { record: texts.saved, collect: () => texts.collected }[kind] ?? texts.done;
  const title = isDone ? `${success(name)}${hasChanged ? ` ${texts.changed}.` : ""}` : name && texts.failed(name);
  view.replaceChildren(...(title ? [make("p", { textContent: title })] : []), ...(reason ? [make("p", { className: "problem", textContent: describeProblem(reason) })] : []), makeLines(lines), makeButtons([texts.close, "dismiss", true]));
}

function show(state) {
  const { language, jobs, site, historyDays, work, outcome } = state;
  texts = TEXTS[language] ?? texts;
  document.documentElement.lang = language;
  if (work) return showWork(work);
  if (outcome) return showOutcome(outcome);
  showHome({ jobs, site, historyDays });
}

async function findSite() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return /^https?:/.test(tab?.url ?? "") ? new URL(tab.url).host : undefined;
}

async function refresh() {
  let state = await ask("state").catch(() => undefined);
  if (!state && !hasTriedStart) {
    hasTriedStart = true;
    if (await chrome.runtime.sendMessage({ isStart: true })) state = await ask("state").catch(() => undefined);
  }
  if (state) hasTriedStart = false;
  if (state) state.site = await findSite();
  const next = JSON.stringify(state ?? null);
  if (next === shown) return;
  shown = next;
  if (state) return show(state);
  view.replaceChildren(make("p", { textContent: texts.offline }), make("p", { className: "quiet", textContent: texts.offlineHelp }));
}

async function keepFresh() {
  await refresh();
  setTimeout(keepFresh, REFRESH_MS);
}

chrome.action.setBadgeText({ text: "" });
void keepFresh();
