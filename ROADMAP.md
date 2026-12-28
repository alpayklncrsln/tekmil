# Tekmil yol haritası

Bir özellik ancak kendi testi geçince "Eklendi" olur.

## Eklendi

| Özellik | Ne sağlar | Kanıt |
| --- | --- | --- |
| Tek listeyle iş | Çok adımlı web işi tek çağrıda | `test/task-runner.test.ts` |
| Canlı izleme | Durdur, devam et, engelle, hız, araya girme | `test/run-control.test.ts`, `test/watch.test.ts` |
| Yapay zekâya devretme | Kullanıcı sayfayı değiştirince kalan iş yeniden planlanır | `test/run-control.test.ts` |
| Token farkı | Adım adım çalışmaya göre tahmini kazanç | `test/token-usage.test.ts` |
| Hata bulma | Konsol, kod ve istek hatalarını adıma ve dosya satırına bağlar | `test/diagnostics.test.ts` (11 bozuk sayfa) |
| Hata ayrıntısı | Yığın izini ve sunucu yanıtını yalnızca istenince verir | `test/diagnostics.test.ts`, `test/watch.test.ts` |
| Tekrar çalıştırma | Panelden aynı işi yineler, düzelen ve yeni çıkan hataları sayar | `test/watch.test.ts` |
| Tekrarlama | Adımları aralarda bekleyerek N kez yapar | `test/repeat.test.ts` |
| Değer deneme | Bir alana değerleri sırayla dener, geçen ve kalanı ayırır | `test/repeat.test.ts`, `test/watch.test.ts` |
| Ekran boyutu | Aynı işi telefon ve tablet boyutunda dener, taşan içeriği bildirir | `test/actions.test.ts` |
| Kayıtlı işler | Çalışan bir işi adıyla saklar ve tekrar oynatır | `test/actions.test.ts` |
| Ek hareketler | Tuşa basma, üzerine gelme, kaydırma | `test/actions.test.ts` |
| iframe içeriği | Aynı siteden veya başka siteden gömülü kutularda çalışır | `test/actions.test.ts` |
| Birden çok tarayıcı | Aynı işi seçilen tarayıcılarda dener | `test/actions.test.ts` |
| Görsel karşılaştırma | Sayfanın önceki haline göre değişen yeri bulur | `test/conditions.test.ts` |
| Dosya yükleme ve indirme | Formlara dosya ekler, inen dosyayı saklar | `test/conditions.test.ts` |
| Hız ölçümü | Açılış süresini ve yavaş istekleri gösterir | `test/conditions.test.ts` |
| Erişilebilirlik kontrolü | Adsız düğme ve alanları, eksik başlıkları bulur | `test/conditions.test.ts` |
| Zor koşullar | Yavaş ağ, çevrimdışı ve sahte sunucu yanıtı dener | `test/conditions.test.ts` |
| Paralel oturumlar | Birbirinden bağımsız işleri ayrı çerezlerle aynı anda yürütür | `test/parallel.test.ts` |
| Eksik bilgide sorma | Metni verilmeyen veya boş kalan zorunlu alanda durup yapay zekâya sorar | `test/missing-input.test.ts` |
| Yeni sekme takibi | Yeni sekmede açılan sayfada işe devam eder | `test/task-runner.test.ts` |
| İsteğe bağlı adımlar | Çerez penceresi gibi bazen çıkan ekranları geçer | `test/checks.test.ts` |
| Sonuç kontrolleri | Yazının olmadığını, alan değerini ve öğe sayısını doğrular | `test/checks.test.ts` |
| API testi | İsteği tarayıcının oturumuyla gönderir; durum, içerik ve süreyi doğrular | `test/test-types.test.ts` |
| Oturum saklama | Girişi saklar ve sonraki testlerde kullanır | `test/test-types.test.ts` |
| Sürükle-bırak | İki sürükleme türünü de yapar | `test/test-types.test.ts` |
| Ortam denemeleri | Dil, saat dilimi, konum, tema ve tarih | `test/test-types.test.ts` |
| Test raporu | Paylaşılabilir HTML ve CI için JUnit | `test/cli.test.ts` |
| Komut satırı | İşleri yapay zekâ olmadan çalıştırır, kararsız testi işaretler | `test/cli.test.ts` |
| Veri toplama | Tablo ve listeleri sayfa sayfa CSV/JSON'a yazar, kaynağı ve zamanı saklar | `test/collect.test.ts` |
| Veri kontrolleri | Az satırı, boş sütunu ve tekrar eden kaydı hata sayar | `test/collect.test.ts` |
| Son çalışmaya göre fark | Eklenen, silinen ve değişen satırları bildirir | `test/collect.test.ts` |
| Kaynak kopyası | Sayfayı adresi, zamanı ve özetiyle saklar | `test/collect.test.ts` |
| Yoğun sunucuya saygı | API 429 dönerse istenen süre kadar bekleyip yeniden dener | `test/test-types.test.ts` |
| Tam oturum saklama | Çerezin yanında IndexedDB ve sekme deposunu da saklar | `test/hardening.test.ts` |
| Çökme bildirimi | Çöken sayfayı hemen bildirir, sonraki `goto` ile toparlanır | `test/hardening.test.ts` |
| Sağlam görsel karşılaştırma | Sayfanın durulmasını bekler, seçilen parçaları saymaz | `test/hardening.test.ts` |
| Tuş birleşimleri | Kısayolları dener | `test/hardening.test.ts` |
| Geçiş anahtarı | Passkey girişini sanal anahtarla dener | `test/hardening.test.ts` |
| Canlı iletiler | WebSocket ve olay akışını bekler | `test/hardening.test.ts` |
| Ayrıntılı taklit | Tek GraphQL isteğini veya yanıtın bir kısmını değiştirir | `test/hardening.test.ts` |
| İzinli siteler | `network.allowedHosts` dışındaki adreslere çıkışı kapatır | `test/hardening.test.ts` |
| Pano kontrolü | "Kopyala" ve "Yapıştır" düğmelerini kullanıcının panosuna dokunmadan dener | `test/interactions.test.ts` |
| Sahte WebSocket | Canlı bağlantının sunucusunu taklit eder | `test/interactions.test.ts` |
| Dokunma hareketleri | Parmakla kaydırma ve iki parmakla yakınlaştırma | `test/interactions.test.ts` |
| Kaynakça kontrolü | DOI'yi, başlığı ve geri çekilmiş makaleyi Crossref'ten doğrular | `test/interactions.test.ts` |
| Örnekten liste toplama | Seçici yazmadan, tek ürün adıyla bütün liste | `test/collect.test.ts` |
| Basılı tutma ve ekran resmi | Oyun ve grafik sayfaları oynanır ve görülür | `test/interactions.test.ts`, `test/mcp-server.test.ts` |
| Oturum kapatma | Sınır dolunca işi biten oturum `endSession` ile kapanır | `test/parallel.test.ts` |
| Kendini tanıtma | Yapay zekâ yetenekleri kısa özetten, tarifleri `guide` aracından öğrenir | `test/guide.test.ts`, `test/mcp-server.test.ts` |
| Adım adım kayıt | HTML raporda her adımın resmini oynatır | `test/recording.test.ts` |
| Dosyadan toplu iş | CSV'nin her satırı için aynı adımlar; dosya yapay zekâya okutulmaz | `test/bulk.test.ts` |
| Bilgi alan kayıtlı iş | Kayıtlı iş `inputs` ile her seferinde başka değerle çalışır | `test/bulk.test.ts` |
| Kutu işaretleme | Kutuyu tersine çevirmek yerine istenen duruma getirir | `test/interactions.test.ts` |
| Göstererek öğretme | Kullanıcı işi bir kez yapar, Tekmil kayıtlı işe çevirir; şifre saklanmaz | `test/capture.test.ts` |
| Profil seçimi | Kullanıcının Chrome profillerinden birini panelde seçmesi gerekir; deneme profilleriyle denendi | `test/user-profiles.test.ts` |
| Yanıtı bekleyen tıklama | `submit` sayfanın yanıtını bekler, yalnızca yeni satırları verir | `test/efficiency.test.ts` |
| Chrome eklentisi | Seçilen profile uzaktan hata ayıklama izni olmadan bağlanır, yalnızca kendi sekmelerine erişir | `test/extension.test.ts` |
| Düz yazıyı hedef alma | Menü, hücre ve kartlar görünen yazılarıyla bulunur; önce gerçek denetimler aranır | `test/plain-items.test.ts` |
| Açık pencere bildirimi | Sayfa içinde yanıt bekleyen pencere ve reddedilen onay sorusu raporda yazar | `test/plain-items.test.ts` |
| İzleme yeri | Ajan baştan sorar: tarayıcı, panel ya da ikisi; panelden tek düğmeyle öne gelir | `test/watch-place.test.ts` |
| Kesilen bağlantı | Açılmayan sayfayı bir kez daha dener, yarım yüklenen sayfayı bekler ve adını söyler | `test/shaky-network.test.ts` |
| Sayfaları birlikte okuma | Art arda yalnızca okunan sayfaları aynı girişle aynı anda açar; siteye bir şey yapıldıysa tek sekmede kalır; `repeat` içinde `lookupOnly` ile tıklamalı aramalar da aynı anda yürür | `test/read-together.test.ts` |
| Açık yanıtlar | Geç gelen yanıtı ekler, boş kalan sütunu, eksik kalan tablo sayfalarını, seçili düğmeyi ve kesilen metni söyler | `test/clear-answers.test.ts` |
| İş sekmeleri | Panel bir kez açılır, her iş kendi sekmesinde durur; eski işe dönülebilir, sohbetteki kart küçülür | `test/tabs.test.ts` |
| Sekmeden müdahale | Kullanıcı Chrome sekmesinde tıklayınca durur, bırakınca kalan işi ajana devreder | `test/watch-place.test.ts` |
| Adım kanıtı | Yalnızca istenince: her adımın kırmızı işaretli fotoğrafı, token harcamadan | `test/evidence.test.ts` |
| Açık Chrome'a bağlanma | Ayar dosyasından açılır; yalnızca kendi sekmesinde çalışır. Chrome'un gerçek izin penceresiyle denenmedi | `test/connect.test.ts` |
| PDF okuma | Yalnızca aranan paragrafı sayfa numarasıyla döndürür; yeni paket gerektirmez | `test/documents.test.ts` |
| Excel dosyası | `.xlsx` satırları toplu işte doğrudan kullanılır | `test/documents.test.ts` |
| Kırık bağlantı taraması | Bütün siteyi çerezsiz dolaşır | `test/documents.test.ts` |
| Zamanlanmış takip | Değişiklik yoksa hiç token harcanmaz | `test/cli.test.ts` |
| Zor senaryolar | Sürekli çizilen sayfa, 40 aynı düğme, silinen satırlar, banka penceresi, iç içe çerçeve, 18.000 öğe, düşen oturum | `test/scenarios.test.ts` |
| Kaçırılan tıklama | Yer değiştiren düğmede yanlış öğeye basmaz, yeniden dener | `test/scenarios.test.ts` |
| Bot engelinde durma | Engel sayfasını başarı saymaz, denemeyi sürdürüp token harcamaz | `test/scenarios.test.ts` |
| Yalnızca cevabı döndürme | Listeyi süzer, sıralar, toplar; satırların tamamını rapora yazmaz | `test/efficiency.test.ts` |
| Adsız öğeler | Etiketsiz alanı, resmi ve düğmeyi sayfayı değiştirmeden hedefler | `test/efficiency.test.ts` |
| Tek adımda form | `fill` ile metin, liste ve kutular birlikte doldurulur | `test/details.test.ts` |
| Fare ve klavye ayrıntıları | Çift, sağ ve tuşlu tıklama, harf harf yazma, çoklu seçim, geri gitme | `test/details.test.ts` |
| Dosya bırakma | Dosyayı sürükleyip bırakılan alana ekler | `test/details.test.ts` |
| İstek ve konsol dökümü | Yalnızca hataları değil, bütün istekleri ve iletileri gösterir | `test/details.test.ts` |
| Resim kaydetme | Ekran, bütün sayfa veya tek parça | `test/details.test.ts` |
| Sayfayı değiştirmeme | `script` yalnızca okur; sayfayı değiştirebilecek kodu tarayıcı reddeder | `test/efficiency.test.ts` |
| Kaybolan tıklama | Sayfaya ulaşmayan tıklamayı yapılmış saymaz, yeniden dener | `test/details.test.ts` |
| Ödeme onayı özeti | Ödeme düğmesinden önce durur, siteyi ve tutarı gösterir, onay bekler | `test/payment.test.ts` |
| Kendini onaran kayıtlı iş | Adı değişen düğme ve alanı kimliğinden bulur, tahmin etmez | `test/repair.test.ts` |
| Belli saatte çalıştırma ve bildirim | Kayıtlı işi saatinde yapar, sonucunu bildirir | `test/unattended.test.ts` |
| Video | İstenince işin videosunu kaydeder | `test/unattended.test.ts` |

