import { describeStep } from "./step-label.js";
import { runTimelineApp, type TimelineOptions } from "./timeline-app.js";

const STYLES = `
  @property --angle { syntax: "<angle>"; inherits: false; initial-value: 0deg; }
  :root { color-scheme: light dark; --text: light-dark(#1f2328, #e8eaed); --muted: light-dark(#667079, #9aa4ad); --line: light-dark(#d5dadf, #3c444c); --surface: light-dark(#ffffff, #171a1d); --done: light-dark(#13795b, #4cc79a); --failed: light-dark(#b3261e, #ff8a80); --waiting: light-dark(#8a5a00, #f0b849); }
  * { box-sizing: border-box; }
  [hidden] { display: none !important; }
  button, input { font: inherit; color: inherit; }
  button { cursor: pointer; }
  button:focus-visible, input:focus-visible, #screen:focus-visible { outline: 2px solid var(--done); outline-offset: 2px; }
  body { margin: 0; padding: 4px; color: var(--text); font: 14px/1.45 system-ui, sans-serif; }
  main { --border: var(--line); padding: 16px; border: 2px solid transparent; border-radius: 14px; background: linear-gradient(var(--surface), var(--surface)) padding-box, var(--frame, linear-gradient(var(--border), var(--border))) border-box; }
  .preparing main, .running main { --frame: conic-gradient(from var(--angle), var(--line) 0 55%, var(--done) 85%, var(--line)); animation: orbit 2.2s linear infinite; }
  .paused main, .asking main { --border: var(--waiting); }
  .done main { --border: var(--done); }
  .failed main { --border: var(--failed); }
  header { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 16px; margin: 0 0 14px; }
  #controls { display: flex; gap: 8px; }
  #speed { display: flex; align-items: center; gap: 4px; margin: 0 0 14px; color: var(--muted); font-size: 13px; }
  #speed-label { margin-right: 4px; }
  #speed button { min-width: 40px; padding: 3px 8px; border: 1px solid var(--line); border-radius: 8px; background: transparent; }
  #speed button:hover { border-color: currentColor; }
  #speed button[aria-pressed="true"] { border-color: var(--done); color: var(--done); font-weight: 600; }
  #controls button, .block { padding: 4px 12px; border: 1px solid var(--line); border-radius: 8px; background: transparent; }
  #controls button:hover, .block:hover { border-color: currentColor; }
  #stop, .block { color: var(--failed); }
  #controls #resume { border-color: var(--done); background: var(--done); color: var(--surface); font-weight: 600; }
  #question { margin: 0 0 14px; padding: 12px; border: 1px solid var(--waiting); border-radius: 10px; overflow-wrap: anywhere; }
  #question-text { margin: 0; font-weight: 600; }
  #answer { width: 100%; margin-top: 8px; padding: 8px 10px; border: 1px solid var(--line); border-radius: 8px; background: transparent; }
  #browser { margin: 0 0 16px; }
  #bar { display: flex; align-items: center; gap: 8px; padding: 6px 8px; border: 1px solid var(--line); border-bottom: 0; border-radius: 10px 10px 0 0; }
  #bar button { width: 28px; height: 28px; border: 0; border-radius: 6px; background: transparent; }
  #bar button:hover { background: var(--line); }
  #address { flex: 1; min-width: 0; overflow: hidden; color: var(--muted); font-size: 13px; text-overflow: ellipsis; white-space: nowrap; }
  #screen { display: block; width: 100%; min-height: 120px; border: 1px solid var(--line); border-radius: 0 0 10px 10px; cursor: pointer; }
  #hint { margin: 6px 0 0; color: var(--muted); font-size: 13px; }
  #summary { margin: 0; font-weight: 600; font-variant-numeric: tabular-nums; }
  .preparing #summary, .running #summary, .done #summary { color: var(--done); }
  .paused #summary, .asking #summary { color: var(--waiting); }
  .failed #summary { color: var(--failed); }
  ol { margin: 0; padding: 0; list-style: none; }
  li { position: relative; display: flex; gap: 12px; padding: 0 0 14px 30px; animation: enter .3s ease-out; transition: color .25s; }
  li::before { content: ""; position: absolute; left: 0; top: 0; width: 20px; height: 20px; border: 2px solid var(--line); border-radius: 50%; font: 700 12px/16px system-ui, sans-serif; text-align: center; }
  li::after { content: ""; position: absolute; left: 9px; top: 23px; bottom: 3px; width: 2px; background: linear-gradient(var(--done), var(--done)) no-repeat top / 100% 0 var(--line); transition: background-size .35s ease-out; }
  li:last-child::after { display: none; }
  li.waiting, li.skipped, li.blocked { color: var(--muted); }
  li { cursor: pointer; }
  li.active { font-weight: 600; }
  li:hover .label { text-decoration: underline; text-underline-offset: 3px; }
  li.blocked .label { text-decoration: line-through; }
  li.blocked::before { content: "–"; border-color: var(--failed); color: var(--failed); }
  .label { padding: 0; border: 0; background: none; font-weight: inherit; text-align: left; overflow-wrap: anywhere; }
  .block { align-self: flex-start; padding: 0 8px; font-size: 13px; font-weight: 400; white-space: nowrap; }
  .paused li.active::before, .asking li.active::before { border-color: var(--waiting); animation: none; }
  li.active::before { border-color: var(--line); border-top-color: var(--done); animation: spin .8s linear infinite; }
  li.done::before { content: "✓"; border-color: var(--done); background: var(--done); color: var(--surface); animation: pop .35s cubic-bezier(.3, 1.6, .6, 1); }
  li.done::after { background-size: 100% 100%; }
  li.failed::before { content: "!"; border-color: var(--failed); color: var(--failed); animation: pop .35s ease-out; }
  #usage { margin-top: 4px; padding-top: 14px; border-top: 1px solid var(--line); font-variant-numeric: tabular-nums; }
  #usage h2 { margin: 0; font-size: 14px; }
  .usage-row { display: flex; justify-content: space-between; gap: 16px; margin-bottom: 4px; }
  #saving { color: var(--done); }
  .loss #saving { color: var(--failed); }
  .track { height: 8px; margin-bottom: 10px; border-radius: 4px; background: var(--line); overflow: hidden; }
  .track div { height: 100%; border-radius: 4px; background: var(--muted); }
  #tekmil-bar { background: var(--done); }
  #total-saving { margin: 0; font-weight: 600; }
  #estimate { margin: 4px 0 0; color: var(--muted); font-size: 13px; }
  .body { flex: 1; min-width: 0; overflow-wrap: anywhere; }
  .reason { display: block; color: var(--failed); font-size: 13px; }
  .time { color: var(--muted); font-size: 13px; font-weight: 400; font-variant-numeric: tabular-nums; white-space: nowrap; }
  @keyframes orbit { to { --angle: 360deg; } }
  @keyframes spin { to { transform: rotate(360deg); } }
  @keyframes pop { from { transform: scale(.4); } }
  @keyframes enter { from { opacity: 0; transform: translateY(6px); } }
  @media (min-width: 900px) { .live main { display: grid; grid-template-columns: minmax(260px, 1fr) 2fr; gap: 0 20px; } .live #browser { grid-column: 2; grid-row: 1; margin: 0; } }
  @media (prefers-reduced-motion: reduce) { *, *::before, *::after { animation: none !important; transition: none !important; } }
`;

