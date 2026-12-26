import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import type { Step } from "../../src/tasks/steps.js";
import type { connectMcpClient } from "./mcp-client.js";

type McpConnection = Awaited<ReturnType<typeof connectMcpClient>>;

const HOST_SCRIPT = `
  const frame = document.querySelector("iframe");
  const history = document.getElementById("history");
  const steps = JSON.parse(document.getElementById("task").textContent);
  const send = (message) => frame.contentWindow.postMessage({ jsonrpc: "2.0", ...message }, "*");
  const callTool = (params) => fetch("/call", { method: "POST", body: JSON.stringify(params) }).then((response) => response.json());
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const until = async (isMet) => { while (!isMet()) await sleep(30); };
  const view = () => frame.contentDocument;
  const find = (selector) => view().querySelector(selector);
  let requestedMode;
  let last = "";
  function record() {
    const view = frame.contentDocument;
    const states = view.body ? [view.body.className, ...[...view.querySelectorAll("li")].map((entry) => entry.className)].join(" ") : "";
    if (states && states !== last) history.append(states + "\\n");
    last = states;
  }
  async function start() {
    for (let count = 1; count <= steps.length; count++) {
      send({ method: "ui/notifications/tool-input-partial", params: { arguments: { steps: steps.slice(0, count) } } });
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
    send({ method: "ui/notifications/tool-input", params: { arguments: { steps } } });
    actAsUser().catch((error) => history.append("user failed: " + error.message + "\\n"));
    send({ method: "ui/notifications/tool-result", params: await callTool({ name: "run", arguments: { steps } }) });
    document.getElementById("outcome").textContent = "result delivered";
  }
  addEventListener("message", async ({ source, data }) => {
    if (source !== frame.contentWindow) return;
    if (data.method === "ui/initialize") send({ id: data.id, result: { hostCapabilities: { serverTools: {} }, hostContext: { theme: "dark", displayMode: "inline", availableDisplayModes: ["inline", "fullscreen"] } } });
    if (data.method === "ui/notifications/initialized") start();
    if (data.method === "ui/notifications/size-changed") frame.style.height = data.params.height + "px";
    if (data.method === "ui/request-display-mode") {
      requestedMode = data.params.mode;
      send({ id: data.id, result: { mode: requestedMode } });
    }
    if (data.method === "tools/call") send({ id: data.id, result: await callTool(data.params) });
  });
  setInterval(record, 20);
`;

async function readBody(request: IncomingMessage): Promise<string> {
  let body = "";
  for await (const chunk of request) body += chunk;
  return body;
}

export async function startTimelineHost({ client }: McpConnection, steps: Step[], userScript = "") {
  const { tools } = await client.listTools();
  const { resourceUri } = tools.find(({ name }) => name === "run")!._meta!.ui as { resourceUri: string };
  const { contents } = await client.readResource({ uri: resourceUri });
  const [{ mimeType, text }] = contents as { mimeType: string; text: string }[];
  const task = JSON.stringify(steps).replaceAll("<", "\\u003c");
  const page = `<!doctype html><meta charset="utf-8"><title>Host</title><style>body{margin:16px;background:#111;color:#777}iframe{width:100%;border:0}</style>`
    + `<iframe src="/timeline"></iframe><p id="outcome"></p><pre id="history" style="font-size:9px"></pre><script type="application/json" id="task">${task}</script><script>${HOST_SCRIPT} async function actAsUser() { ${userScript} }</script>`;
  const server = createServer(async (request, response) => {
    if (request.url === "/call") {
      const result = await client.callTool(JSON.parse(await readBody(request)));
      response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(result));
      return;
    }
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(request.url === "/timeline" ? text : page);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/`,
    mimeType,
    close: () => {
      server.close();
      server.closeAllConnections();
    },
  };
}