## Rakiplerle ölçüm

27 Aralık 2026. Playwright MCP 0.0.88 ve agent-browser 0.45.1 ile her takımda 10 iş yapıldı. Her aracı ayrı bir yapay zekâ ajanı, işleri birer kez yaparak kullandı. "Metin", ajanın yazdığı ve okuduğu karakterlerdir; araç belgesi dahildir. Süre, araçların çalışma süresidir.

| İş takımı | Playwright MCP | agent-browser | Tekmil |
| --- | --- | --- | --- |
| 1. Yerel zor site | 10/10, 47.210 karakter, 51 sn | 10/10, 51.513 karakter, 126 sn | 9/10, 56.914 karakter, 117 sn |
| 1. takımın tekrarı, düzeltmelerden sonra | yinelenmedi | yinelenmedi | 10/10, 29.874 karakter, 66 sn |
| 2. Açık deneme siteleri | 10/10, 32.689 karakter, 67 sn | 10/10, 26.354 karakter, 26 sn | 10/10, 38.421 karakter, 111 sn |
| 3. Yeni açık siteler | 10/10, 28.208 karakter, 18 sn | 10/10, 37.154 karakter, 22 sn | 10/10, 26.918 karakter, 35 sn |

- Tekmil her takımdan sonra düzeltildi. 1. takımın tekrarı bu yüzden eşit bir yarış değildir; yalnızca düzeltmelerin işe yaradığını gösterir.
- 3. takımda Tekmil iki işte (7 ve 8) sayfanın kodunu değiştirdi. Bu artık yasak: tarayıcı böyle bir kodu reddeder. İki iş bu yüzden geçerli sayılmaz ve yeniden ölçülmelidir.
- Tek deneme yapıldığı için küçük farklar şans olabilir. 3. takımda Playwright'la fark %5'tir.
- Tekmil 2. ve 3. takımda en yavaş araçtır.

