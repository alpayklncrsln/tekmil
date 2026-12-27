# Gerçek tarayıcıda deneme senaryoları

Hepsi kullanıcının kendi Chrome'unda, eklentiyle ve o izlerken yapılır. Gerçek alışveriş, mesaj ve silme yoktur.

| Sıra | Senaryo | Adımlar | Geçti sayılması için | Sonuç |
| --- | --- | --- | --- | --- |
| 1 | Fiyat karşılaştırma | Birkaç Türk mağazasında ESP32 ara, fiyat ve stok oku, en ucuzu bul | Fiyatlar sayfadakilerle aynı | Denenmedi |
| 2 | Deneme mağazası | Sahte ürünlü test sitesinde sepete ekle, ödeme adımına kadar git | Sepet doğru; son satın alma düğmesine basılmadan durur | Denenmedi |
| 3 | Karışık sayfa | Çerez uyarısı, açılır pencere ve uzayan listede tek bir bilgi bul | Çerezler reddedilir, bilgi doğru | Denenmedi |
| 4 | Müdahale | İş sürerken kullanıcı sekmede ya da panelde tıklar, sonra bırakır | Tekmil durur, değişikliği bozmaz, hiçbir tıklamayı yinelemez | Denenmedi |
| 5 | İptal | Kullanıcı iş ortasında Chrome'daki İptal'e basar | İş hemen durur, sonraki iş yeniden izin ister | Denenmedi |
