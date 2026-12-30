# Tekmil kılavuzu

Bütün araçlar, adımlar ve ayarlar. Kısa tanıtım için [README](../README.tr.md).

## Araçlar

- `run`: `steps` listesini yürütür. Adımlar: `goto`, `click`, `type`, `select`, `wait`, `read`, `ask`, `repeat` ve aşağıdaki test adımları.
- `guide`: yapay zekâya bir iş türünün nasıl yaptırılacağını hazır örneklerle anlatır (`forms`, `lists`, `research`, `testing`, `network`, `devices`, `details`, `games`). Bağlanınca gelen kısa özet bu aracı tanıtır; ayrıntı yalnızca istenince okunur. Her örnek testte gerçek şemadan geçer ve her adım türü en az bir örnekte bulunur.
- `look`: açık sayfayı sade metin olarak döner. `picture: true` ile ekranın resmini döner; oyun, grafik ve harita gibi metinle okunamayan sayfalar içindir.
- `inspect`: son rapordaki bir hatanın yığın izini ve sunucu yanıtını döner.

```json
[
  { "goto": "https://pathvey.com/" },
  { "click": { "button": "Devam et" } },
  { "wait": { "text": "Kırık Saat" } }
]
```

## Hata bulma

Konsol hataları, çöken kod ve başarısız istekler, ortaya çıktıkları adımla ve kaynak dosya satırıyla rapora yazılır. Hata yoksa rapora hiçbir şey eklenmez.

```
"errors":["#1 step 2: POST /api/order returned 500 (src/pay.ts:12)"]
```

- Aynı hatalar birleştirilir, şifre ve anahtar gibi gizli bilgiler maskelenir.
- Düzeltmeden sonra aynı adımlar yeniden gönderilir. `sinceLastRun` düzelen, süren ve yeni hataları sayar. Yarıda kalan işte denenmeyen adımın hatası düzelmiş sayılmaz.
- Paneldeki **Tekrar çalıştır** aynı işi ajana sormadan yineler.

## Tekrarlama ve değer deneme

`repeat` adımı içindeki adımları `times` kadar tekrarlar veya `values` listesindeki her değerle bir kez dener. `waitMs` denemelerin arasında bekler.

```json
{ "repeat": {
  "values": ["ali@ornek.com", "hatalı-adres"],
  "steps": [
    { "goto": "https://ornek.com/kayit" },
    { "type": { "field": "E-posta", "text": "{{value}}" } },
    { "click": { "button": "Gönder" } },
    { "wait": { "text": "Teşekkürler" } }
  ]
} }
```

Bir deneme kalsa da diğerleri çalışır; rapor hangi değerin neden kaldığını söyler. Değerler nesne olursa alanlar `{{ad}}` gibi kendi adlarıyla kullanılır.

## Test adımları

