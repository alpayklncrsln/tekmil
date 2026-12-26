# Tekmil

Yapay zekâ ajanları için Chromium tabanlı tarayıcı katmanı.

> **Tekmil:** tamamlama; işin bittiğini bildiren kısa rapor. Ajan işi verir, tarayıcı yapar ve tekmil verir.

## Sorun

Ajanlar bugün tarayıcıda her adımda sayfaya yeniden bakmak zorunda kalıyor: ekran görüntüsü al, yorumla, tıkla, tekrar bak.

## Fikir (taslak)

- Ajan, adımları tek tek değil bir iş listesi olarak verir: "formu doldur, gönder, sonucu bekle".
- Tarayıcı, yalnızca önemli bir şey değiştiğinde veya iş bittiğinde kısa bir özet döner.
- Sayfa, ekran görüntüsü yerine ajanın doğrudan anlayabileceği sade bir yapıyla sunulur.
- Motor Chromium'dur; Playwright gibi araçlara bağlı olmayan, kendine ait bir katman hedeflenir.
- Başka yapay zekâlar da bağlanabilir (örneğin MCP üzerinden).

## Durum

Fikir aşamasında. Henüz kod yok.