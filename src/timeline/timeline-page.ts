import { ICON_ADDRESS } from "../shared/icon.js";
import { describeStep } from "./step-label.js";
import { THEME } from "./theme.js";
import { runTimelineApp, type TimelineOptions } from "./timeline-app.js";

const STYLES = `
  @property --angle { syntax: "<angle>"; inherits: false; initial-value: 0deg; }
  main { display: grid; gap: 12px; max-width: 1600px; margin: 0 auto; padding: 4px; }
  #browser { align-self: start; min-width: 0; border: 1px solid var(--line); border-radius: 12px; background: var(--surface); overflow: hidden; }
  #bar { display: flex; align-items: center; gap: 4px; padding: 6px; border-bottom: 1px solid var(--line); }
  #bar button { width: 32px; padding: 0; border-color: transparent; font-size: 16px; }
  #address { flex: 1; min-width: 0; padding: 0 4px; overflow: hidden; color: var(--muted); font-size: 13px; text-overflow: ellipsis; white-space: nowrap; }
  #screen:not([src]) { width: 100%; }
  #screen { display: block; max-width: 100%; max-height: 600px; margin: auto; aspect-ratio: auto 1280 / 900; background: var(--raised); cursor: pointer; }
  #screen:focus-visible { outline-offset: -3px; }
  .info { position: relative; display: inline-flex; }
  .info button, #bar .info button { width: 24px; min-height: 24px; padding: 0; border: 0; background: none; font-size: 0; }
  .info button::before { content: "i"; display: block; width: 16px; margin: auto; border: 1px solid var(--muted); border-radius: 50%; color: var(--muted); font: 600 11px/14px system-ui, sans-serif; }
  .info:hover button::before, .info button:focus-visible::before { border-color: var(--text); color: var(--text); }
  .info [role="tooltip"] { position: absolute; z-index: 2; visibility: hidden; width: 260px; padding: 8px 12px; border: 1px solid var(--line); border-radius: 8px; background: var(--raised); color: var(--text); font-size: 13px; font-weight: 400; box-shadow: 0 4px 16px rgb(0 0 0 / .25); }
  .info:hover [role="tooltip"], .info:focus-within [role="tooltip"] { visibility: visible; }
  #hint { top: 100%; right: 0; }
  #usage-details { bottom: 100%; left: -60px; }
  .heading { display: flex; align-items: center; gap: 4px; }
  #run { --border: var(--line); align-self: start; min-width: 0; padding: 16px; border: 2px solid transparent; border-radius: 12px; background: linear-gradient(var(--surface), var(--surface)) padding-box, var(--frame, linear-gradient(var(--border), var(--border))) border-box; }
  .preparing #run, .running #run { --frame: conic-gradient(from var(--angle), var(--line) 0 55%, var(--done) 85%, var(--line)); animation: orbit 2.2s linear infinite; }
  .paused #run, .asking #run, .handover #run, .input #run { --border: var(--waiting); }
  .done #run { --border: var(--done); }
  .failed #run { --border: var(--failed); }
  #run > header { position: sticky; z-index: 1; top: 0; display: grid; gap: 12px; margin: -14px -14px 16px; padding: 14px 14px 12px; border-bottom: 1px solid var(--line); border-radius: 10px 10px 0 0; background: var(--surface); }
  #summary { margin: 0; font-size: 15px; font-weight: 600; font-variant-numeric: tabular-nums; }
  .preparing #summary, .running #summary, .done #summary { color: var(--done); }
  .paused #summary, .asking #summary, .handover #summary, .input #summary { color: var(--waiting); }
  .failed #summary { color: var(--failed); }
  #status-hint { margin: -8px 0 0; color: var(--muted); font-size: 13px; }
  #actions { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 16px; }
  #controls { display: flex; gap: 8px; }
  #controls #resume { border-color: var(--done); background: var(--done); color: var(--surface); font-weight: 600; }
  #controls #resume:hover { filter: brightness(1.1); }
  #stop { color: var(--failed); }
  #speed { display: flex; align-items: center; }
  #speed-label { margin-right: 8px; color: var(--muted); font-size: 13px; }
  #speed button { min-width: 40px; margin-left: -1px; padding: 4px 8px; border-radius: 0; font-size: 13px; font-variant-numeric: tabular-nums; }
  #speed button:first-of-type { border-radius: 8px 0 0 8px; }
  #speed button:last-of-type { border-radius: 0 8px 8px 0; }
  #speed button[aria-pressed="true"] { background: var(--raised); color: var(--done); font-weight: 600; }
  #question { overflow-wrap: anywhere; }
  #question-text { margin: 0; font-size: 15px; font-weight: 600; white-space: pre-line; }
  #answer { width: 100%; min-height: 36px; margin-top: 8px; padding: 6px 10px; border: 1px solid var(--muted); border-radius: 8px; background: transparent; }
  ol { margin: 0; padding: 0; list-style: none; }
  li { position: relative; display: flex; align-items: flex-start; gap: 12px; min-height: 38px; padding: 0 0 12px 32px; cursor: pointer; animation: enter .3s ease-out; transition: color .25s; }
  li::before { content: ""; position: absolute; left: 0; top: 0; width: 20px; height: 20px; border: 2px solid var(--line); border-radius: 50%; font: 700 12px/16px system-ui, sans-serif; text-align: center; }
  li::after { content: ""; position: absolute; left: 9px; top: 23px; bottom: 3px; width: 2px; background: linear-gradient(var(--done), var(--done)) no-repeat top / 100% 0 var(--line); transition: background-size .35s ease-out; }
  li:last-child { min-height: 0; padding-bottom: 0; }
  li:last-child::after { display: none; }
  li.waiting, li.skipped, li.blocked { color: var(--muted); }
  li.active { font-weight: 600; }
  li:hover .label { text-decoration: underline; text-underline-offset: 3px; }
  li.blocked .label { text-decoration: line-through; }
  li.blocked::before { content: "–"; border-color: var(--failed); color: var(--failed); }
  li.active::before { border-color: var(--line); border-top-color: var(--done); animation: spin .8s linear infinite; }
  .paused li.active::before, .asking li.active::before { border-color: var(--waiting); animation: none; }
  li.done::before { content: "✓"; border-color: var(--done); background: var(--done); color: var(--surface); animation: pop .35s cubic-bezier(.3, 1.6, .6, 1); }
  li.done::after { background-size: 100% 100%; }
  li.failed::before { content: "!"; border-color: var(--failed); color: var(--failed); animation: pop .35s ease-out; }
  .body { flex: 1; min-width: 0; overflow-wrap: anywhere; }
  .label { min-height: 0; padding: 0; border: 0; background: none !important; font-weight: inherit; text-align: left; }
  .attempts { display: block; color: var(--muted); font-size: 13px; }
  .reason { display: block; color: var(--failed); font-size: 13px; }
  .picture { position: relative; display: block; width: min(100%, 240px); min-height: 0; margin-top: 8px; padding: 0; border: 1px solid var(--line); border-radius: 8px; overflow: hidden; }
  li.failed .picture { border-color: var(--failed); }
  .picture img { display: block; width: 100%; }
  .mark { position: absolute; box-sizing: content-box; margin: -4px; padding: 2px; border: 2px solid #e5262b; border-radius: 6px; }
  dialog { max-width: 96vw; padding: 0; border: 0; border-radius: 12px; background: none; }
  dialog::backdrop { background: rgb(0 0 0 / .7); }
  dialog .picture { width: auto; margin: 0; }
  dialog img { max-width: 96vw; max-height: 92vh; }
  dialog .mark { margin: -6px; border-width: 4px; }
  .time:empty { display: none; }
  .compact #steps, .compact #usage, .compact #actions, .compact #question { display: none; }
  .compact #run > header { margin-bottom: -14px; border-bottom: 0; }
  .error { margin-top: 6px; border-left: 2px solid var(--failed); padding-left: 8px; font-size: 13px; font-weight: 400; cursor: default; }
  .error summary { cursor: pointer; }
  .error summary span { color: var(--failed); }
  .error summary code { display: block; color: var(--muted); font: 12px/1.5 ui-monospace, monospace; }
  .error pre { max-height: 220px; margin: 6px 0; padding: 8px; border-radius: 8px; background: var(--raised); color: var(--text); font: 12px/1.5 ui-monospace, monospace; overflow: auto; white-space: pre-wrap; }
  .copy { min-height: 28px; padding: 2px 10px; font-size: 13px; }
  .block { min-height: 24px; padding: 0 8px; color: var(--muted); font-size: 13px; font-weight: 400; white-space: nowrap; }
  .block:hover, .block:focus-visible { color: var(--failed); }
  .time { color: var(--muted); font-size: 13px; font-weight: 400; font-variant-numeric: tabular-nums; white-space: nowrap; }
  #usage { margin-top: 16px; padding-top: 14px; border-top: 1px solid var(--line); font-variant-numeric: tabular-nums; }
  #usage h2 { margin: 0; font-size: 14px; }
  .usage-row { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 2px 16px; }
  #saving { color: var(--done); }
  .loss #saving { color: var(--failed); }
  #track { height: 10px; margin: 8px 0; border-radius: 5px; background: var(--muted); overflow: hidden; }
  .loss #track { background: var(--failed); }
  #tekmil-bar { height: 100%; border-right: 2px solid var(--surface); background: var(--done); }
  .legend { font-size: 13px; }
  #inexact { margin: 4px 0 0; color: var(--muted); font-size: 13px; }
  .legend > span::before { content: ""; display: inline-block; width: 8px; height: 8px; margin-right: 6px; border-radius: 50%; background: var(--muted); }
  .legend > .tekmil::before { background: var(--done); }
  @keyframes orbit { to { --angle: 360deg; } }
  @keyframes spin { to { transform: rotate(360deg); } }
  @keyframes pop { from { transform: scale(.4); } }
  @keyframes enter { from { opacity: 0; transform: translateY(6px); } }
  @media (min-width: 900px) { #screen { max-height: 900px; } .live main { grid-template-columns: minmax(0, 1fr) 380px; } }
  @media (prefers-reduced-motion: reduce) { *, *::before, *::after { animation: none !important; transition: none !important; } }
`;

