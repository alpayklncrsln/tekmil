[English](README.md) | **Türkçe** | [Wiki](https://github.com/alpayklncrsln/tekmil/wiki/Home#türkçe)

# Tekmil

**Yapay zekâ ajanlarına web işlerini gerçek bir tarayıcıda, tek seferde yaptıran MCP sunucusu.**

> **Tekmil:** işin bittiğini bildiren kısa rapor. Ajan işi verir, tarayıcı yapar ve tekmil verir.

Yapay zekâ ajanları genelde tarayıcıyı adım adım kullanır: sayfayı okur, bir düğmeye basar, sayfayı yeniden okur. Tekmil'de ajan tanımadığı sayfaya bir kez bakar, sonra bütün adımları tek listeyle gönderir. Tarayıcı işi kendi yürütür ve tek bir kısa rapor döner.

```json
[
  { "goto": "https://ornek.com/iletisim" },
  { "fill": { "Ad": "Ada", "Konu": "Destek", "Onaylıyorum": true } },
  { "submit": { "on": { "button": "Gönder" }, "result": "yanit" } }
]
```

MCP destekleyen yapay zekâ araçlarıyla, kendi bilgisayarında, Chrome, Edge, Brave ya da Firefox'ta çalışır. Playwright kullanmaz, tarayıcıyla doğrudan konuşur. Proje hâlâ geliştiriliyor ve ölçümler yalnızca Windows 11'de yapıldı.

![Canlı görünüm: solda sayfa, sağda adımlar ve süreleri](docs/images/live-view.tr.png)

*Bir iş sırasında canlı görünüm. Paneldeki token sayısı yalnızca tahmindir; son yarışta Playwright MCP'ye göre ölçülen fark yüzde 6'ydı.*

## Playwright MCP'den farkı ne?

- **Tek tek adım yerine tek liste.** Ajanın her tıklamadan sonra geri dönmesi gerekmez. Uymayan bir şey olursa Tekmil durur, nedenini söyler ve sayfayı gösterir. Ajan yalnızca kalan adımları gönderir.
- **Araya girebilirsin.** İşi canlı izler, durdurur, bir adımı engeller ya da sayfaya kendin tıklarsın.
- **Ölçülen kazanç küçük.** Claude Sonnet ile 12 işi üçer kez yaptırdığım son yarışta ikisi de bütün işleri doğru yaptı. Tekmil yüzde 25 az metin ve yüzde 6 az token harcadı. Tekmil'in yavaş kaldığı yerler dahil [bütün sonuçlar](#test-sonuçları) aşağıda.

## Neler yapabilir?

**Web işleri**
- Form doldurur, giriş yapar, dosya yükler ve indirir, sürükleyip bırakır.
- Listeleri ve tabloları sayfa sayfa toplayıp CSV ve JSON olarak kaydeder.
- Bir CSV veya Excel dosyasının her satırı için aynı işi tekrarlar.
- PDF'lerde arama yapar, kaynakça bilgisini Crossref'ten doğrular.

**Canlı izleme**
- Tarayıcıyı yan panelde canlı gösterir.
- İşi durdurabilir, bir adımı engelleyebilir veya sayfaya kendin tıklayabilirsin.
- Bilmediği bir değer gerekince uydurmaz, durup sorar.
- Ödeme düğmesine basmadan önce tutarı gösterir ve onayını bekler.

**Test**
- Telefon ve tablet ekranı, yavaş ağ, çevrimdışı durum ve sahte sunucu yanıtı dener.
- Erişilebilirliği, açılış hızını, görünüm değişikliklerini ve kırık bağlantıları denetler.
- Sayfadaki hataları, ortaya çıktıkları adımla ve kaynak satırıyla bildirir.
- Kaydedilen işi yapay zekâ olmadan tek komutla tekrarlar; bir kez ya da bir dosyanın her satırı için. Hangi kayıtlı işin çalışacağını, hangisinin önce soracağını, hangisinin hiç çalışmayacağını sen seçersin.
- Kayıtlı işi belli saatlerde çalıştırır, sonucu bildirir, istersen videosunu kaydeder.
- Yalnızca adı değişen düğme ya da alan yüzünden bozulan kayıtlı işi kendisi onarır.
- Komut satırından HTML ve JUnit raporu yazar.

**Sınırları**
- Bot korumalarını ve CAPTCHA'ları aşmaya çalışmaz. Böyle bir sayfada durur ve nedenini söyler.
- Firefox desteği yeni ve eksikleri var; örneğin `script` adımı, dokunma hareketleri ve yavaş ağ yok. Kendi Firefox profilin için olan eklenti deneme aşamasında ve Firefox her açıldığında yeniden yüklenmeli. Safari desteklenmez. [Tam liste](https://github.com/alpayklncrsln/tekmil/wiki/Limits) wiki'de.
- Yarış ve kararlılık sonuçları yalnızca Windows 11'de ölçüldü. macOS ve Linux'ta pürüz çıkabilir.
- Sayarak artan rakamlarda sayının ara halini okuyabilir. Önemli sayılarda okumadan önce `wait` ile sonucu bekle.
- Kendi Chrome ya da Brave profiline eklentiyle bağlanma özelliği henüz deneme aşamasında. Eklentinin düğmesinden [iş kaydedip kayıtlı işleri çalıştırabilirsin](https://github.com/alpayklncrsln/tekmil/wiki/Installation#türkçe); Firefox eklentisinde bu henüz yok.

Kurulum, ayarlar, örnekler ve sık sorunlar [wiki'de](https://github.com/alpayklncrsln/tekmil/wiki/Home#türkçe) anlatılıyor. Bütün adımlar [kılavuzda](docs/KILAVUZ.md), özelliklerin testleri [yol haritasında](ROADMAP.md).

## Kurulum

Node.js 22 veya üstü ile Chrome, Edge, Brave ya da Firefox gerekir. Başka birini seçmezsen Tekmil varsayılan tarayıcını kullanır.

```
npx -y https://github.com/alpayklncrsln/tekmil/releases/latest/download/tekmil.tgz setup
```

Bu komut Tekmil'i `~/.tekmil/app` klasörüne kurar, tarayıcılarına tanıtır, kullanıyorsan Claude Code'a da ekler. Başka bir yapay zekâ aracı için yapıştıracağın ayarı ekrana yazar. Güncellemek için aynı komutu yeniden çalıştır.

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

Kendin derlediysen yapay zekâ aracının MCP ayarına ekle:

```json
{
  "mcpServers": {
    "tekmil": { "command": "node", "args": ["<klasör>/dist/src/main.js"] }
  }
}
```

Klasörü Windows'ta da düz eğik çizgiyle yaz, örneğin `C:/Users/ada/tekmil/dist/src/main.js`.

Artık ajandan normal cümlelerle iş isteyebilirsin: *"Şu sitedeki ürünleri fiyatlarıyla birlikte bir tabloya topla."*

## Test sonuçları

> **Bu sonuçlar benim kendi testlerimden.** Tekmil'i geliştiren kişi olarak testleri de ben yaptırdım; bağımsız bir kuruluş doğrulamadı. Sende sonuç farklı çıkabilir. Bu yüzden [kendi sonucunu paylaşman](#sen-de-dene-sonucunu-paylaş) benim için çok değerli.

Tekmil'i Playwright MCP (0.0.88) ve agent-browser (0.45.1) ile karşılaştırdım.

### Son yarış: görülmemiş 12 iş, üçer deneme

Siteyi ve cevap anahtarını, hangi araçların yarışacağını bilmeyen ayrı bir ajan hazırladı. İşlerin beşi arama ve hesaplama, yedisi form doldurma ve kaydetme işiydi. Üç aracı da Claude Sonnet kullandı.

| Ortanca (en düşük – en yüksek) | Tekmil | Playwright MCP | agent-browser |
| --- | --- | --- | --- |
| Doğru iş | 36/36 | 36/36 | 36/36 |
| Metin, araç belgesiyle (karakter) | **97.128** (96.419 – 99.121) | 129.407 (121.434 – 130.108) | 213.633 (203.716 – 225.869) |
| Ajanın toplam tokenı | **140.657** (136.623 – 141.903) | 149.556 (144.667 – 154.062) | 150.838 (149.844 – 159.731) |
| Aracın çalışma süresi | 157 sn (142 – 161) | 176 sn (164 – 191) | **137 sn** (119 – 206) |
| İşin toplam süresi, ajanla birlikte | **439 sn** (402 – 467) | 468 sn (411 – 473) | 553 sn (500 – 681) |

- Doğrulukta üç araç eşit. Hiçbiri fazladan form göndermedi.
- Tekmil, Playwright'tan yüzde 25 az metin ve yüzde 6 az token harcadı, araç süresi yüzde 11 kısaydı.
- **agent-browser'ın araç süresi Tekmil'den kısaydı.** Ajan ona yaklaşık on kat fazla komut gönderdi ve işin tamamı daha uzun sürdü.
- Üç deneme küçük bir sayı ve tek model denendi. Farklar "kat kat" değil.
- Yarış Tekmil'de altı zayıflık gösterdi; hepsi yarıştan sonra düzeltildi. Tablo düzeltmelerden önceki sürümündür.

### Önceki yarış: 30 iş, üç model

Üç araç da aynı 30 işi aynı yönergeyle yaptı: Claude Sonnet ile üçer kez, Claude Haiku ve Claude Opus ile birer kez.

**Kısa sonuç:** Bu yarışta Tekmil üç modelde de ajana en az metni okuttu. En hızlı araç hiçbirinde olmadı. En büyük kazanç küçük modelde (Haiku), en büyük modelde (Opus) ise Playwright daha iyiydi.

#### Claude Sonnet, üç deneme

| | Tekmil | Playwright MCP | agent-browser |
| --- | --- | --- | --- |
| Doğru sonuç | 90/90 | 90/90 | 90/90 |
| Ajanın okuyup yazdığı metin (karakter) | **230.643** | 263.729 | 270.142 |
| Ajanın toplam tokenı | **367.979** | 376.778 | 372.465 |
| Ajanın attığı adım | **78** | 109 | 125 |
| Aracın çalışma süresi | 224 sn | 198 sn | **163 sn** |

*İşler onarlı üç gruptu. Doğru sonuç dışındaki satırlar, her grubun üç denemesinin ortancalarının toplamıdır. Küçük değer daha iyidir.*

**Ne anlama geliyor?**
- Doğrulukta üç araç eşit.
- Tekmil işi en az adımla bitirdi ve ajana en az metni okuttu.
- Token farkı yalnızca yüzde 1–2. Buna üstünlük demiyorum.
- **Tekmil en yavaş araçtı.** agent-browser'dan yüzde 37, Playwright'tan yüzde 13 uzun sürdü.

#### Claude Haiku ve Claude Opus, tek deneme

Tek deneme olduğu için bu iki tablo Sonnet tablosu kadar güvenilir değil.

| Haiku | Tekmil | Playwright MCP | agent-browser |
| --- | --- | --- | --- |
| Doğru sonuç | **30/30** | **30/30** | 28/30 |
| Metin (karakter) | **292.045** | 545.414 | 444.890 |
| Toplam token | **447.113** | 551.742 | 450.251 |
| Aracın çalışma süresi | 324 sn | 606 sn | **219 sn** |

| Opus | Tekmil | Playwright MCP | agent-browser |
| --- | --- | --- | --- |
| Doğru sonuç | 29/30 | **30/30** | 29/30 |
| Metin (karakter) | **241.131** | 247.500 | 366.583 |
| Toplam token | 367.420 | **357.786** | 375.007 |
| Aracın çalışma süresi | 286 sn | **245 sn** | 418 sn |

- Yanlış sayılan işlerin hepsi sürükleme işiydi. Ajan önce yanlış kartı ya da kişiyi taşıdı, sonra geri aldı. Son durum doğruydu ama cevap anahtarı başka bir şeyin taşınmamasını şart koşuyordu.
- Opus, Playwright'ta uzun kod parçaları yazarak çok az çağrıyla bitirdi. Bu modelde Playwright doğrulukta, token'da ve sürede Tekmil'den iyiydi.
- Haiku'da Playwright'ın süresinin çoğu, onay penceresinde takılan tek denemeden geldi.

### Açık deneme siteleri: Tekmil'li ve Tekmil'siz

Aynı model (Sonnet), daha önce görülmemiş 10 iş, araç başına üç bağımsız deneme. Cevaplar yarıştan önce ayrı bir programla hesaplandı.

| Ortanca (en düşük – en yüksek) | Tekmil | Playwright MCP |
| --- | --- | --- |
| Doğru cevap | 30/30 | 30/30 |
| İş metni (karakter) | **16.022** (14.965 – 16.195) | 23.480 (19.822 – 44.908) |
| Toplam metin, araç belgesiyle | **33.005** (31.948 – 33.178) | 42.642 (38.984 – 64.070) |
| Araç çağrısı | **5** (5 – 5) | 12 (11 – 40) |
| Aracın çalışma süresi | **127 sn** (111 – 145) | 147 sn (142 – 157) |
| Ajanın toplam tokenı | **93.599** (93.260 – 93.793) | 96.040 (92.150 – 97.220) |

- Doğrulukta eşitler. Tekmil'in üç denemesi birbirine çok yakın, Playwright'ınkiler daha dağınık.
- Token farkı küçük (yaklaşık yüzde 2–3); Playwright'ın en iyi denemesi Tekmil'inkilerden az token harcadı.
- İşlerin hepsi okuma ve arama işiydi, bağlantı ara ara kesiliyordu ve tek model denendi. Başka işlere genellenemez.
- Yarış Tekmil'de üç zayıflık gösterdi: işaretle yazılmış "sonraki" düğmesini bulamıyordu, kısa bir kesintide duruyordu, yarım yüklenmiş sayfayı okuyabiliyordu. Üçü de yarıştan sonra düzeltildi; tablo düzeltmeden önceki sürümündür.

### Gerçek siteler: döner fiyatı araştırması

Aynı model, aynı iş, araç başına iki deneme. 7 zincirin sayfası ve 4 menü okundu.

| | Tekmil | Playwright MCP |
| --- | --- | --- |
| Cevaplar | aynı | aynı |
| Toplam token (ortalama) | 98.634 | **96.243** |
| Süre (ortalama) | **79 sn** | 90 sn |

Token'da berabere. Paneldeki "Tekmil'siz" sayısı bu işte yaklaşık yüzde 41 tasarruf tahmin etmişti; ölçüm bunu doğrulamadı. Bu yüzden panelde tahmin olduğu yazar.

### Nasıl ölçüldü?

- 27 Aralık 2026, Windows 11, tek bilgisayar. Aynı anda en az dokuz ajan çalıştığı için süreler tek başına çalışmaya göre uzun olabilir.
- İşler bu ölçüm için hazırlanmış iki yerel deneme sitesinde yapıldı: arama, form, takvim, tablo düzenleme, sürükleme, açılır pencere. Gerçek sitelerde sonuç değişebilir.
- Yanıtlar önceden yazılmış cevap anahtarıyla, gönderilen formlar da sitenin kayıtlarıyla karşılaştırıldı.
- Metin satırına araçların kullanım belgesi de dahil. Token satırında ajanların ortak başlangıç yükü de var.
- Sonnet'te bir Playwright denemesi onay penceresinde takılıp yaklaşık 20 dakika sürdü. Bir Tekmil denemesi aynı rezervasyonu, bir agent-browser denemesi de aynı ayar formunu iki kez gönderdi. Opus'ta Tekmil bir teslim formunu ve bir kart taşımayı yineledi. Bilgiler doğru olduğu için bunlar doğru sayıldı.
- Yalnızca Claude modelleri denendi. Başka modeller için bir şey söyleyemem.
- Deneme siteleri henüz bu depoda değil. Aynı ölçümü birebir tekrarlamak şimdilik mümkün değil.

Tekmil'in kendi kodunu denetleyen 394 otomatik test var. `npm test` ile çalıştırabilirsin.

### Kararlılık ölçümü

`npm run stability` 12 zor sayfa kalıbını altı koşulda onar kez dener. Kalıplar arasında sonsuz kaydırma, geç gelen çerez bildirimi, onay pencereleri, adsız düğmeler ve sürekli yenilenen satırlar var. Koşul başına 120 deneme:

| Koşul | Doğru | Yapamadığını söyledi | Yanlış |
| --- | --- | --- | --- |
| Normal | 120 | 0 | 0 |
| Yavaş yanıt | 120 | 0 | 0 |
| Kopan bağlantı | 118 | 2 | 0 |
| Boş yanıt | 92 | 28 | 0 |
| "Çok sık istek" hatası | 91 | 29 | 0 |
| Yarıda kesilen yanıt | 82 | 38 | 0 |

- "Yapamadığını söyledi": iş durdu ya da rapor eksik kaldığını yazdı. Bu koşullarda site isteğe bilerek yanıt vermiyor.
- Ölçüm yerel bir deneme sitesinde, yapay zekâ olmadan yapılır. Gerçek sitelerde sıfır hata anlamına gelmez.

## Sen de dene, sonucunu paylaş

Tek kişinin testi yetmez. Tekmil'i kendi işinde dene ve ne çıktığını yaz. **Başarısız sonuçlar da en az başarılılar kadar işime yarıyor**, çünkü neyi düzelteceğimi onlar gösteriyor.

Sonuçlarını, hataları, soruları ve önerileri [Issues](https://github.com/alpayklncrsln/tekmil/issues/new/choose) bölümüne yazabilirsin. Test sonucu için aşağıdaki şablonu doldur.

```markdown
## <Ne denedin?>
- Yapılan iş:
- Yapay zekâ modeli:
- İşletim sistemi ve tarayıcı:
- Sonuç: doğru / eksik / yanlış / yapamadı
- Süre ve token (biliyorsan):
- Karşılaştırdığın başka araç ve onun sonucu:
- Nerede takıldı?
```

Paylaşmadan önce şifreleri, kişisel bilgileri ve özel adresleri sil. Ekran görüntülerine de bak.

Denemek için fikir: her gün elle yaptığın bir form, bir fiyat listesi, kendi sitenin telefondaki görünümü.

## Daha fazlası

- [Kılavuz](docs/KILAVUZ.md): bütün adımlar, ayarlar ve komut satırı
- [Yol haritası](ROADMAP.md): eklenen ve sıradaki özellikler
- [Kapsam ve mimari](SCOPE.md)

Güvenlik açığı bildirmek için: [SECURITY.md](SECURITY.md)

## Lisans

[MIT](LICENSE). Kullanabilir, değiştirebilir ve dağıtabilirsin; lisans metnini ve telif satırını koruman yeterli.
