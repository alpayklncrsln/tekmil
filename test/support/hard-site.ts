import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

export type HardSite = { url: string; saved: string[]; close: () => void };

const page = (title: string, body: string) => `<!doctype html><html lang="tr"><meta charset="utf-8"><title>${title}</title><style>body{font:16px sans-serif}</style><body>${body}</body></html>`;

const SHOP = page("Mağaza", `<h1>Mağaza</h1><div id="products"></div><p>Sepet: <output id="cart">boş</output></p>
<script>
  const products = [['Kalem', 12], ['Defter', 40], ['Silgi', 7]];
  const host = document.getElementById('products').attachShadow({ mode: 'open' });
  let round = 0;
  function render() {
    round++;
    host.innerHTML = [...products].sort(() => round % 2 ? 1 : -1).map(([name, price]) => '<section style="margin:' + (round % 5) * 4 + 'px"><b>' + name + '</b> <i>' + price + ' TL</i> <button aria-label="' + name + ' ekle">Ekle</button></section>').join('');
    host.querySelectorAll('button').forEach((button) => button.onclick = () => { cart.textContent = button.getAttribute('aria-label').replace(' ekle', '') + ' eklendi'; });
  }
  render(); setInterval(render, 120);
  setTimeout(() => {
    const cover = document.createElement('div');
    cover.style.cssText = 'position:fixed;inset:0;background:#0008;z-index:9';
    cover.innerHTML = '<p style="background:#fff">Çerezleri kullanıyoruz <button onclick="this.closest(\\'div\\').remove()">Reddet</button></p>';
    document.body.append(cover);
  }, 700);
</script>`);

const PEOPLE = Array.from({ length: 40 }, (_unused, index) => ["Ayşe Kaya", "Mehmet Demir", "Işıl Ünal", "Can Öz"][index % 4] + (index < 4 ? "" : ` ${index}`));

const STAFF = page("Personel", `<h1>Personel</h1><table><tr><th>Ad</th><th>Durum</th><th></th></tr>${PEOPLE.map((name) => `<tr><td>${name}</td><td>etkin</td><td><button onclick="if (confirm('Emin misiniz?')) this.closest('tr').children[1].textContent = 'kapalı'">Kapat</button></td></tr>`).join("")}</table>`);

const ORDER = `<h1>Sipariş</h1><p>Uzun açıklama, her zaman aynı kalır.</p><button onclick="this.disabled = true; fetch('/api/slow').then((r) => r.text()).then((t) => { answer.textContent = t; })">Gönder</button>
<button onclick="answer.textContent = 'Rapor hazırlanıyor…'; setTimeout(() => { answer.textContent = 'Adet: 6'; setTimeout(() => { answer.textContent += ' Toplam: 42'; }, 700); }, 1800)">Hesapla</button><button>Boş</button><p id="answer"></p>`;

const SHELF = `<h1>Raf</h1><div>Miktar: <b id="amount">500 g</b></div>
<div><input type="range" min="250" max="2000" step="250" value="500" oninput="amount.textContent = this.value + ' g'"></div>
<div id="books">Yükleniyor…</div><button onclick="show(++shown)">Sonraki</button>
<script>let shown = 0; const all = Array.from({ length: 40 }, (_, i) => 'Kitap: Eser ' + i + ' · Tür: ' + (i % 4 ? 'Roman' : 'Bilim') + ' · Yıl: ' + (1980 + i));
function show(index) { books.innerHTML = all.slice(index * 10, index * 10 + 10).map((text) => '<p class="book">' + text + '</p>').join(''); document.querySelector('button').disabled = index === 3; }
setTimeout(() => show(0), 1200);</script>`;

const DETAILS = `<h1>Ayrıntılar</h1><p id="log"></p>
<button ondblclick="note('çift')" oncontextmenu="note('sağ'); return false" onclick="if (event.ctrlKey) note('ctrl')">Dosya</button>
<div class="dropzone" style="width:200px;height:80px;border:1px solid" ondragover="event.preventDefault()" ondrop="event.preventDefault(); note('bırakıldı ' + event.dataTransfer.files[0].name)">Buraya bırak</div>
<label>Ad <input id="name"></label><label>Şehir <select><option>Seçin</option><option>Iğdır</option></select></label>
<label>Diller <select multiple><option selected>Türkçe</option><option>Almanca</option><option>Fransızca</option></select></label>
<label><input type="checkbox" checked> Bülten</label><label><input type="checkbox"> Onay</label>
<label>Ara <input onkeydown="note('tuş ' + event.key)"></label>
<div style="height:3000px"></div><a href="/plain">Başka</a>
<style>@media print { h1::after { content: ' yazdırma' } } @media (prefers-contrast: more) { h1::before { content: 'karşıt ' } }</style>
<script>function note(text) { log.textContent += text + ';' } console.log('sayfa hazır', { adet: 3 }); fetch('/api/orders?sayfa=1');</script>`;

