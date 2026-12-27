[English](#english) | [Türkçe](#türkçe)

## English

### Install Tekmil

You need Node.js 22 or later, and Chrome or Edge.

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

Add it to the MCP settings of your AI tool. Write the full path of the folder in place of `<folder>`:

```json
{
  "mcpServers": {
    "tekmil": { "command": "node", "args": ["<folder>/dist/src/main.js"] }
  }
}
```

Restart the AI tool, then ask for a job in plain words: *"Open example.com with Tekmil and tell me the heading."*

The live view is in Turkish by default. For English, see [Settings](https://github.com/alpayklncrsln/tekmil/wiki/Settings#english).

### Connect your own Chrome (experimental)

By default Tekmil uses a separate, empty browser. Connect your own Chrome only when a job needs your logins.

> **Risk:** While connected, the agent can act as you on every site you are signed in to. Use it only for jobs you trust and turn it off afterwards.

1. In the Chrome profile you want to use, open `chrome://extensions`, turn on **Developer mode**, choose **Load unpacked** and pick the `extension` folder of this project.
2. Add this to `~/.tekmil/config.json`: `{ "browser": { "connect": "extension" } }`
3. Restart Tekmil, open the live view and choose your profile at the top. Tekmil never chooses for you.
4. When a job starts, Chrome shows Tekmil's permission page. Allow it within 45 seconds.

The extension only reaches the tabs Tekmil opened and the tabs opened from them. To disconnect, press **Cancel** on the bar Chrome shows at the top.

## Türkçe

### Tekmil'i kurma

Node.js 22 veya üstü ile Chrome ya da Edge gerekir.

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

Yapay zekâ aracının MCP ayarına ekle. `<klasör>` yerine klasörün tam yolunu yaz:

```json
{
  "mcpServers": {
    "tekmil": { "command": "node", "args": ["<klasör>/dist/src/main.js"] }
  }
}
```

Aracı yeniden başlat, sonra normal cümleyle iş iste: *"Tekmil ile example.com'u aç, başlığını söyle."*

### Kendi Chrome'una bağlama (deneme aşamasında)

Tekmil normalde ayrı ve boş bir tarayıcı kullanır. Kendi Chrome'unu yalnızca iş senin girişlerini gerektiriyorsa bağla.

> **Risk:** Bağlıyken ajan, giriş yaptığın bütün sitelerde senin adına işlem yapabilir. Yalnızca güvendiğin işlerde kullan, bitince kapat.

1. Kullanacağın Chrome profilinde `chrome://extensions` sayfasını aç, **Geliştirici modu**nu aç, **Paketlenmemiş öğe yükle** ile bu projedeki `extension` klasörünü seç.
2. `~/.tekmil/config.json` dosyasına şunu ekle: `{ "browser": { "connect": "extension" } }`
3. Tekmil'i yeniden başlat, canlı paneli aç ve üstten profilini seç. Tekmil senin yerine seçmez.
4. İş başlarken Chrome'da Tekmil'in izin sayfası açılır. 45 saniye içinde **İzin ver**'e bas.

Eklenti yalnızca Tekmil'in açtığı sekmelere ve onlardan açılanlara erişir. Bağlantıyı kesmek için Chrome'un üstte gösterdiği şeritte **İptal**'e bas.
