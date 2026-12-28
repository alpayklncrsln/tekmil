import type { Language } from "../timeline/step-label.js";
import { THEME } from "../timeline/theme.js";
import { maskSecrets } from "../shared/mask.js";
import { describeData } from "./data-lines.js";
import { escapeHtml, STATE_MARKS } from "./html-text.js";
import { PLAYER_SCRIPT, PLAYER_STYLES, renderRecording } from "./recording-player.js";
import type { RecordedStep, RunRecord } from "./run-record.js";

const TEXT = {
  tr: { title: "Tekmil test raporu", passed: "geçti", failed: "kaldı", seconds: "sn", screenshot: "Son ekran görüntüsü", locale: "tr-TR" },
  en: { title: "Tekmil test report", passed: "passed", failed: "failed", seconds: "s", screenshot: "Last screenshot", locale: "en-US" },
};

const STYLES = `
  body { max-width: 900px; margin: 0 auto; padding: 32px 20px; background: var(--page); color: var(--text); }
  h1 { margin: 0; font-size: 22px; }
  header p { margin: 4px 0 24px; color: var(--muted); }
  article { margin-bottom: 12px; border: 1px solid var(--line); border-radius: 12px; overflow: hidden; }
  article > details > summary { display: flex; gap: 10px; padding: 14px 16px; cursor: pointer; font-weight: 600; }
  article time { margin-left: auto; color: var(--muted); font-weight: 400; }
  ol { margin: 0; padding: 0 16px 14px; list-style: none; }
  li { padding: 6px 0; }
  .done > b, .passed { color: var(--done); }
  .failed > b, .failed-run { color: var(--failed); }
  pre { margin: 6px 0 0 18px; padding: 10px; border-radius: 8px; background: var(--raised); font: 12px/1.5 ui-monospace, monospace; white-space: pre-wrap; overflow-wrap: anywhere; }
  li time { color: var(--muted); font-size: 12px; }
  pre.result { margin: 0 16px 16px; }
  video { display: block; width: calc(100% - 32px); margin: 0 16px 16px; border-radius: 8px; }
  img { display: block; max-width: calc(100% - 32px); margin: 0 16px 16px; border: 1px solid var(--line); border-radius: 8px; }
`;

export function renderHtmlReport(records: RunRecord[], language: Language, title?: string): string {
  const text = { ...TEXT[language], ...(title && { title: escapeHtml(title) }) };
  const isSingle = title !== undefined;
  const formatDuration = (ms: number) => `${(ms / 1_000).toLocaleString(text.locale, { maximumFractionDigits: 1 })} ${text.seconds}`;
  const renderStep = ({ label, state, durationMs, problems }: RecordedStep) =>
    `<li class="${state}"><b>${STATE_MARKS[state]}</b> ${escapeHtml(label)}${durationMs ? ` <time>${formatDuration(durationMs)}</time>` : ""}${problems.map((problem) => `<pre>${escapeHtml(problem)}</pre>`).join("")}</li>`;
  const renderResult = (lines: string[]) => (lines.length ? `<pre class="result">${escapeHtml(lines.map(maskSecrets).join("\n"))}</pre>` : "");
  const renderRecord = ({ name, report, steps, durationMs, screenshot, recording, video }: RunRecord) => {
    const isPassed = report.status === "done";
    const isOpen = !isPassed || ((recording || video || isSingle) && records.length === 1);
    return `<article><details${isOpen ? " open" : ""}><summary><span class="${isPassed ? "passed" : "failed-run"}">${isPassed ? "✓" : "✕"}</span>${escapeHtml(name)}<time>${formatDuration(durationMs)}</time></summary>`
      + `<ol>${steps.map(renderStep).join("")}</ol>${isSingle ? renderResult(describeData(report.data)) : ""}${video ? `<video controls src="${escapeHtml(video)}"></video>` : ""}${recording ? renderRecording(recording, language) : ""}${screenshot ? `<img alt="${text.screenshot}" src="data:image/png;base64,${screenshot}">` : ""}</details></article>`;
  };
  const passed = records.filter(({ report }) => report.status === "done").length;
  const isRecorded = records.some(({ recording }) => recording);
  return `<!doctype html><html lang="${language}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${text.title}</title><style>${THEME}${STYLES}${isRecorded ? PLAYER_STYLES : ""}</style></head>`
    + `<body><header><h1>${text.title}</h1><p>${isSingle ? "" : `${passed} ${text.passed}, ${records.length - passed} ${text.failed} · `}${new Date().toLocaleString(text.locale)}</p></header>${records.map(renderRecord).join("")}${isRecorded ? PLAYER_SCRIPT : ""}</body></html>`;
}