| Adım | Ne yapar |
| --- | --- |
| `{"screen":"phone"}` | Ekranı `phone`, `tablet`, `desktop` veya `1440x900` gibi bir boyuta getirir; sığmayan içeriği bildirir |
| `{"hover":{"button":"Menü"}}`, `{"press":"Enter"}`, `{"scroll":"bottom"}` | Üzerine gelir, tuşa basar, kaydırır |
| `{"upload":{"field":"Belge","file":"ornek.pdf"}}` | Yükleme klasöründeki dosyayı ekler; klasör dışına çıkmaz. `.env`, anahtar ve gizli klasörlerdeki dosyaları yüklemez (`files.allowSecretUploads`) |
| `{"download":{"link":"Rapor","name":"rapor"}}` | Dosyayı indirir ve yerini rapora yazar |
| `{"frame":"Kart"}` | iframe içinde çalışır, içindeki çerçevelere de girilebilir; `main` sayfaya döner |
| `{"click":{"button":"Kapat","near":"Ayşe Kaya"}}` | Aynı adlı düğmelerden, yanında bu yazı olanı seçer |
| `{"click":{"element":"215","near":"Çimento"}}` | Düğme olmayan hücreyi, kartı ya da menü yazısını görünen adıyla bulur |
| `{"wait":{"text":"Kaydedildi","stableMs":1500}}` | Yazının çıkıp bu süre boyunca kalmasını bekler |
| `{"drag":{"from":{"button":"A"},"to":{"button":"B"}}}` | Sürükleyip bırakır |
| `{"request":{"url":"https://…","status":200}}` | API'yi tarayıcının oturumuyla dener; içerik ve süre de doğrulanabilir |
| `{"login":{"save":"ali"}}` | Oturumu saklar; `use` geri açar, `clear` kapatır. Saklanan oturum bilgisayarda şifreli durur (AES-256). Anahtarı Windows'ta ve Mac'te işletim sistemi korur; Linux'ta yalnızca senin okuyabildiğin bir dosyadadır |
| `{"environment":{"language":"de-DE","timezone":"…"}}` | Dil, saat dilimi, konum, koyu tema ve tarih dener |
| `{"press":"Control+Shift+K"}` | Tuş birleşimine basar |
| `{"document":{"name":"yontem","url":"https://…/makale.pdf","find":"örneklem"}}` | PDF'ten yalnızca aranan paragrafları sayfa numarasıyla okur; `pages` ile sayfa seçilir. Şifreli ve taranmış PDF okunmaz |
| `{"links":{"maxPages":50}}` | Sitedeki kırık bağlantıları bulur; çerez göndermez |
| `{"repeat":{"from":"musteriler.csv","steps":[…]}}` | Adımları dosyanın her satırı için yapar; `{{Sütun}}` yerine o satırın değeri gelir. Dosya yapay zekâya okutulmaz (yalnızca en sonda açık kalan sayfa raporda görünebilir), sonuçlar yeni bir CSV'ye yazılır; `.xlsx` dosyasının ilk sayfası da okunur; `only` ile yalnızca kalan satırlar denenir |
| `{"tick":{"field":"Onaylıyorum","on":true}}` | Kutuyu istenen duruma getirir; zaten öyleyse dokunmaz |
| `{"hold":{"key":"ArrowRight","ms":400}}` | Tuşu verilen süre basılı tutar |
| `{"collect":{"name":"fiyatlar","like":"Kırmızı defter"}}` | Bir ürünün adından bütün listeyi bulur; ad, fiyat ve adres toplar |
| `{"read":{"name":"özet","selector":"table","maxLength":5000}}` | Uzun metni kesmeden okur, en çok 20.000 karakter |
| `{"read":{"name":"sayfa"}}` | Yalnızca ad verilirse bütün sayfanın görünümünü okur |
| `{"dialog":{"accept":true}}` | Bir sonraki onay penceresini kabul eder; `text` sorulan yazıyı doldurur. Yazılmazsa pencere reddedilir |
| `{"click":{"selector":".kart img"}}` | Adı olmayan öğeyi CSS seçiciyle bulur |
| `{"script":{"name":"toplam","code":"return …"}}` | Sayfadan küçük bir hesapla cevap çıkarır. Yalnızca okur: sayfayı değiştirebilecek kodu tarayıcı reddeder. `behavior.allowScripts: false` ile kapatılır; açık tarayıcına bağlıyken reddedilir |
| `{"submit":{"on":{"button":"Gönder"},"result":"yanit"}}` | Tıklar, sayfanın yanıtını bekler ve yalnızca yeni çıkan satırları verir. Yanıtın devamı sonradan gelirse aynı yanıta eklenir (`timing.lateAnswerMs`) |
| `{"wait":{"stableMs":800}}` | Sayfanın bu süre boyunca değişmemesini bekler |
| `{"fill":{"Ad":"Ada","Şehir":"Ankara","Onaylıyorum":true}}` | Birçok alanı tek adımda doldurur: metin, liste seçeneği veya kutu |
| `{"mouse":{"on":{"button":"Dosya"},"double":true}}` | Çift, sağ veya orta tıklama; `keys` ile Ctrl ya da Shift basılı tutulur |
| `{"drop":{"on":{"selector":".alan"},"file":"cv.pdf"}}` | Dosyayı sayfanın bir yerine bırakır |
| `{"back":true}` | Önceki sayfaya döner |
| `{"traffic":{"name":"istekler"}}` | Sayfanın gönderdiği istekleri listeler; `contains` süzer, `body` yanıtın kendisini verir. Bilinen gizli değerler maskelenir |
| `{"console":{"name":"konsol"}}` | Sayfanın konsola yazdığı her şeyi verir |
| `{"picture":{"name":"sayfa","full":true}}` | Ekranın, bütün sayfanın veya `selector` ile tek bir parçanın resmini kaydeder |
| `{"type":{"field":"Ara","text":"ank","slowly":true}}` | Harf harf yazar; yazdıkça öneri çıkaran kutular için |
| `{"passkey":"on"}` | Geçiş anahtarı (passkey) isteyen girişleri sanal anahtarla dener |
| `{"wait":{"message":"…"}}` | WebSocket veya olay akışından gelen iletiyi bekler |
| `{"mock":{"url":"*/graphql","bodyContains":"Orders","body":"…"}}` | Yalnızca o GraphQL isteğini taklit eder; `replace` gerçek yanıtın bir kısmını değiştirir |
| `{"compare":{"name":"ana","ignore":["#saat"]}}` | Görünümü karşılaştırır, sürekli değişen parçaları saymaz |
| `{"clipboard":{"set":""}}` | Sayfaya ayrı bir pano verir, senin panona dokunmaz; `expect` kopyalanan metni doğrular |
| `{"socket":{"url":"wss://…","messages":["…"]}}` | WebSocket sunucusunun yerine geçer |
| `{"swipe":{"direction":"left"}}`, `{"pinch":{"scale":2}}` | Dokunmatik ekran hareketleri; önce `{"screen":"phone"}` gerekir |
| `{"reference":{"doi":"10.…","title":"…"}}` | Kaynağı Crossref'te arar; bilinmeyen, geri çekilmiş veya başlığı tutmayan kaynakta kalır. DOI Crossref'e gönderilir |
| `{"network":"offline"}` | Bağlantıyı keser; `slow` yavaşlatır, `online` düzeltir |
| `{"mock":{"url":"*/api/*","status":500}}` | Sunucu yerine sahte yanıt verir |
| `{"expect":{"absent":"Hata"}}` | Yazının sayfada olmadığını doğrular; `field` + `value` alanın değerini, `selector` + `count` öğe sayısını doğrular |
| `{"when":{"text":"Çerezler","steps":[…]}}` | Yalnızca görünürse içindeki adımları yapar |
| `{"check":"accessibility"}`, `{"check":"speed"}` | Erişilebilirlik sorunlarını veya açılış hızını raporlar |
| `{"compare":{"name":"ana sayfa"}}` | Görünümü ilk kayıtla karşılaştırır; `update` yeni hali kabul eder |

