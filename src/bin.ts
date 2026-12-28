#!/usr/bin/env node
const [command, ...rest] = process.argv.slice(2);

if (command === "mcp" && !rest.length) await import("./main.js");
else if (command === "setup" && !rest.length) await import("./setup.js").then(({ setUp }) => setUp());
else if (command === "host" && !rest.length) await import("./extension/serve.js").then(({ serveBrowser }) => serveBrowser());
else if (command === "extension" && !rest.length) await import("./extension/serve.js").then(({ connectExtension }) => connectExtension());
else await import("./cli.js");
