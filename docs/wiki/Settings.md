[English](#english) | [Türkçe](#türkçe)

## English

Tekmil works without a settings file. To change something, write only the fields you want into `~/.tekmil/config.json` and restart Tekmil. `TEKMIL_CONFIG` can point to another file.

For an English live view:

```json
{ "timeline": { "language": "en" } }
```

| Setting | Default | What it does |
| --- | --- | --- |
| `timeline.language` | `"tr"` | Language of the live view: `"tr"` or `"en"` |
| `timeline.pictures` | `"asked"` | Photo proof of each step: `"asked"`, `"always"` or `"never"` |
| `browser.name` | `"default"` | Which browser is used: your default one, or for example `"chrome"`, `"edge"`, `"brave"` or `"firefox"` |
| `browser.headless` | `true` | `false` opens a visible browser window |
| `browser.watchIn` | `"ask"` | Where you watch: `"browser"`, `"panel"`, `"both"` or `"ask"` |
| `browser.connect` | `""` | `"extension"` uses your own Chrome; read the risk in [Installation](https://github.com/alpayklncrsln/tekmil/wiki/Installation#english) first |
| `network.allowedHosts` | `[]` | When filled in, the browser only reaches these sites |
| `behavior.confirmDialogs` | `"dismiss"` | Confirmation windows are declined unless a step accepts them |
| `behavior.allowScripts` | `true` | `false` turns off the read-only `script` step |
| `files.uploadDirectory` | `""` | Only files in this folder can be uploaded; when empty, the folder Tekmil runs in |
| `files.allowSecretUploads` | `false` | `true` also lets secret files such as `.env` and keys be uploaded |
| `jobs.permissions` | `{}` | Per saved job: `"run"`, `"ask"` (asks you first) or `"never"`. Goes by the name of the job |
| `jobs.defaultPermission` | `"run"` | The same for saved jobs not named above |
| `jobs.repair` | `true` | Finds a renamed button or field by its identity in the page code and updates the saved job |
| `jobs.historyDays` | `30` | How many days the runs of saved jobs are kept, at most the last 100 of each job; older ones are deleted with their pictures and video. `0` keeps nothing |
| `behavior.confirmPayments` | `true` | Shows the amount and waits for your approval before a payment button is pressed |
| `notifications.desktop` | `true` | `--notify` shows a desktop notification |
| `notifications.url` | `""` | `--notify` also posts the text to this address, such as your own ntfy topic |
| `timing.elementTimeoutMs` | `5000` | How long to look for a button or field; raise it for slow sites |
| `timing.navigationTimeoutMs` | `15000` | How long to wait for a page to open |
| `parallel.pages` | `4` | How many read-only pages open at the same time |
| `control.watchedStepDelayMs` | `1500` | Pause between steps while you are watching |

All settings: [tekmil.config.example.json](https://github.com/alpayklncrsln/tekmil/blob/main/tekmil.config.example.json)

## Türkçe

Tekmil ayar dosyası olmadan da çalışır. Bir şeyi değiştirmek için yalnızca istediğin alanları `~/.tekmil/config.json` dosyasına yaz ve Tekmil'i yeniden başlat. `TEKMIL_CONFIG` ile başka bir dosya gösterebilirsin.

Örnek, yavaş siteler için daha uzun bekleme:

```json
{ "timing": { "elementTimeoutMs": 10000 } }
```

| Ayar | Varsayılan | Ne yapar |
| --- | --- | --- |
| `timeline.language` | `"tr"` | Canlı panelin dili: `"tr"` veya `"en"` |
| `timeline.pictures` | `"asked"` | Her adımın fotoğraflı kanıtı: istenince (`"asked"`), her zaman (`"always"`), hiç (`"never"`) |
| `browser.name` | `"default"` | Kullanılacak tarayıcı: varsayılan tarayıcın ya da örneğin `"chrome"`, `"edge"`, `"brave"`, `"firefox"` |
| `browser.headless` | `true` | `false` yazılırsa tarayıcı penceresi görünür |
| `browser.watchIn` | `"ask"` | Nereden izleyeceğin: `"browser"`, `"panel"`, `"both"` ya da her seferinde sor (`"ask"`) |
| `browser.connect` | `""` | `"extension"` kendi Chrome'unu kullanır; önce [Kurulum](https://github.com/alpayklncrsln/tekmil/wiki/Installation#türkçe) sayfasındaki riski oku |
| `network.allowedHosts` | `[]` | Doluysa tarayıcı yalnızca bu sitelere çıkar |
| `behavior.confirmDialogs` | `"dismiss"` | Bir adım kabul etmedikçe onay pencereleri reddedilir |
| `behavior.allowScripts` | `true` | `false`, yalnızca okuyan `script` adımını kapatır |
| `files.uploadDirectory` | `""` | Yalnızca bu klasördeki dosyalar yüklenir; boşsa Tekmil'in çalıştığı klasör |
| `files.allowSecretUploads` | `false` | `true` olursa `.env` ve anahtar gibi gizli dosyalar da yüklenebilir |
| `jobs.permissions` | `{}` | Kayıtlı işe göre: `"run"`, `"ask"` (önce sana sorar) ya da `"never"`. İşin adına bakar |
| `jobs.defaultPermission` | `"run"` | Yukarıda adı geçmeyen kayıtlı işler için aynısı |
| `jobs.repair` | `true` | Adı değişen düğme ya da alanı sayfa kodundaki kimliğinden bulur ve kayıtlı işi günceller |
| `jobs.historyDays` | `30` | Kayıtlı işlerin çalışmaları kaç gün saklanır, iş başına en çok son 100; eskiler fotoğraf ve videolarıyla silinir. `0` hiç saklamaz |
| `behavior.confirmPayments` | `true` | Ödeme düğmesine basmadan önce tutarı gösterir ve onayını bekler |
| `notifications.desktop` | `true` | `--notify` masaüstü bildirimi gösterir |
| `notifications.url` | `""` | `--notify` metni bu adrese de gönderir, örneğin kendi ntfy konuna |
| `timing.elementTimeoutMs` | `5000` | Düğme ya da alanın ne kadar aranacağı; yavaş sitede artır |
| `timing.navigationTimeoutMs` | `15000` | Sayfanın açılması için bekleme |
| `parallel.pages` | `4` | Yalnızca okunan kaç sayfanın aynı anda açılacağı |
| `control.watchedStepDelayMs` | `1500` | Sen izlerken adımlar arasındaki bekleme |

Bütün ayarlar: [tekmil.config.example.json](https://github.com/alpayklncrsln/tekmil/blob/main/tekmil.config.example.json)