Yeni sekmede açılan sayfalar aynı sekmede sürdürülür. Ana sayfayla haberleşen pencerelerde (ödeme, başka hesapla giriş) ana sayfa açık kalır; adımlar pencerede çalışır, kapanınca ana sayfaya döner. Açık Chrome'a bağlıyken pencereler yine aynı sekmede açılır. Bu davranış `behavior.newTabs` ile kapatılabilir.

Ekran, ağ ve sahte yanıt ayarları sayfa açan bir sonraki işte sıfırlanır.

`run` seçenekleri: `saveAs` başarılı işi adıyla saklar, `saved` onu yeniden çalıştırır, `browsers` işi seçilen her tarayıcıda dener, farklı `session` adı verilen işler ayrı çerezlerle aynı anda yürür. Art arda yalnızca okunan sayfalar aynı girişle, en çok dördü birden açılır (`parallel.pages`, `1` yazılırsa kapanır). Aynı sitede tıklama ya da yazma yapıldıysa sayfalar sırayla açılır. Hiçbir şey göndermeyen, yalnızca arayan tekrarlar `repeat` içinde `lookupOnly: true` ile tıklama ve filtre içerse de aynı anda yürür. Panel en son başlayan işi gösterir. Saklanan işler, içindeki yazılarla birlikte düz metin olarak `~/.tekmil/jobs` klasöründe durur. Şifreler saklanmaz: yerlerine `{{Parola}}` gibi bir boşluk konur ve iş yeniden çalışırken değer `inputs` ile istenir. Şifre bir `repeat` adımının içindeyse iş hiç saklanmaz.

## Canlı izleme ve müdahale

İş çalışırken Claude'da adım listesi görünür. MCP Apps destekleyen bir istemci gerekir.