## Sırada

| Sıra | Özellik | Ne sağlar |
| --- | --- | --- |
| 1 | Kalıcı iş geçmişi | Tekmil kapanıp açılınca eski işlerin sekmeleri geri gelir; şifreler kaydedilmez |
| 2 | Hız | Rakiplere göre en geride kalınan yer |
| 3 | Firefox'un eksikleri ve Safari | Firefox çalışıyor; `script`, dokunma ve yavaş ağ yok; kendi profil eklentisi deneme aşamasında ve imzasız. Safari ayrı bir bağlantı katmanı ister |

## Neden bunlar

Seçimler 27 Aralık 2026'da yapılan araştırmaya dayanır. Tepki sayıları yıllar içinde birikir, bu yüzden eski istekleri öne çıkarır.

| İhtiyaç | Kaynak |
| --- | --- |
| IndexedDB'li oturum | https://github.com/microsoft/playwright/issues/11164 (125 tepki) |
| Geçiş anahtarı | https://github.com/microsoft/playwright/issues/7276 (90 tepki) |
| Canlı bağlantılar | https://github.com/cypress-io/cypress/issues/2492 (144 tepki, açık) |
| Yanıtın bir kısmını değiştirme | https://github.com/puppeteer/puppeteer/issues/1191 (161 tepki, açık) |
| İzinli siteler | https://github.com/ChromeDevTools/chrome-devtools-mcp/issues/239 (23 tepki) |
| Kaynak kopyası | https://blogs.lse.ac.uk/impactofsocialsciences/2015/02/05/reference-rot-in-web-based-scholarly-communication/ |
| Eksik değeri açıkça gösterme | https://rpc.cfainstitute.org/blogs/enterprising-investor/2026/what-broke-when-put-ai-in-research-process |

Veri kontrolleri ve son çalışmaya göre fark için kanıt zayıftı; veri toplamayı güvenilir kıldıkları için eklendiler.

Elenenler: CAPTCHA ve bot koruması aşma, ödeme duvarı aşma, alım satım emri verme, gerçek telefonlar, BDD/Gherkin dili, Electron.
