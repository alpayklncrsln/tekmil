export const THEME = `
  :root { color-scheme: light dark; --page: light-dark(#f3f5f6, #0f1113); --surface: light-dark(#ffffff, #181b1e); --raised: light-dark(#eef1f3, #24292d); --text: light-dark(#1b1f23, #e9ecef); --muted: light-dark(#5b656e, #a3adb6); --line: light-dark(#d8dee3, #333a41); --done: light-dark(#13795b, #4cc79a); --failed: light-dark(#b3261e, #ff8a80); --waiting: light-dark(#855600, #f0b849); }
  * { box-sizing: border-box; }
  [hidden] { display: none !important; }
  body { margin: 0; color: var(--text); font: 14px/1.5 system-ui, sans-serif; }
  button, input, select { font: inherit; color: inherit; }
  button, select { min-height: 32px; border: 1px solid var(--line); border-radius: 8px; background: var(--surface); cursor: pointer; }
  button { padding: 4px 12px; }
  button:hover, select:hover { background: var(--raised); }
  :focus-visible { outline: 2px solid var(--done); outline-offset: 2px; }
`;
