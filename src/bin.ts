#!/usr/bin/env node
const [command, ...rest] = process.argv.slice(2);

if (command === "mcp" && !rest.length) await import("./main.js");
else if (command === "setup" && !rest.length) await import("./setup.js").then(({ setUp }) => setUp());
else if (command === "host" && !rest.length) await import("./extension/serve.js").then(({ serveBrowser }) => serveBrowser());
else if (command === "extension" && !rest.length) await import("./extension/serve.js").then(({ connectExtension }) => connectExtension());
else if (command === "agent" && !rest.length) console.log(await import("./agent/install.js").then(({ installAgent }) => installAgent()));
else if (command === "note" && !rest.length) await import("./agent/hook.js").then(({ answerClaudeCode }) => answerClaudeCode());
else await import("./cli.js");