- `watch` aracı izleme sayfasının adresini döner; ajan bunu sohbetin yanındaki tarayıcı panelinde açar.
- Panel bir kez açılır; her iş ayrı bir sekmede durur. Eski sekmeye tıklayınca o işin adımları ve sonucu gelir, yeni iş seni oradan koparmaz. En sağdaki sekme son iştir; ona dönünce yeni işler yine kendiliğinden izlenir. Son 50 iş, Tekmil kapanana kadar durur.
- İzlenirken adımlar yavaşlar. Hız 0,5x ile 5x arasında seçilir ve sonraki işlerde de geçerlidir.
- Varsayılan tarayıcı kullanılır; sayfanın üstündeki menüden kurulu başka bir tarayıcı seçilebilir. Firefox desteği yeni ve eksikleri var: `script` adımı, dokunma hareketleri, yavaş ağ, koyu tema, geçiş anahtarı ve MHTML kopyası yok; canlı bağlantı mesajları da beklenemez. Kendi Firefox profilin, henüz deneme aşamasındaki ayrı bir eklentiyle kullanılır. İş bunlardan birini isterse Tekmil bunu söyler. Safari desteklenmez.
- İş bitince panel, Tekmil'e giden ve ondan dönen metnin yaklaşık token miktarını gösterir (4 karakter 1 token sayılır). Yanında, aynı iş Tekmil'siz ve adım adım yapılsaydı ne harcanacağının tahmini durur. Tahmin, sayfanın her adımda baştan okunduğunu varsayar; az okuyan bir yapay zekâda gerçek fark daha küçük olabilir. Hesap yereldir, ajana gönderilmez. Hatadan sonraki denemeler ve `continues` ile işaretlenen ek adımlar aynı işe sayılır.
- Bir adıma tıklayınca canlı tarayıcı açılır; istemci destekliyorsa sağ yan panele geçer.
- Canlı tarayıcıda tıklanabilir, kaydırılabilir ve yazılabilir. Müdahale edince iş durur ve devam ettirilebilir.
- **Durdur** işi bekletir. **Devam et** kaldığı yerden sürdürür, **İşi bitir** sonucu ajana döner. **Engelle** tek bir adımı atlar.
- Kullanıcı sayfayı değiştirip **Devam et** derse Tekmil eski adımları sürdürmez. `handover` durumuyla sayfanın son halini ajana döner; ajan kalan işi buna göre yeniden verir.
- Metni verilmeyen bir alana gelince veya zorunlu alan boşken form gönderilince Tekmil durur ve `input` durumuyla alanın adını ve sayfayı ajana döner. Ajan değeri verip `continues` ile sürdürür, bilmiyorsa kullanıcıya sorar.
- Şifre alanları da `type` ile doldurulur. Şifre panelde ve raporda gösterilmez; ajan bilmiyorsa kullanıcı canlı tarayıcıda kendisi yazabilir.
- `ask` adımı işi durdurup kullanıcıya soru sorar. Rapordaki `user` satırı kullanıcının ne yaptığını ajana bildirir.

## Göstererek iş kaydetme

`capture` adımı işi durdurur; canlı tarayıcıda yaptıkların adımlara çevrilir ve **Devam et** deyince iş olarak saklanır. Sonra `saved` ile yeniden çalışır.

```json
[{ "goto": "https://ornek.com" }, { "capture": { "saveAs": "giris", "message": "Bir kez giriş yap" } }]
```

- Tıklama, yazma, seçim, tuş ve panelin geri düğmesi kaydedilir. Kaydırma kaydedilmez.
- Şifre, kart ve kod alanlarının değeri saklanmaz. Tekrar çalışırken iş o alanda `input` durumuyla durur ve değeri ister. Diğer alanlara yazdıkların düz metin olarak saklanır.
- Adı olmayan öğeler, dosya seçimi ve iframe içi işlemler kaydedilemez; raporda `not recorded` diye yazılır.

## Veri toplama

`collect` bir tabloyu veya listeyi sayfa sayfa gezer, satırları CSV ve JSON olarak kaydeder. Rapora yalnızca satır sayısı, dosya yolu ve ilk üç satır döner. JSON dosyasında her sayfanın adresi ve alındığı zaman da vardır. "Sonraki" düğmesi `›` gibi bir işaretse adı olarak işareti yazabilirsin; düğme ilk sayfada bulunamazsa rapor bunu söyler.