const VIRTUAL = page("Sanal liste", `<h1>500 kayıt</h1><div id="space" style="position:relative;height:${500 * 40}px"></div>
<script>
  function draw() {
    const first = Math.max(0, Math.floor((scrollY - 200) / 40));
    space.innerHTML = Array.from({ length: 30 }, (_u, i) => first + i).filter((n) => n < 500)
      .map((n) => '<div class="row" style="position:absolute;height:40px;top:' + n * 40 + 'px"><b>Kayıt ' + (n + 1) + '</b> <i>' + (n * 7 % 90 + 10) + ' TL</i></div>').join('');
  }
  draw(); addEventListener('scroll', () => setTimeout(draw, 30));
</script>`);

const WIZARD = page("Başvuru", `<h1>Başvuru</h1><iframe title="Form" src="/wizard-frame" width="700" height="500"></iframe>`);
const WIZARD_FRAME = page("Form", `<form id="form"></form>
<script>
  const values = {};
  const steps = [
    '<label>Telefon <input name="phone" oninput="const d = this.value.replace(/\\\\D/g, \\'\\').slice(0, 10); this.value = d.replace(/(\\\\d{3})(\\\\d{0,3})(\\\\d{0,4})/, \\'($1) $2 $3\\').trim()"></label><label>Doğum tarihi <input type="date" name="birth"></label>',
    '<div role="combobox" aria-label="Şehir" tabindex="0" aria-expanded="false" onclick="choices.hidden = false">Seçin</div><ul id="choices" hidden style="cursor:pointer">' + ['Ankara', 'İzmir', 'Iğdır'].map((city) => '<li role="option" onclick="document.querySelector(\\'[role=combobox]\\').textContent = values.city = this.textContent; choices.hidden = true">' + city + '</li>').join('') + '</ul>',
    '<label><input type="checkbox" name="consent" value="var"> Koşulları kabul ediyorum</label>'];
  let index = 0;
  function show() { form.innerHTML = steps[index] + '<button>' + (index < 2 ? 'İleri' : 'Bitir') + '</button><p id="problem"></p>'; }
  form.onsubmit = (event) => {
    event.preventDefault();
    Object.assign(values, Object.fromEntries(new FormData(form)));
    if (index === 0 && values.phone.length !== 14) return problem.textContent = 'Telefon hatalı';
    if (index === 1 && !values.city) return problem.textContent = 'Şehir seçin';
    if (index === 2 && !values.consent) return problem.textContent = 'Onay gerekli';
    setTimeout(() => { if (++index < 3) show(); else form.outerHTML = '<p>Tamamlandı ' + values.phone + ' ' + values.birth + ' ' + values.city + '</p>'; }, 250);
  };
  show();
</script>`);

const OPTIMISTIC = page("Ayarlar", `<h1>Ayarlar</h1><label>Takma ad <input></label><button onclick="state.textContent = 'Kaydedildi'; setTimeout(() => { state.textContent = 'Kaydedilemedi: ad kullanılıyor'; }, 600)">Kaydet</button><p id="state"></p>`);

const CHECKOUT = page("Ödeme", `<h1>Ödeme</h1><button onclick="window.open('/bank', 'bank')">Bankaya git</button><p id="state">Bekliyor</p><script>onmessage = ({ data }) => { state.textContent = 'Ödeme onaylandı: ' + data; };</script>`);
const BANK = page("Banka", `<h1>Banka</h1><label>Onay kodu <input id="code"></label><button onclick="opener.postMessage(code.value, '*'); window.close()">Onayla</button>`);

const HUGE = page("Büyük sayfa", `<h1>Büyük sayfa</h1>${Array.from({ length: 6_000 }, (_unused, index) => `<div><span>Satır ${index}</span> <a href="/x${index}">Bağlantı ${index}</a> <button>İşlem ${index}</button></div>`).join("")}<p>En son satırdaki sır: 7431</p><button onclick="this.textContent='Bulundu'">Son düğme</button>`);

const LIVE = page("Canlı", `<h1>Canlı</h1><button id="mover" style="position:absolute;top:100px" onclick="document.title='Yakalandı';mover.textContent='Yakalandı'">Yakala</button><script>
  const start = performance.now();
  (function move(now) { const t = Math.min((now ?? start) - start, 1500); mover.style.left = 20 + Math.abs(Math.sin(t / 200)) * 500 + 'px'; if (t < 1500) requestAnimationFrame(move); })();
</script>`);

const card = (index: number) => `<li class="card item-${index}"><a href="/car/${index}">Araç ${index}</a> <b>${index}00.000 TL</b></li>`;
const cards = (first: number, last: number) => Array.from({ length: last - first + 1 }, (_unused, index) => card(first + index)).join("");
const SPLIT = page("İlanlar", `<main><div><ul>${cards(1, 4)}</ul><aside>Üye olun</aside><ul>${cards(5, 5)}</ul></div></main><footer><ul><li class="card">Başka liste</li></ul></footer>`);

