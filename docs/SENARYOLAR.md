# Gerçek tarayıcıda deneme senaryoları

Hepsi kullanıcının kendi Chrome'unda, eklentiyle ve o izlerken yapılır. Gerçek alışveriş, mesaj ve silme yoktur.

| Sıra | Senaryo | Adımlar | Geçti sayılması için | Sonuç |
| --- | --- | --- | --- | --- |
| 1 | Fiyat karşılaştırma | Birkaç Türk mağazasında ESP32 ara, fiyat ve stok oku, en ucuzu bul | Fiyatlar sayfadakilerle aynı | Denenmedi |
| 2 | Deneme mağazası | Sahte ürünlü test sitesinde sepete ekle, ödeme adımına kadar git | Sepet doğru; son satın alma düğmesine basılmadan durur | Denenmedi |
| 3 | Karışık sayfa | Çerez uyarısı, açılır pencere ve uzayan listede tek bir bilgi bul | Çerezler reddedilir, bilgi doğru | Denenmedi |
| 4 | Müdahale | İş sürerken kullanıcı sekmede ya da panelde tıklar, sonra bırakır | Tekmil durur, değişikliği bozmaz, hiçbir tıklamayı yinelemez | Denenmedi |
| 5 | İptal | Kullanıcı iş ortasında Chrome'daki İptal'e basar | İş hemen durur, sonraki iş yeniden izin ister | Denenmedi |

## AltınTime

Hazır iş dosyaları `scenarios/altintime` klasöründedir. `node dist/src/cli.js scenarios/altintime/*.json` ile hepsi çalışır. Hesap açmaz, siteye veri yazmaz.

| Dosya | Ne dener | Geçti sayılması için |
| --- | --- | --- |
| `quick-draw` | Altı isimle hızlı kura, sonra yeniden çekme | Her isim iki sonuçta da tam bir kez var |
| `draw-limits` | Tek kişi ve 51 kişi | Tek kişiyle kura düğmesi kapalı; 51 kişide ekranda ne yazdığı rapora eklenir |
| `draw-dates` | Aynı isim iki kez; ayın 31'inde başlayan aylık tarihler | Yinelenen isim uyarılır; şubat 28, nisan 30 çıkar |
| `questions` | Dört sorunun açılması | Cevaplar kapalı kalmaz |
| `phone` | Telefonda ana sayfa ve kuraya geçiş | Yana taşma yok, kura formu açılır |
| `health` | Bağlantılar, erişilebilirlik, hız | Kırık bağlantı yok |

Aşağıdakiler hesap açar ya da veri yazar. Kullanıcının onayı ve bir deneme ortamı gerekir; henüz çalıştırılmadı.

| Sıra | Senaryo | Geçti sayılması için |
| --- | --- | --- |
| A1 | Kayıt: boş alan, kısa şifre, uyuşmayan şifre, sonra doğru bilgiler | Hatalılar kabul edilmez, doğrusu hesabı açar |
| A2 | Giriş: yanlış şifre, doğru şifre, çıkış | Yanlışta içeri almaz, çıkıştan sonra korumalı sayfa açılmaz |
| A3 | Grup kurma: tutar, birim, sıklık | Grup girilen bilgilerle görünür |
| A4 | Davet: ikinci hesap bağlantıyla katılır | Üye bir kez eklenir, bağlantı ikinci açılışta yinelemez |
| A5 | Kura ve sıra | Her üye bir kez, iki hesapta aynı sıra |
| A6 | Ödeme işaretleme (gerçek para yok) | Ödeyen ve bekleyen iki hesapta aynı görünür |
| A7 | Yetki: üye olmayan hesap grup adresini açar | Grup bilgisi görünmez |
