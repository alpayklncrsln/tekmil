# Tekmil: ilk sürüm kapsamı (v0.1)

Durum: tamamlandı. Bu belge 26 Aralık 2026'da onaylanan **başlangıç** kapsamını anlatır. v0.1.0 bunun ötesine geçti: canlı panel, dosya yükleme ve indirme, kayıtlı girişler, koşul ve tekrar, iframe desteği ve komut satırı eklendi. Bugünkü durum için [README](README.tr.md) ve [yol haritasına](ROADMAP.md) bak.

## Amaç

Bir yapay zekâ ajanı, çok adımlı bir web işini **tek çağrıda** tarif etsin. Tarayıcı işi kendi yürütsün ve sonunda kısa bir rapor (tekmil) dönsün.

v0.1'in cevaplayacağı soru: *İş listesi yaklaşımı, adım adım çalışmaya göre çağrı ve token sayısını belirgin biçimde azaltıyor mu?*

## Kullanıcı

MCP destekleyen herhangi bir yapay zekâ ajanı. İlk kapsamda insanlar için bir arayüz yoktu; canlı panel sonradan eklendi.

## Kapsamda

1. **Chromium bağlantısı:** Bilgisayarda kurulu Chrome/Chromium'u ayrı ve geçici bir profille başlatır, doğrudan CDP (Chrome DevTools Protocol) ile yönetir. Playwright veya Puppeteer kullanılmaz.
2. **Sade sayfa görünümü:** Sayfayı ekran görüntüsü yerine kısa metin olarak verir: başlıklar, içerik ve etkileşimli öğeler.
3. **İş listesi:** Tek çağrıda sıralı adımlar: `goto`, `click`, `type`, `select`, `wait`, `read`, `ask`.
4. **Rapor:** Tek ve kısa sonuç: tamamlandı mı, ne değişti, istenen veriler. Hata olursa hangi adımda, neden durduğu, adaylar ve sayfanın o anki görünümü.
5. **MCP sunucusu:** İki araç: `run` (iş listesini yürütür) ve `look` (açık sayfayı gösterir).
6. **Ayarlar:** Davranışlar tek bir JSON dosyasından değiştirilebilir. Her ayarın varsayılanı vardır; dosya olmadan da çalışır.

### Öğeler nasıl bulunur?

Ajan, öğeyi görünen adı ve türüyle tarif eder. Böylece sayfayı önceden görmeden de iş listesi yazabilir. Birden fazla eşleşme varsa Tekmil tahmin etmez; durur ve adayları döner.

### Örnek

```json
{
  "steps": [
    { "goto": "http://localhost:3000/iletisim" },
    { "type": { "field": "Ad", "text": "Deneme" } },
    { "click": { "button": "Gönder" } },
    { "wait": { "text": "Teşekkürler" } }
  ]
}
```

## Mimari

Paralel oturumların MCP'den kullanımı sonraki sürüme kalır, ama yapı baştan buna göre kuruludur: bir `Browser`, çerezleri ve depolaması birbirinden ayrı birden fazla `Session` açabilir. Durum oturumda tutulur, ortak (global) durum yoktur.

| Katman | Klasör | Sorumluluk |
| --- | --- | --- |
| Model | `src/tasks` | Adım şemaları, yürütme, rapor |
| View | `src/mcp/report-view.ts`, `src/page/snapshot.ts` | Rapor ve sayfanın metne dönüşümü |
| Controller | `src/mcp/tool-controller.ts` | MCP çağrılarını yürütmeye bağlar |
| Altyapı | `src/browser`, `src/page`, `src/config` | Chrome süreci, CDP, sayfa içi işlemler, ayarlar |

## Kapsam dışı

Sonraki sürümlere:

- Paralel oturumların MCP üzerinden kullanımı ve çoklu sekme
- Oturum ve giriş bilgisi yönetimi
- Dosya yükleme ve indirme
- İş listesinde koşul ve döngü
- Çalışan iş sırasında canlı bildirim
- Canvas (oyun ekranları) ve iframe içeriği
- Bulutta çalıştırma, çok kullanıcılı ürün

Hedef değil:

- Tarayıcı motorunu sıfırdan yazmak veya Chromium'u çatallamak
- CAPTCHA veya bot korumasını aşmak
- İşletim sistemi (ayrı ve daha sonraki bir fikir)

## Güvenlik sınırları

- Kullanıcının günlük Chrome profiline dokunmaz.
- Sayfadan gelen metin, ajana talimat değil veri olarak işaretlenip verilir.
- Onay pencereleri varsayılan olarak reddedilir.

## Başarı ölçütleri

Yerel test sitesindeki üç iş (form doldurma, arama ve okuma, çok sayfalı sipariş) hem adım adım hem iş listesiyle yapılır.

| Ölçüt | Hedef |
| --- | --- |
| Ajanın araç çağrısı sayısı | En az %70 daha az |
| Araçlara giden ve dönen toplam token | En az %50 daha az |
| Aynı işin 20 tekrarda başarısı | En az 19 |

Hedefler başlangıç varsayımıdır. Tutmazsa yaklaşım, yeni özellik eklemeden önce gözden geçirilir.