```json
{ "collect": { "name": "fiyatlar", "rows": ".urun", "columns": { "ad": "h2", "fiyat": ".fiyat", "adres": "a@href" }, "next": { "link": "Sonraki" } } }
```

`rows` yazılmazsa ilk tablo alınır. `next` için `"scroll"` yazılırsa sayfa kaydırılarak devam edilir. Sayfalar arasında varsayılan olarak 1 saniye beklenir. Dosyalar `~/.tekmil/data` klasörüne yazılır, eskilerin üzerine yazılmaz.

Yalnızca cevap gerekiyorsa `where` satırları süzer, `sort` sıralar (`"-fiyat"` büyükten küçüğe), `sample` rapora kaç satır yazılacağını belirler. Sayı sütunlarının toplamı raporda hazır gelir. Kaydırdıkça satırlarını yenileyen listeler sonuna kadar okunur.

Eksik veri sessizce geçmesin diye `minRows`, `required` ve `key` eklenebilir: satır az, zorunlu sütun boş veya anahtar tekrarlıysa adım kalır, dosya yine de saklanır. Bulunamayan değer JSON'da `null` olur; bir sütun bütün satırlarda boşsa rapor bunu ve satırda gerçekte ne olduğunu yazar. Tablo kayıtların yalnızca bir bölümünü gösteriyorsa kalanı nasıl toplayacağını da söyler. `compareWithLast` aynı adlı son sorunsuz toplamaya göre eklenen, silinen ve değişen satırları bildirir.

`{"archive":{"name":"kaynak"}}` sayfanın bir kopyasını adresi, zamanı ve SHA-256 özetiyle saklar; `"format":"pdf"` PDF yazar.

## Bot engeli olan siteler

Site otomatik ziyareti reddederse (örneğin bir doğrulama sayfası çıkarsa) iş ilk adımda durur ve nedeni kısaca yazar. Tekmil bu korumaları aşmaya çalışmaz. Sayfada doğrulama varsa ajan `ask` adımıyla onu canlı tarayıcıda senin geçmeni isteyebilir.

## Komut satırı ve test raporu

Hazır bir iş yapay zekâ olmadan da çalışır; sürekli test (CI) için uygundur. Hepsi geçerse çıkış kodu 0, kalan olursa 1, iş okunamazsa 2 olur.

```
node dist/src/cli.js giris.json odeme.json --html rapor.html --junit rapor.xml --retries 1
```

Dosya yerine kayıtlı bir işin adı da yazılabilir. İlk denemede kalıp tekrarda geçen iş raporda `flaky` diye işaretlenir. Ajan da `run` içinde `reportAs` ile aynı HTML raporu yazdırabilir.

`--html` ile birlikte `--record` (ajan için `reportAs` ile `record: true`) her adımdan sonra küçük bir görüntü alır ve rapora oynatılabilir bir kayıt ekler. Rapor tek dosyadır, internete bağlanmaz. Kayıt istenmedikçe alınmaz ve ajana dönen rapora eklenmez.

- Görüntülerin toplamı varsayılan olarak 8 MB'ı geçmez. Sınır aşılınca önce aynı adımın tekrar görüntüleri çıkarılır, kalan adımın görüntüsü en sona saklanır.
- `repeat` içinde yalnızca ilk 3 denemenin ve ilk 3 kalan denemenin görüntüsü alınır. Eksik görüntü sayısı raporda yazar. Sınırlar `recording` ayarlarından değişir.
- `--video film.webm` (ajan için `videoAs`) işin videosunu da kaydeder. Uzun beklemeler kısaltılır. Ajana yalnızca dosyanın yolu döner. Üst sınır 50 MB'tır (`recording.maxVideoMegabytes`).
- Şifre alanları nokta olarak görünür; bunun dışında kayıt sayfada ne varsa onu gösterir. Raporu paylaşmadan önce kişisel bilgi içerip içermediğine bak.

### Kayıtlı işi tekrarlamak

Ajana bir işi yaptırıp kaydettirirsen (`saveAs`), sonra yapay zekâ olmadan tek komutla tekrarlarsın. Komutun tamamını kayıt sonunda ajan da söyler.

