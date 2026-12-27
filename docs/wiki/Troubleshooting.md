[English](#english) | [Türkçe](#türkçe)

## English

| Problem | What to do |
| --- | --- |
| The AI tool does not see Tekmil | Check that `npm run build` finished and that the MCP setting holds the full path of `dist/src/main.js`. Restart the tool. |
| "Invalid settings" | A field in `~/.tekmil/config.json` is misspelled or has a wrong value. The message names it. |
| Browser not found | Install Chrome or Edge, or write its path in `browser.executablePath`. |
| "The browser closed right after it was started" | The browser's own last messages follow; the reason is there. |
| "No usable sandbox" on Ubuntu | Ubuntu's AppArmor blocks browsers it does not know, such as a separately downloaded Chromium. Install the official Google Chrome package, which is allowed. Do not turn the sandbox off with `--no-sandbox`: it protects your computer from web pages. |
| A button or field was not found | Use the name exactly as the page view shows it. The report lists similar names. If several match, add `near` with a text beside it. |
| The job stops too early on a slow site | Raise `timing.elementTimeoutMs` and `timing.navigationTimeoutMs`. |
| The status is `input` | A value is missing. Tell the agent, or type it into the live view yourself. |
| The status is `handover` | You changed the page yourself; the agent continues from there. This is not an error. |
| The site shows a bot check | Tekmil does not get past it. You can solve it yourself in the live view if the agent uses an `ask` step. |
| Own Chrome does not connect | Choose a profile in the live view and allow the connection in Chrome within 45 seconds. |
| Steps are slow while watching | That is on purpose. Pick a higher speed in the live view. |

Still stuck? [Open an issue](https://github.com/alpayklncrsln/tekmil/issues/new/choose). Remove passwords and personal details first.

## Türkçe

| Sorun | Ne yapmalı |
| --- | --- |
| Yapay zekâ aracı Tekmil'i görmüyor | `npm run build` bitti mi, MCP ayarında `dist/src/main.js` dosyasının tam yolu var mı bak. Aracı yeniden başlat. |
| "Invalid settings" | `~/.tekmil/config.json` içinde bir alan yanlış yazılmış ya da değeri hatalı. İletide hangisi olduğu yazar. |
| Tarayıcı bulunamadı | Chrome ya da Edge kur veya yolunu `browser.executablePath` alanına yaz. |
| "The browser closed right after it was started" | Devamında tarayıcının kendi son iletileri yazar, neden oradadır. |
| Ubuntu'da "No usable sandbox" | Ubuntu'nun AppArmor koruması, ayrıca indirilmiş Chromium gibi tanımadığı tarayıcıları engeller. İzinli olan resmî Google Chrome paketini kur. Korumayı `--no-sandbox` ile kapatma; bilgisayarını web sayfalarından korur. |
| Düğme ya da alan bulunamadı | Adı sayfa görünümünde yazdığı gibi kullan. Rapor benzer adları listeler. Birden fazlası uyuyorsa `near` ile yanındaki yazıyı ekle. |
| Yavaş sitede iş erken duruyor | `timing.elementTimeoutMs` ve `timing.navigationTimeoutMs` değerlerini artır. |
| Durum `input` | Bir değer eksik. Ajana söyle ya da canlı panelde kendin yaz. |
| Durum `handover` | Sayfayı sen değiştirdin, ajan oradan sürdürür. Hata değildir. |
| Site bot doğrulaması gösteriyor | Tekmil bunu aşmaz. Ajan `ask` adımı kullanırsa canlı panelde kendin geçebilirsin. |
| Kendi Chrome'una bağlanmıyor | Canlı panelden profil seç ve 45 saniye içinde Chrome'da izin ver. |
| İzlerken adımlar yavaş | Bilerek böyle. Canlı panelden hızı artırabilirsin. |

Çözülmedi mi? [Issue aç](https://github.com/alpayklncrsln/tekmil/issues/new/choose). Önce şifreleri ve kişisel bilgileri sil.
