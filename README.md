# Tekmil

Yapay zekâ ajanları için Chromium tabanlı tarayıcı katmanı.

> **Tekmil:** tamamlama; işin bittiğini bildiren kısa rapor. Ajan işi verir, tarayıcı yapar ve tekmil verir.

Ajan bütün işi tek bir JSON listesiyle gönderir. Tekmil adımları kendi yürütür ve tek bir kısa rapor döner. Playwright kullanmaz; Chrome ile doğrudan CDP üzerinden konuşur.

## Kurulum

Node.js 22+ ve Chrome (veya Edge) gerekir.

```
npm install
npm run build
```

MCP ayarı:

```json
{
  "mcpServers": {
    "tekmil": { "command": "node", "args": ["<klasör>/dist/src/main.js"] }
  }
}
```

## Araçlar

- `run`: `steps` listesini yürütür. Adımlar: `goto`, `click`, `type`, `select`, `wait`, `read`, `ask`.
- `look`: açık sayfayı sade metin olarak döner.

```json
[
  { "goto": "https://pathvey.com/" },
  { "click": { "button": "Devam et" } },
  { "wait": { "text": "Kırık Saat" } }
]
```

## Canlı izleme ve müdahale

İş çalışırken Claude'da adım listesi görünür. MCP Apps destekleyen bir istemci gerekir.

- `watch` aracı izleme sayfasının adresini döner; ajan bunu sohbetin yanındaki tarayıcı panelinde açar.
- İzlenirken adımlar yavaşlar. Hız 0,5x ile 5x arasında seçilir ve sonraki işlerde de geçerlidir.
- Varsayılan tarayıcı kullanılır; sayfanın üstündeki menüden kurulu başka bir Chromium tarayıcısı seçilebilir.
- İş bitince panel, aynı iş adım adım yapılsaydı harcanacak tahmini token miktarını gösterir. Hesap yereldir, ajana gönderilmez. Hatadan sonraki denemeler ve `continues` ile işaretlenen ek adımlar aynı işe sayılır.
- Bir adıma tıklayınca canlı tarayıcı açılır; istemci destekliyorsa sağ yan panele geçer.
- Canlı tarayıcıda tıklanabilir, kaydırılabilir ve yazılabilir. Müdahale edince iş durur ve devam ettirilebilir.
- **Durdur** işi bekletir. **Devam et** kaldığı yerden sürdürür, **İşi bitir** sonucu ajana döner. **Engelle** tek bir adımı atlar.
- Kullanıcı sayfayı değiştirip **Devam et** derse Tekmil eski adımları sürdürmez. `handover` durumuyla sayfanın son halini ajana döner; ajan kalan işi buna göre yeniden verir.
- `ask` adımı işi durdurup kullanıcıya soru sorar. Rapordaki `user` satırı kullanıcının ne yaptığını ajana bildirir.

## Ayarlar

Dosya olmadan da çalışır. Değiştirmek için [tekmil.config.example.json](tekmil.config.example.json) içinden istediğin alanları `~/.tekmil/config.json` dosyasına yaz veya `TEKMIL_CONFIG` ile başka bir dosya göster.

## Komutlar

- `npm test`: testler
- `npm run benchmark`: adım adım çalışmayla karşılaştırma
- `npm run evidence -- evidence/tasks/pathvey-home.json`: görevi çalıştırır, rapor ve ekran görüntüsünü `evidence` klasörüne yazar

Kapsam ve mimari: [SCOPE.md](SCOPE.md)