const PLAIN = page("Çıplak", `<nav>${Array.from({ length: 8 }, (_unused, index) => `<div><a href="/menu${index}">Konu ${index}</a></div>`).join("")}</nav>
  <select><option>Seçin</option><option>Seçenek 1</option><option>Seçenek 2</option></select><p><input type="checkbox"> birinci</p><p><input type="checkbox" checked> ikinci</p><input>
  <article><a href="/split"><img alt="Mavi araç" width="20" height="20"></a><h3><a href="/split">Mavi araç</a></h3></article>`);
const LOGIN = page("Giriş", `<form method="post" action="/login"><label>Kullanıcı <input name="user"></label><label>Parola <input type="password" name="password"></label><button>Giriş yap</button></form>`);

export async function startHardSite(): Promise<HardSite> {
  const saved: string[] = [];
  let requests = 0;
  let panelViews = 0;
  const pages: Record<string, string> = { "/shop": SHOP, "/staff": STAFF, "/virtual": VIRTUAL, "/wizard": WIZARD, "/wizard-frame": WIZARD_FRAME, "/optimistic": OPTIMISTIC, "/checkout": CHECKOUT, "/bank": BANK, "/huge": HUGE, "/live": LIVE, "/login": LOGIN, "/split": SPLIT, "/plain": PLAIN };

  async function answer(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const { pathname } = new URL(request.url!, "http://localhost");
    const send = (status: number, body: string, headers = {}) => response.writeHead(status, { "content-type": "text/html; charset=utf-8", ...headers }).end(body);
    let body = "";
    for await (const part of request) body += part;
    const values = new URLSearchParams(body);
    if (pathname === "/login" && request.method === "POST") {
      const isRight = values.get("user") === "ali" && values.get("password") === "doğru";
      return void send(303, "", { location: isRight ? "/panel" : "/login", ...(isRight && { "set-cookie": "session=1" }) });
    }
    if (pathname === "/never") return;
    if (pathname === "/api/orders") return void send(200, '{"orders":[{"id":7,"token":"gizli-deger"}]}', { "content-type": "application/json" });
    if (pathname === "/api/slow") return void setTimeout(() => send(200, "Kayıt no: 7731"), 2_500);
    if (pathname === "/order") return void send(200, page("Sipariş", ORDER));
    if (pathname === "/shelf") return void send(200, page("Raf", SHELF));
    if (pathname === "/details") return void send(200, page("Ayrıntılar", DETAILS));
    if (pathname === "/heavy") return void send(200, page("Ağır", '<h1>Ağır sayfa</h1><button onclick="this.textContent=\'Basıldı\'">Bas</button><img src="/never" alt="">'));
    if (pathname === "/panel") {
      const isExpired = !request.headers.cookie?.includes("session=1") || ++panelViews === 3;
      return void (isExpired ? send(302, "", { location: "/login", "set-cookie": "session=; Max-Age=0" }) : send(200, page("Panel", `<h1>Panel</h1><p>Görüntüleme ${panelViews}</p><a href="/panel">Yenile</a>`)));
    }
    if (pathname === "/entry" && request.method === "POST") {
      if (++requests % 7 === 0) return void send(500, page("Hata", "<h1>Sunucu hatası</h1>"));
      saved.push(values.get("name")!);
      return void send(200, page("Kayıt", `<h1>Kaydedildi</h1><p id="number">K-${saved.length}</p>`));
    }
    if (pathname === "/entry") return void send(200, page("Kayıt", '<form method="post"><label>Ad <input name="name" required></label><label>Tutar <input name="amount"></label><button>Kaydet</button></form>'));
    if (pathname === "/other-frame") return void send(200, page("İç", `<iframe title="Derin" src="http://localhost:${(server.address() as AddressInfo).port}/deep" width="400" height="200"></iframe>`));
    if (pathname === "/nested") return void send(200, page("İç içe", '<h1>İç içe</h1><iframe title="Dış" src="/other-frame" width="600" height="300"></iframe>'));
    if (pathname === "/deep") return void send(200, page("Derin", '<button onclick="this.textContent=\'Derinde basıldı\'">Derin düğme</button>'));
    if (pathname === "/wall") return void send(403, page("Bir dakika lütfen...", "<h1>Güvenlik doğrulaması yapılıyor</h1>"), { "cf-mitigated": "challenge" });
    if (pathname === "/forbidden") return void send(403, page("Yetki yok", "<h1>Bu sayfayı yalnızca yöneticiler görebilir</h1>"));
    send(pathname in pages ? 200 : 404, pages[pathname] ?? "yok");
  }

  const server = createServer((request, response) => void answer(request, response));
  await new Promise<void>((resolve) => server.listen(0, resolve));
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, saved, close: () => server.close() };
}
