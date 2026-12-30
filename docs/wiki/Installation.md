[English](#english) | [Türkçe](#türkçe)

## English

### Install Tekmil

You need Node.js 22 or later, and Chrome, Edge, Brave or Firefox.

```
npx -y https://github.com/alpayklncrsln/tekmil/releases/latest/download/tekmil.tgz setup
```

This installs Tekmil into `~/.tekmil/app` and adds it to Claude Code if you use it. For another AI tool it prints the settings to paste. Run the same command again to update.

To build it from source instead:

```
git clone https://github.com/alpayklncrsln/tekmil.git
cd tekmil
npm install
npm run build
```

With pnpm, `pnpm import` first takes the tested versions over from `package-lock.json`:

```
pnpm import
pnpm install --frozen-lockfile
pnpm run build
```

If you built it yourself, add it to the MCP settings of your AI tool. Write the full path of the folder in place of `<folder>`:

```json
{
  "mcpServers": {
    "tekmil": { "command": "node", "args": ["<folder>/dist/src/main.js"] }
  }
}
```

Restart the AI tool, then ask for a job in plain words: *"Open example.com with Tekmil and tell me the heading."*

The live view is in Turkish by default. For English, see [Settings](https://github.com/alpayklncrsln/tekmil/wiki/Settings#english).

### Hand browser steps to a cheaper model (Claude Code)

The model you talk to keeps the plan; a cheaper one (Haiku) carries out the browser steps in the background and returns a short report with the path of its notes. Set it up once, then restart Claude Code and ask: *"Do this with tekmil-runner: …"*

```
node ~/.tekmil/app/node_modules/tekmil/dist/src/bin.js agent
```

If you built Tekmil from source, run `node dist/src/bin.js agent` in the project folder. The notes in `~/.tekmil/notes` hold every run with its steps and full report, without what was typed into password fields. To use another model, change `model: haiku` in `~/.claude/agents/tekmil-runner.md`; to remove it, delete that file.

### Connect your own Chrome (experimental)

By default Tekmil uses a separate, empty browser. Connect your own Chrome only when a job needs your logins.

> **Risk:** While connected, the agent can act as you on every site you are signed in to. Use it only for jobs you trust and turn it off afterwards.

1. In the Chrome profile you want to use, open `chrome://extensions` (in Brave, `brave://extensions`), turn on **Developer mode**, choose **Load unpacked** and pick the `extension` folder of this project. With the one-line installation it is `~/.tekmil/app/node_modules/tekmil/extension`.
2. Add this to `~/.tekmil/config.json`: `{ "browser": { "connect": "extension" } }`
3. Restart Tekmil, open the live view and choose your profile at the top. Tekmil never chooses for you.
4. When a job starts, Chrome shows Tekmil's permission page. Allow it within 45 seconds.

The extension only reaches the tabs Tekmil opened, the tabs opened from them, and a tab in which you start a recording yourself. To disconnect, press **Cancel** on the bar Chrome shows at the top.

#### Record and run jobs from the extension

Click the Tekmil button in the browser's toolbar. Tekmil starts by itself; your AI tool does not have to be open. It ends when you close the browser or do not use it for ten minutes. The one-line installation prepares this. If you built Tekmil from source, run `node dist/src/bin.js extension` once in the project folder. After an update, press the reload arrow of Tekmil on the extensions page.

- **Record a job:** open the page, write a name and press **Start recording**. Do the job once, then press **Finish and save**. Tekmil does not store passwords. If you leave the password box empty when you run the job, the password your browser has saved for that site is used; Tekmil does not read it, it only checks that the field is filled. Without a saved one it stops and asks you to type it on the page. If you have several accounts and the job does not type the user name, the account your browser puts first is used.
- **Run a saved job:** choose it from the list, fill in what it asks for and press **Run**. It works in a new tab and leaves the result open. Before a payment it stops and asks you.

Each job also has these in the same window:

- **Groups and search:** jobs are grouped by site, with those of the open site first, and the button shows how many it has. Open the window with `Alt+Shift+K`, type part of a name and press Enter to run it. You can change the shortcut at `chrome://extensions/shortcuts`.
- **History:** the last five runs, and whether the result changed. While a job runs, the button shows its progress; it turns red when a job fails.
- **Guide:** saves the steps as a page you can share.
- **Run details:** press the name of a job, then a run, to see its steps and times. **Full details** shows the same run on its own page. If you choose **Take pictures** or **Record a video** before running, they appear there too; they contain everything that is visible on the page. **Keep history** at the bottom sets how long runs are kept; a shorter period deletes older ones at once.
- **Playwright code:** saves the job as a Playwright test. Steps that have no counterpart are marked in the file as not converted.

Select something on a page and right-click it for two more:

- **Track this:** saves a job that reads that value. Each run tells you whether it changed. It does not run by itself.
- **Export the table to Excel:** saves the table around your selection as a CSV file that Excel opens.

To count the jobs of the open site, the extension looks at the addresses of your tabs. They stay inside the browser and are not sent to Tekmil or the AI.

The Firefox extension does not have this button yet. On Linux, browsers installed with Snap or Flatpak may not be able to start Tekmil themselves.

#### Firefox

1. Build Tekmil with `npm run build`. The Firefox extension is written to `dist/firefox-extension`.
2. In the Firefox profile you want to use, open `about:debugging#/runtime/this-firefox`, choose **Load Temporary Add-on** and pick `dist/firefox-extension/manifest.json`.
3. Add this to `~/.tekmil/config.json`: `{ "browser": { "name": "firefox", "connect": "extension" } }`
4. Restart Tekmil. When a job starts, allow it on the page that opens.

**Load it again each time you start Firefox (step 2).** Mozilla has not signed the extension yet, so Firefox removes it when it closes. To keep it, sign it with your own Mozilla account: `npx web-ext sign --channel unlisted --source-dir dist/firefox-extension`.

In Firefox a page can tell that Tekmil's clicks are not made by a person, so a few buttons may not react. Menus that open only while the mouse is over them may stay closed. Tekmil cannot choose files or answer question windows there; it asks you to do it. `request` steps do not work either, because the extension does not ask for permission to read your cookies.

## Türkçe

### Tekmil'i kurma

Node.js 22 veya üstü ile Chrome, Edge, Brave ya da Firefox gerekir.

```
npx -y https://github.com/alpayklncrsln/tekmil/releases/latest/download/tekmil.tgz setup
```

Bu komut Tekmil'i `~/.tekmil/app` klasörüne kurar, kullanıyorsan Claude Code'a da ekler. Başka bir yapay zekâ aracı için yapıştıracağın ayarı ekrana yazar. Güncellemek için aynı komutu yeniden çalıştır.

Kaynak koddan derlemek istersen:

```
git clone https://github.com/alpayklncrsln/tekmil.git
cd tekmil
npm install
npm run build
```

pnpm kullanıyorsan önce `pnpm import` ile denenmiş sürümleri `package-lock.json` dosyasından al:

```
pnpm import
pnpm install --frozen-lockfile
pnpm run build
```

Kendin derlediysen yapay zekâ aracının MCP ayarına ekle. `<klasör>` yerine klasörün tam yolunu yaz:

```json
{
  "mcpServers": {
    "tekmil": { "command": "node", "args": ["<klasör>/dist/src/main.js"] }
  }
}
```

Aracı yeniden başlat, sonra normal cümleyle iş iste: *"Tekmil ile example.com'u aç, başlığını söyle."*

### Tarayıcı adımlarını ucuz modele yaptırma (Claude Code)

Planı konuştuğun model yapar; daha ucuz bir model (Haiku) tarayıcı adımlarını arka planda yürütür, kısa bir rapor ve notlarının yolunu döner. Bir kez kur, Claude Code'u yeniden başlat ve iste: *"Bunu tekmil-runner ile yap: …"*

```
node ~/.tekmil/app/node_modules/tekmil/dist/src/bin.js agent
```

Ayrıntılar [kılavuzda](https://github.com/alpayklncrsln/tekmil/blob/main/docs/KILAVUZ.md).

### Kendi Chrome'una bağlama (deneme aşamasında)

Tekmil normalde ayrı ve boş bir tarayıcı kullanır. Kendi Chrome'unu yalnızca iş senin girişlerini gerektiriyorsa bağla.

> **Risk:** Bağlıyken ajan, giriş yaptığın bütün sitelerde senin adına işlem yapabilir. Yalnızca güvendiğin işlerde kullan, bitince kapat.

1. Kullanacağın Chrome profilinde `chrome://extensions` sayfasını (Brave'de `brave://extensions`) aç, **Geliştirici modu**nu aç, **Paketlenmemiş öğe yükle** ile bu projedeki `extension` klasörünü seç. Tek satırla kurduysan klasör `~/.tekmil/app/node_modules/tekmil/extension` içindedir.
2. `~/.tekmil/config.json` dosyasına şunu ekle: `{ "browser": { "connect": "extension" } }`
3. Tekmil'i yeniden başlat, canlı paneli aç ve üstten profilini seç. Tekmil senin yerine seçmez.
4. İş başlarken Chrome'da Tekmil'in izin sayfası açılır. 45 saniye içinde **İzin ver**'e bas.

Eklenti yalnızca Tekmil'in açtığı sekmelere, onlardan açılanlara ve senin kayıt başlattığın sekmeye erişir. Bağlantıyı kesmek için Chrome'un üstte gösterdiği şeritte **İptal**'e bas.

#### Eklentiden iş kaydetme ve çalıştırma

Tarayıcının araç çubuğundaki Tekmil düğmesine bas. Tekmil kendiliğinden başlar; yapay zekâ aracının açık olması gerekmez. Tarayıcıyı kapatınca ya da on dakika kullanmayınca kapanır. Tek satırlık kurulum bunu hazırlar. Kaynak koddan derlediysen proje klasöründe bir kez `node dist/src/bin.js extension` çalıştır. Güncellemeden sonra eklentiler sayfasında Tekmil'in yenile okuna bas.

- **İş kaydetme:** sayfayı aç, bir ad yaz, **Kaydı başlat**'a bas. İşi bir kez yap, sonra **Bitir ve kaydet**'e bas. Tekmil şifreleri saklamaz. İş çalışırken şifre kutusunu boş bırakırsan tarayıcının o site için kayıtlı şifresi kullanılır; Tekmil şifreyi okumaz, yalnızca alanın dolduğuna bakar. Kayıtlı şifre yoksa durur ve sayfaya yazmanı ister. Birden çok hesabın varsa ve iş kullanıcı adını yazmıyorsa tarayıcının öne koyduğu hesap kullanılır.
- **Kayıtlı işi çalıştırma:** listeden seç, istediği bilgileri doldur, **Çalıştır**'a bas. İş yeni sekmede yapılır, sonucu açık kalır. Ödemeden önce durup sana sorar.

Aynı pencerede her iş için şunlar da var:

- **Gruplar ve arama:** işler sitelere göre ayrılır, açık olan sitenin işleri üstte durur ve sayısı düğmede görünür. Pencereyi `Alt+Shift+K` ile aç, adın bir parçasını yaz, Enter'a basınca iş çalışır. Kısayolu `chrome://extensions/shortcuts` sayfasından değiştirebilirsin.
- **Geçmiş:** son beş çalışma ve sonucun değişip değişmediği. İş çalışırken düğmede ilerlemesi görünür, iş bozulursa düğme kırmızı olur.
- **Rehber:** adımları paylaşabileceğin bir sayfa olarak kaydeder.
- **Çalışma ayrıntısı:** işin adına, sonra bir çalışmaya basınca adımları ve süreleri açılır. **Tam ayrıntı** aynı çalışmayı ayrı sayfada gösterir. Çalıştırmadan önce **Fotoğraf çek** ya da **Video kaydet** seçilirse onlar da o sayfada olur; fotoğraf ve videoda ekranda görünen her şey yer alır. Ne kadar saklanacağı pencerenin altındaki **Geçmiş süresi** ile seçilir; süreyi kısaltmak eskileri hemen siler.
- **Playwright kodu:** işi Playwright testi olarak kaydeder. Karşılığı olmayan adımlar dosyada "Çevrilemedi" diye işaretlenir.

Sayfada bir yeri seçip sağ tıklayınca iki seçenek daha çıkar:

- **Bunu takip et:** o değeri okuyan bir iş kaydeder. Her çalıştırdığında değişip değişmediğini söyler. Kendiliğinden çalışmaz.
- **Tabloyu Excel'e çıkar:** seçtiğin yerin bulunduğu tabloyu Excel'in açtığı bir CSV dosyası olarak kaydeder.

Eklenti, açık sitenin işlerini sayabilmek için sekmelerinin adreslerine bakar. Adresler tarayıcının içinde kalır; Tekmil'e ya da yapay zekâya gönderilmez.

Firefox eklentisinde bu düğme henüz yok. Linux'ta Snap ya da Flatpak ile kurulu tarayıcılar Tekmil'i kendileri başlatamayabilir.

#### Firefox

1. Tekmil'i `npm run build` ile derle. Firefox eklentisi `dist/firefox-extension` klasörüne yazılır.
2. Kullanacağın Firefox profilinde `about:debugging#/runtime/this-firefox` sayfasını aç, **Geçici Eklenti Yükle** ile `dist/firefox-extension/manifest.json` dosyasını seç.
3. `~/.tekmil/config.json` dosyasına şunu ekle: `{ "browser": { "name": "firefox", "connect": "extension" } }`
4. Tekmil'i yeniden başlat. İş başlarken açılan sayfada **İzin ver**'e bas.

**Firefox'u her açtığında eklentiyi yeniden yükle (2. adım).** Eklenti şu an imzasız olduğu için Firefox kapanınca silinir. Kalıcı olması için kendi Mozilla hesabınla imzala: `npx web-ext sign --channel unlisted --source-dir dist/firefox-extension`.

Firefox'ta sayfa, Tekmil'in tıklamalarını bir insanın yapmadığını görebilir; bu yüzden az sayıda düğme tepki vermeyebilir. Yalnızca fare üzerindeyken açılan menüler kapalı kalabilir. Tekmil orada dosya seçemez ve soru pencerelerini yanıtlayamaz, bunları senden ister. Eklenti çerezlerini okuma izni istemediği için `request` adımları da çalışmaz.
