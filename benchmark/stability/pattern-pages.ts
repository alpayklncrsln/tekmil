const PAGE_SIZE = 8;
const PRODUCT_COUNT = 24;

export type Product = { name: string; price: number; city: string };

const CITIES = ["Ankara", "Bursa", "İzmir"];

export const products: Product[] = Array.from({ length: PRODUCT_COUNT }, (_, index) => ({ name: `Ürün ${String(index + 1).padStart(2, "0")}`, price: 100 + ((index * 37) % 90), city: CITIES[index % CITIES.length] }));

export const productsOf = (page: number) => products.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

export const districts: Record<string, string[]> = { Ankara: ["Çankaya", "Keçiören"], Bursa: ["Nilüfer", "Osmangazi"], "İzmir": ["Bornova", "Karşıyaka"] };

const COMMON_SCRIPT = `
  const run = new URLSearchParams(location.search).get("run");
  const at = (path) => path + (path.includes("?") ? "&" : "?") + "run=" + run;
  const el = (id) => document.getElementById(id);
  const failed = (place) => { place.textContent = "Bir sorun oluştu, sonuç gösterilemiyor."; };
  const load = async (path, options) => {
    const answer = await fetch(at(path), options);
    const text = await answer.text();
    if (!answer.ok || !text) throw new Error("no answer");
    return JSON.parse(text);
  };
  const send = (path, body) => load(path, { method: "POST", body: JSON.stringify(body) });
  const rowsOf = (items) => items.map(({ name, price, city }) => "<tr><td>" + name + "</td><td>" + price + " TL</td><td>" + city + "</td></tr>").join("");
`;

const page = (title: string, content: string, script: string) =>
  `<!doctype html><meta charset="utf-8"><title>${title}</title><style>body{font:16px sans-serif;margin:16px}td{padding:4px 12px}.mark{display:inline-block;width:28px;height:28px;margin:4px;cursor:pointer}</style><main><h1>${title}</h1>${content}</main><script>${COMMON_SCRIPT}${script}</script>`;

const TABLE = `<table><thead><tr><th>Ad</th><th>Fiyat</th><th>Şehir</th></tr></thead><tbody id="rows"></tbody></table>`;

