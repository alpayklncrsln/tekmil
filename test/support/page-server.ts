import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

export async function startPageServer(pages: Record<string, string>) {
  const received: string[] = [];
  const server = createServer(async (request, response) => {
    let body = "";
    for await (const part of request) body += part;
    if (request.method === "POST") received.push(body);
    const content = pages[request.url!.split("?")[0]];
    response.writeHead(content === undefined ? 404 : 200, { "content-type": "text/html; charset=utf-8" });
    response.end(`<!doctype html><html lang="tr"><title>Deneme</title><body>${content ?? "yok"}</body></html>`);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, pages, received, close: () => server.close() };
}