const renderInfo = (id: string) => `<span class="info"><button aria-describedby="${id}">i</button><span id="${id}" role="tooltip"></span></span>`;

const BODY = `<body><main>
  <section id="browser" hidden>
    <div id="bar"><button id="back">←</button><span id="address"></span>${renderInfo("hint")}<button id="close">×</button></div>
    <img id="screen" tabindex="0">
  </section>
  <section id="run">
    <header>
      <p id="summary" role="status"></p>
      <p id="status-hint" hidden></p>
      <div id="question" role="alert" hidden><p id="question-text"></p><input id="answer"></div>
      <div id="actions" hidden>
        <div id="controls"><button id="pause"></button><button id="resume"></button><button id="stop"></button><button id="rerun"></button></div>
        <div id="speed" role="group" aria-labelledby="speed-label"><span id="speed-label"></span></div>
      </div>
    </header>
    <ol id="steps"></ol>
    <section id="usage" aria-labelledby="usage-title" hidden>
      <div class="usage-row"><div class="heading"><h2 id="usage-title"></h2>${renderInfo("usage-details")}</div><strong id="saving"></strong></div>
      <div id="track" aria-hidden="true"><div id="tekmil-bar"></div></div>
      <div class="usage-row legend"><span class="tekmil"><span id="tekmil-label"></span> <b id="tekmil-tokens"></b></span><span id="step-by-step"><span id="step-by-step-label"></span> <b id="step-by-step-tokens"></b></span></div>
      <p id="inexact"></p>
    </section>
  </section>
</main><dialog id="enlarged"></dialog>`;

export function renderTimelinePage(options: TimelineOptions): string {
  return `<!doctype html><html lang="${options.language}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Tekmil</title><link rel="icon" href="${ICON_ADDRESS}"><style>${THEME}${STYLES}</style></head>`
    + BODY
    + `<script>(${runTimelineApp})(${describeStep}, ${JSON.stringify(options)})</script></body></html>`;
}
