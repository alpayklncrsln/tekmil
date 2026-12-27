[English](#english) | [Türkçe](#türkçe)

## English

- **Bot protection and CAPTCHAs:** Tekmil does not try to get past them. It stops and says why.
- **Browsers:** Chrome, Edge and Brave are fully supported. Firefox support is new and has gaps: no `script` steps, touch gestures, slow networks, dark mode, passkeys or MHTML copies, and live connection messages cannot be awaited. Your own Firefox profile works through a separate extension that is still experimental and unsigned, so it must be loaded again each time Firefox starts. Tekmil says so when a job needs one of these. Safari is not supported.
- **Operating systems:** the race and stability results were measured on Windows 11 only. Expect rough edges on macOS and Linux.
- **Numbers that count up:** Tekmil may read a value in between. Before reading an important number, `wait` for the final result.
- **Games, charts and maps drawn on a canvas:** their content cannot be read as text. The agent has to look at a picture, which costs more tokens.
- **PDFs:** encrypted and scanned PDFs cannot be read.
- **Sites that do not answer:** when data is missing because of the connection, the report says so. It cannot recover what the site never sent.
- **Own Chrome or Brave profile:** still experimental. `login` and `download` steps do not work there.
- **Token savings:** the figure in the live view is an estimate. In the latest race the measured difference from Playwright MCP was 6 percent.

## Türkçe

- **Bot koruması ve CAPTCHA:** Tekmil aşmaya çalışmaz. Durur ve nedenini söyler.
- **Tarayıcılar:** Chrome, Edge ve Brave'de her şey çalışır. Firefox desteği yeni ve eksikleri var: `script` adımı, dokunma hareketleri, yavaş ağ, koyu tema, geçiş anahtarı ve MHTML kopyası yok; canlı bağlantı mesajları da beklenemez. Kendi Firefox profilin, henüz deneme aşamasındaki ayrı bir eklentiyle kullanılır; eklenti imzasız olduğu için Firefox her açıldığında yeniden yüklenmelidir. İş bunlardan birini isterse Tekmil bunu söyler. Safari desteklenmez.
- **İşletim sistemleri:** yarış ve kararlılık sonuçları yalnızca Windows 11'de ölçüldü. macOS ve Linux'ta pürüz çıkabilir.
- **Sayarak artan rakamlar:** Tekmil ara değeri okuyabilir. Önemli bir sayıyı okumadan önce `wait` ile son halini bekle.
- **Canvas ile çizilen oyun, grafik ve haritalar:** içerikleri yazı olarak okunamaz. Ajanın resme bakması gerekir, bu da daha çok token harcar.
- **PDF:** şifreli ve taranmış PDF okunmaz.
- **Yanıt vermeyen siteler:** bağlantı yüzünden veri eksikse rapor bunu yazar. Sitenin hiç göndermediğini geri getiremez.
- **Kendi Chrome ya da Brave profilin:** hâlâ deneme aşamasında. `login` ve `download` adımları orada çalışmaz.
- **Token tasarrufu:** canlı paneldeki sayı tahmindir. Son yarışta Playwright MCP'ye göre ölçülen fark yüzde 6'ydı.