const BODY = `<body><main>
  <section id="browser" hidden>
    <div id="bar"><button id="back">←</button><span id="address"></span><button id="close">×</button></div>
    <img id="screen" tabindex="0">
    <p id="hint"></p>
  </section>
  <section>
    <header><p id="summary" role="status"></p><div id="controls" hidden><button id="pause"></button><button id="resume"></button><button id="stop"></button></div></header>
    <div id="speed" role="group" aria-labelledby="speed-label" hidden><span id="speed-label"></span></div>
    <div id="question" role="alert" hidden><p id="question-text"></p><input id="answer"></div>
    <ol id="steps"></ol>
    <section id="usage" aria-labelledby="usage-title" hidden>
      <div class="usage-row"><h2 id="usage-title"></h2><strong id="saving"></strong></div>
      <div class="usage-row"><span id="tekmil-label"></span><span id="tekmil-tokens"></span></div>
      <div class="track"><div id="tekmil-bar"></div></div>
      <div class="usage-row"><span id="step-by-step-label"></span><span id="step-by-step-tokens"></span></div>
      <div class="track"><div id="step-by-step-bar"></div></div>
      <p id="total-saving"></p>
      <p id="estimate"></p>
    </section>
  </section>
</main>`;

export function renderTimelinePage(options: TimelineOptions): string {
  return `<!doctype html><html lang="${options.language}"><head><meta charset="utf-8"><title>Tekmil</title><style>${STYLES}</style></head>`
    + BODY
    + `<script>(${runTimelineApp})(${describeStep}, ${JSON.stringify(options)})</script></body></html>`;
}
