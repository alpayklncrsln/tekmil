import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

export type CaptureSite = { url: string; close: () => void };

const page = (body: string) => `<!doctype html><html lang="tr"><meta charset="utf-8"><title>Kayıt</title><body>${body}</body></html>`;

const PAGES: Record<string, (() => string) | undefined> = {
  "/form": () => page(`<form action="/sent">
    <label>Ad <input name="name" required></label>
    <label>Not <textarea name="note"></textarea></label>
    <label>Şehir <select name="city"><option value="">Seçin</option><option>Ankara</option><option>İzmir</option></select></label>
    <label><input type="checkbox" name="consent"> Onaylıyorum</label>
    <button>Gönder</button></form>`),
  "/sent": () => page(`<h1>Alındı</h1><p id="values"></p><a href="/other">Devam</a><label>Ad <input name="again"></label>
    <script>values.textContent = decodeURIComponent(location.search.replaceAll('+', ' '));</script>`),
  "/other": () => page("<h1>Son sayfa</h1>"),
  "/login": () => page(`<form action="/sent"><label>Kullanıcı <input name="user"></label>
    <label>Parola <input id="secret" type="password"></label>
    <button type="button" onclick="secret.type = 'text'">Göster</button>
    <label>API anahtarı <input id="key"></label><button>Gir</button></form>`),
  "/list": () => page(`<ul><li>Bir <button onclick="state.textContent += 'bir '">Sil</button></li><li>İki <button onclick="state.textContent += 'iki '">Sil</button></li></ul>
    <button id="unnamed" style="width:40px;height:20px" onclick="state.textContent += 'adsız '"></button>
    <input id="search" aria-label="Ara" onkeydown="if (event.key === 'Enter') state.textContent += 'aranan ' + value + ' '">
    <p id="state"></p><iframe title="Kart kutusu" src="/form" width="400" height="200"></iframe>`),
  "/outside": () => page(`<iframe title="Dış kutu" src="http://localhost:${port()}/form" width="400" height="300"></iframe>`),
  "/chat": () => page(`<textarea aria-label="Mesaj" onkeydown="if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); sent.textContent += value + ' | '; value = ''; }"></textarea><p id="sent"></p>`),
};

const server = createServer((request, response) => {
  const render = PAGES[new URL(request.url!, "http://site").pathname];
  response.writeHead(render ? 200 : 404, { "content-type": "text/html; charset=utf-8" }).end(render?.() ?? "");
});

const port = () => (server.address() as AddressInfo).port;

export async function startCaptureSite(): Promise<CaptureSite> {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    url: `http://127.0.0.1:${port()}`,
    close: () => {
      server.close();
      server.closeAllConnections();
    },
  };
}