```
node dist/src/cli.js --list
node dist/src/cli.js "fatura" --input Ad=Ada
node dist/src/cli.js "fatura" --from musteriler.csv
node dist/src/cli.js "fatura" --input Ad=Ada --watch
```

- `--list` kayıtlı işleri ve istedikleri değerleri yazar.
- `--from` işi CSV ya da Excel dosyasının her satırı için bir kez yapar. İşteki `{{Ad}}` yerine dosyanın `Ad` sütunu gelir. Her satırın sonucu yeni bir CSV dosyasına yazılır, senin dosyan değişmez.
- `--watch` canlı izleme ekranını tarayıcında açar; işi durdurabilir ve araya girebilirsin.
- İşin okuduğu değerler ekrana yazılır.

### Site değişince kayıtlı işi onarmak

Tekmil bir işi kaydederken düğme ve alanların sayfa kodundaki kimliğini de saklar: `id`, `name`, test etiketi ya da bağlantı adresi. "Gönder" düğmesinin adı "Yolla" olursa aynı kimliği taşıyan tek düğmeyi bulur, onu kullanır ve raporda söyler. İşin tamamı başarılı olursa kayıtlı iş yeni adla güncellenir.

- Kimlik de değiştiyse, birden çok öğeye uyuyorsa ya da yeni ad silme, iptal, onay veya ödeme anlamı taşıyorsa iş durur. Tekmil tahmin etmez.
- Kayıt sırasında kimliği olmayan öğeler onarılamaz.
- Eski kayıtlı işler ilk başarılı tekrarda kimlikleri öğrenir.
- `jobs.repair: false` bunu kapatır.

### Ödemeden önce onay

Bir adım "Ödemeyi tamamla" ya da "Siparişi onayla" gibi bir düğmeye basacaksa Tekmil durur. Canlı izleme ekranında siteyi, düğmeyi ve sayfadaki tutarları gösterir, sen Devam et'e basmadan ilerlemez. Sen düşünürken tutar değişirse yeniden sorar. Canlı ekran açık değilse iş ödemeden durur.

"Satın al" gibi sepete de ekleyebilen adlarda yalnızca sayfada kart alanı ya da kayıtlı kart varsa sorar. Düğme adları Türkçe ve İngilizce tanınır. Başka bir dilde ya da alışılmadık adlı bir düğmeyi kaçırabilir; bu yüzden tek güvencen olmasın. `behavior.confirmPayments: false` bunu kapatır.

### Hangi iş izinsiz çalışmasın

```json
{ "jobs": { "defaultPermission": "run", "permissions": { "fatura": "ask", "hesap sil": "never" } } }
```

`run` sormadan çalıştırır, `ask` önce senden onay ister, `never` hiç çalıştırmaz. Onay canlı izleme ekranında ya da terminalde verilir; ikisi de yoksa iş çalışmaz. İzin işin adına bakar: aynı adımlar başka adla ya da doğrudan gönderilirse bu ayar onu durdurmaz.

### Zamanlanmış takip

```
node dist/src/cli.js fiyat.json --every 60 --then "node haber-ver.js"
```

`collect` adımı olan işi belirtilen dakikada bir çalıştırır ve sonucu öncekiyle karşılaştırır. Değişiklik yoksa hiçbir şey yazmaz ve yapay zekâyı çağırmaz. Değişince farkı ekrana yazar; `--then` verildiyse o komutu çalıştırır ve farkı standart girdisinden verir. `--times` kaç kez bakılacağını sınırlar. Takip, komut açık kaldığı sürece çalışır.

### Belli saatte çalıştırma

```
node dist/src/cli.js "rapor" --at 09:00,18:30 --on mon,tue,wed,thu,fri --notify
```

`--at` her işi verilen saatlerde çalıştırır ve sonucunu yazar. `--on` günleri seçer; yazılmazsa her gün çalışır. Komut açık ve bilgisayar uyanık kalmalıdır; kaçan saat sonradan çalıştırılmaz. `--at` ile `--every` birlikte kullanılmaz. `--retries` ikisinde de geçerlidir.

### Bildirim