export const PAGES: Record<string, string> = {
  "/paged": page("Sayfalı liste", `${TABLE}<p id="state"></p><p id="pager"></p>`, `
    async function show(number) {
      el("state").textContent = "Yükleniyor…";
      try {
        const { items, pages } = await load("/api/products?page=" + number);
        el("rows").innerHTML = rowsOf(items);
        el("pager").innerHTML = Array.from({ length: pages }, (_, index) => "<button onclick='show(" + (index + 1) + ")'>" + (index + 1) + "</button>").join(" ");
        el("state").textContent = "Sayfa " + number + " / " + pages;
      } catch { failed(el("state")); }
    }
    show(1);`),
  "/scrolling": page("Kayan liste", `<div id="cards"></div><p id="state"></p>`, `
    let next = 1, busy = false;
    async function more() {
      if (busy || !next) return;
      busy = true;
      el("state").textContent = "Yükleniyor…";
      try {
        const { items, pages } = await load("/api/products?page=" + next);
        el("cards").insertAdjacentHTML("beforeend", items.map(({ name, price }) => "<article style='height:140px'><h3>" + name + "</h3><p>" + price + " TL</p></article>").join(""));
        next = next < pages ? next + 1 : 0;
        el("state").textContent = "";
      } catch { failed(el("state")); }
      busy = false;
    }
    addEventListener("scroll", () => { if (scrollY + innerHeight > document.body.scrollHeight - 200) more(); });
    more();`),
  "/load-more": page("Daha fazla", `${TABLE}<p id="state"></p><button id="more">Daha fazla göster</button>`, `
    let next = 1;
    async function more() {
      el("more").disabled = true;
      el("more").textContent = "Yükleniyor…";
      try {
        const { items, pages } = await load("/api/products?page=" + next);
        el("rows").insertAdjacentHTML("beforeend", rowsOf(items));
        next++;
        if (next > pages) el("more").remove();
      } catch { failed(el("state")); }
      el("more")?.removeAttribute("disabled");
      if (el("more")) el("more").textContent = "Daha fazla göster";
    }
    el("more").onclick = more;
    more();`),
  "/banner": page("Bülten", `<label>E-posta <input id="mail"></label><div style="height:120px"></div><button id="join" style="position:fixed;bottom:10px;left:16px">Kaydol</button><p id="result"></p>`, `
    setTimeout(() => document.body.insertAdjacentHTML("beforeend", "<div id='cookies' style='position:fixed;left:0;right:0;bottom:0;height:90px;background:#ddd'>Çerez kullanıyoruz <button onclick='cookies.remove()'>Yalnızca gerekli</button></div>"), 700);
    el("join").onclick = async () => {
      try { el("result").textContent = "Kayıt kodu: " + (await send("/api/send", { mail: el("mail").value })).code; } catch { failed(el("result")); }
    };`),
  "/confirm": page("Üyelik", `<p>Paket: Aylık</p><button id="cancel">Üyeliği iptal et</button><p id="result"></p>`, `
    el("cancel").onclick = async () => {
      if (!confirm("Üyelik iptal edilsin mi?")) return;
      try { el("result").textContent = "İptal kodu: " + (await send("/api/send", { action: "cancel" })).code; } catch { failed(el("result")); }
    };`),
  "/modal": page("Yayın", `<button id="publish">Yayınla</button><p id="result"></p>`, `
    el("publish").onclick = () => setTimeout(() => {
      document.body.insertAdjacentHTML("beforeend", "<div id='ask' role='dialog' aria-modal='true' style='position:fixed;inset:30% 25%;background:#eee;padding:16px'><h2>Şimdi yayınlansın mı?</h2><button id='yes'>Evet, yayınla</button> <button onclick='ask.remove()'>Vazgeç</button></div>");
      el("yes").onclick = async () => {
        el("ask").remove();
        el("result").textContent = "Yayınlanıyor…";
        try { el("result").textContent = "Yayın kodu: " + (await send("/api/send", { action: "publish" })).code; } catch { failed(el("result")); }
      };
    }, 200);`),
  "/marks": page("Kupa", `<p>Renk: <b id="colour">beyaz</b></p>${["beyaz", "lacivert", "turuncu"].map((name) => `<div class="mark" data-colour="${name}" style="background:gray"></div>`).join("")}<div><div>Yazı</div><input id="words"></div><button id="order">Sipariş ver</button><p id="result"></p>`, `
    document.querySelectorAll(".mark").forEach((mark) => { mark.onclick = () => { el("colour").textContent = mark.dataset.colour; }; });
    el("order").onclick = async () => {
      try { el("result").textContent = "Sipariş kodu: " + (await send("/api/send", { colour: el("colour").textContent, words: el("words").value })).code; } catch { failed(el("result")); }
    };`),
  "/dependent": page("Teslimat", `<label>İl <select id="city"><option>Seçiniz</option><option>Ankara</option><option>Bursa</option><option>İzmir</option></select></label> <label>İlçe <select id="district" disabled><option>Seçiniz</option></select></label> <button id="save">Kaydet</button><p id="result"></p>`, `
    el("city").onchange = async () => {
      el("district").disabled = true;
      el("district").innerHTML = "<option>Seçiniz</option>";
      try {
        const { items } = await load("/api/districts?city=" + encodeURIComponent(el("city").value));
        el("district").insertAdjacentHTML("beforeend", items.map((name) => "<option>" + name + "</option>").join(""));
        el("district").disabled = false;
      } catch { failed(el("result")); }
    };
    el("save").onclick = async () => {
      try { el("result").textContent = "Kayıt kodu: " + (await send("/api/send", { city: el("city").value, district: el("district").value })).code; } catch { failed(el("result")); }
    };`),
  "/redrawn": page("Canlı borsa", `<table><thead><tr><th>Ad</th><th>Tutar</th><th></th></tr></thead><tbody id="rows"></tbody></table><p id="result"></p>`, `
    const names = ["Akasya", "Begonya", "Ceviz", "Defne"];
    const draw = () => { el("rows").innerHTML = names.map((name) => "<tr><td>" + name + "</td><td>" + (100 + Math.floor(Math.random() * 9)) + " TL</td><td><button data-name='" + name + "'>Al</button></td></tr>").join(""); };
    draw();
    setInterval(draw, 350);
    el("rows").onclick = async ({ target }) => {
      if (!target.dataset.name) return;
      try { el("result").textContent = "İşlem kodu: " + (await send("/api/send", { buy: target.dataset.name })).code; } catch { failed(el("result")); }
    };`),
  "/suggest": page("Ürün bul", `<input id="search" placeholder="Ürün ara"><div id="offers"></div><p id="chosen"></p>`, `
    let timer, latest = 0;
    el("search").oninput = () => {
      clearTimeout(timer);
      timer = setTimeout(async () => {
        const asked = ++latest;
        try {
          const { items } = await load("/api/products?search=" + encodeURIComponent(el("search").value));
          if (asked !== latest) return;
          el("offers").innerHTML = items.map(({ name, price }) => "<div style='cursor:pointer' data-price='" + price + "'>" + name + "</div>").join("");
        } catch { failed(el("chosen")); }
      }, 250);
    };
    el("offers").onclick = ({ target }) => { el("chosen").textContent = target.textContent + " fiyatı " + target.dataset.price + " TL"; };`),
  "/refusing": page("Başvuru", `<label>Ad <input id="name"></label> <label>Telefon <input id="phone"></label> <button id="apply">Başvur</button><p id="result"></p>`, `
    el("apply").onclick = async () => {
      el("result").textContent = "Gönderiliyor…";
      try {
        const { code, problem } = await send("/api/apply", { name: el("name").value, phone: el("phone").value });
        el("result").textContent = problem ?? "Başvuru alındı.";
        if (code) setTimeout(() => { el("result").textContent = "Başvuru alındı. Numaranız: " + code; }, 600);
      } catch { failed(el("result")); }
    };`),
  "/framed": page("Tarife", `<div style="height:1500px">Aşağıda</div><iframe title="Tarife tablosu" src="about:blank" width="600" height="260"></iframe><div style="height:900px"></div><button>Sayfa sonu</button>`, `
    document.querySelector("iframe").src = at("/frame");`),
  "/frame": page("Ücretler", `<button id="tab">Mesafeler</button><div id="content">Ücretler burada.</div>`, `
    el("tab").onclick = async () => {
      el("content").textContent = "Yükleniyor…";
      try { el("content").textContent = "Ankara – Bursa: " + (await load("/api/distance")).kilometres + " km"; } catch { failed(el("content")); }
    };`),
};