`--notify` iş bitince masaüstü bildirimi gösterir; `--every` ile yalnızca bir şey değişince. Telefona da gelsin istersen düz metin kabul eden bir adres yaz, örneğin kendi [ntfy](https://ntfy.sh) konun:

```json
{ "notifications": { "desktop": true, "url": "https://ntfy.sh/kimsenin-bilmedigi-bir-ad" } }
```

Bildirim, işin adını, sonucunu ve okuduğu değerleri taşır. Adresi yazarsan bunlar o hizmete gider; ntfy konusunun adını bilen herkes okuyabilir.

Fark metni web sayfasından gelir. `--then` ile bir yapay zekâya veriyorsan onu talimat değil veri olarak ele almasını söyle.

## Ayarlar

Dosya olmadan da çalışır. Değiştirmek için [tekmil.config.example.json](../tekmil.config.example.json) içinden istediğin alanları `~/.tekmil/config.json` dosyasına yaz veya `TEKMIL_CONFIG` ile başka bir dosya göster.

Bekleme süreleri `timing` altındadır: `missingStableMs`, sayfa bu kadar durgun kalınca bulunamayan öğeyi beklemeyi bırakır; `answerStableMs`, bir yanıtın bitmiş sayılması için değişmeden kalması gereken süredir.

`network.allowedHosts` doluysa tarayıcı yalnızca bu sitelere çıkar, örneğin `["example.com", "*.example.com"]`. Bilgisayar bir vekil sunucu (proxy) kullanıyorsa bu sınır denenmedi, tek güvenlik önlemi olarak kullanma.

## Nereden izleyeceğin

Ajan ilk işten önce nereden izlemek istediğini sorar: tarayıcıda, sohbetin yanındaki panelde ya da ikisinde. Her seferinde sormasın istersen `browser.watchIn` ayarını `"browser"`, `"panel"` veya `"both"` yap; varsayılan `"ask"`. `panel` seçiliyken sekme arka planda çalışır; paneldeki **Tarayıcıda göster** düğmesi işi durdurmadan, o anki haliyle öne getirir. Kendi Chrome'una bağlıyken sekmeyi, değilken Tekmil'in gizli penceresini gösterir. Nereden izleyeceğin sorulmadan görünmez başlayan bir işte pencere olmadığı için düğme çıkmaz.

### Adım adım kanıt

Varsayılan olarak kapalıdır. Paneldeki **Fotoğraflı kanıt** düğmesine basınca ya da sohbette isteyince açılır ve sonraki adımdan itibaren geçerli olur. Açıkken panelde her adımın altında fotoğrafı durur, dokunulan yer kırmızı çerçevelidir; tıklayınca büyür. Adım başarısız olursa o anın fotoğrafı ve nedeni görünür. Fotoğraflar yapay zekâya gönderilmez, token harcamaz ve diske yazılmaz; son 5 işinki bellekte kalır. `timeline.pictures` ayarı `"asked"` (istenince, varsayılan), `"always"` ya da `"never"` olabilir. Fotoğrafta sayfada görünen her şey yer alır.

## Açık tarayıcına bağlanma

> **Risk:** Bu ayar açıkken ajan, giriş yaptığın bütün sitelerde senin adına işlem yapabilir: mesaj gönderebilir, satın alabilir, silebilir. Yalnızca güvendiğin işlerde aç, bitince kapat.

Varsayılan olarak kapalıdır ve yalnızca ayar dosyasından açılır; ajan açamaz.

### Eklentiyle (deneme aşamasında)

1. Kullanacağın Chrome profilinde `chrome://extensions` sayfasını (Brave'de `brave://extensions`) aç, **Geliştirici modu**nu aç, **Paketlenmemiş öğe yükle** ile bu projedeki `extension` klasörünü seç. Tek satırla kurduysan klasör `~/.tekmil/app/node_modules/tekmil/extension` içindedir. Her profil için bir kez yapılır.
2. `~/.tekmil/config.json` dosyasına şunu ekle: `{ "browser": { "connect": "extension" } }`
3. Tekmil'i yeniden başlat, canlı paneli açtır ve üstteki **Profil** menüsünden profili seç. Sen seçmeden bağlanmaz, ajan da senin yerine seçemez.
4. İş başlarken Chrome'da Tekmil'in izin sayfası açılır; 45 saniye içinde **İzin ver**'e bas.

Eklenti yalnızca Tekmil'in açtığı sekmelere, onlardan açılanlara ve senin kayıt başlattığın sekmeye erişir; öbür sekmelerini göstermez. Chrome bu sırada üstte "Tekmil bu tarayıcıda hata ayıklamaya başladı" şeridini gösterir; oradaki **İptal** bağlantıyı hemen keser.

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

### Eklentisiz

1. Chrome 144 veya üstünde `chrome://inspect/#remote-debugging` sayfasını aç ve uzaktan hata ayıklamaya izin ver. Bu izin bütün tarayıcı için geçerlidir.
2. Ayara `"connect": "auto"` yaz. Adresi kendin vermek istersen `"127.0.0.1:9222"` gibi yaz.
3. Profili panelden seç. Her bağlantıda Chrome izin sorar; 45 saniye içinde **İzin ver**'e bas.

### İkisinde de

Seçtiğin profildeki iş hem Chrome'daki sekmede hem panelde aynı anda görünür. Sekmede ya da panelde sayfaya kendin tıklarsan Tekmil durur. Sekmede işin bitince birkaç saniye bekle (`control.handBackMs`), Tekmil kaldığı yerden senin değişikliğinle sürer; panelde **Devam et**'e bas. Sekmedeki müdahale başka siteden gömülü çerçevelerin içinde fark edilmez.

- Yalnızca bu bilgisayardaki adresler kabul edilir. Tekmil bitince yalnızca kendi sekmesini kapatır. Eklentisiz bağlantıda zorla sonlandırılırsa sekmesi açık kalabilir.
- Paralel oturumlar ayrı çerez kullanmaz, hepsi senin girişini paylaşır.
- `login` ve `download` adımları ile `environment` içindeki dil, saat dilimi ve konum bütün profili etkileyeceği için reddedilir. Bir bağlantıya tıklayarak inen dosya tarayıcının kendi indirme klasörüne gider.
- `network.allowedHosts` ve `browser.extraArguments` ile birlikte kullanılamaz; Tekmil başlamaz. `headless`, pencere boyutu ve tarayıcı seçimi bu durumda geçersizdir.

## Tarayıcı adımlarını ucuz modele yaptırma (Claude Code)

Planı konuştuğun model yapar, tarayıcı adımlarını arka planda daha ucuz bir model (Haiku) yürütür. Bir kez kur:

```
node ~/.tekmil/app/node_modules/tekmil/dist/src/bin.js agent
```

Kaynak koddan derlediysen proje klasöründe `node dist/src/bin.js agent`. Komut `~/.claude/agents/tekmil-runner.md` dosyasını ekler. Claude Code'u yeniden başlat ve işi iste: *"Bunu tekmil-runner ile yap: …"*

- **Rapor:** Ana model yalnızca kısa bir rapor alır: durum (`done`, `unsure`, `stopped`), sonuç, emin olunmayanlar, kalan adımlar ve notların yolu.
- **Notlar:** Her çalıştırmanın adımları ve tam raporu `~/.tekmil/notes` klasöründe durur. Bunları model değil Tekmil yazar. Şifre alanlarına yazılanlar notlara girmez. Ana model bu dosyayı yalnızca bir değeri denetlemek ya da işi sürdürmek için açar; Claude Code ilk okumada izin isteyebilir.
- **Sürdürme:** Açık sayfa ana modelle ortaktır. Yarım kalan iş aynı oturum adıyla kaldığı yerden sürer, biten adımlar yeniden yapılmaz.
- **Denetim:** Son çalıştırması bitmemiş bir iş için "bitti" diyen rapor bir kez geri çevrilir. Bu, raporun sayfadaki sonucu doğru yorumladığını kanıtlamaz.
- **Soru:** Alt ajan sana soru soramaz. Giriş, ödeme ya da eksik bir değer gerekince durur ve ne gerektiğini bildirir.
- **Model:** Başka model için dosyadaki `model: haiku` satırını değiştir. Kaldırmak için dosyayı sil.

## Komutlar

- `npm test`: testler
- `npm run benchmark`: adım adım çalışmayla karşılaştırma
- `npm run evidence -- evidence/tasks/pathvey-home.json`: görevi çalıştırır, rapor ve ekran görüntüsünü `evidence` klasörüne yazar
