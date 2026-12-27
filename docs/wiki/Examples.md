[English](#english) | [Türkçe](#türkçe)

## English

You normally just describe the job and the agent writes the steps. These examples show what it sends. `example.com` stands for your own site; use the names you see on your page.

### Test a login

```json
[
  { "goto": "https://example.com/login" },
  { "fill": { "Email": "test@example.com", "Password": "wrong-password" } },
  { "submit": { "on": { "button": "Sign in" }, "result": "answer" } },
  { "expect": { "text": "Wrong email or password" } }
]
```

### Collect a table from several pages

```json
[
  { "goto": "https://example.com/products" },
  { "collect": {
    "name": "prices",
    "rows": ".product",
    "columns": { "name": "h2", "price": ".price", "link": "a@href" },
    "next": { "link": "Next" }
  } }
]
```

The rows are saved as CSV and JSON; the report only holds the count, the file path and the first rows.

### Try several values in one form

```json
[
  { "repeat": {
    "values": ["ali@example.com", "not-an-address"],
    "steps": [
      { "goto": "https://example.com/register" },
      { "type": { "field": "Email", "text": "{{value}}" } },
      { "click": { "button": "Send" } },
      { "wait": { "text": "Thank you" } }
    ]
  } }
]
```

One failed value does not stop the others. The report says which one failed and why.

### Check a site on a phone screen

```json
[
  { "screen": "phone" },
  { "goto": "https://example.com" },
  { "check": "accessibility" },
  { "links": { "maxPages": 20 } }
]
```

### Run a saved job without an AI

```
node dist/src/cli.js login.json --html report.html --junit report.xml
```

Real jobs that run on a live site: [scenarios/altintime](https://github.com/alpayklncrsln/tekmil/tree/main/scenarios/altintime). Every step type: [guide, in Turkish](https://github.com/alpayklncrsln/tekmil/blob/main/docs/KILAVUZ.md).

## Türkçe

Normalde işi anlatman yeter, adımları ajan yazar. Bu örnekler ajanın ne gönderdiğini gösterir. `example.com` yerine kendi siteni, adların yerine sayfanda gördüğün adları yaz.

### Giriş denemek

```json
[
  { "goto": "https://example.com/login" },
  { "fill": { "Email": "test@example.com", "Password": "wrong-password" } },
  { "submit": { "on": { "button": "Sign in" }, "result": "answer" } },
  { "expect": { "text": "Wrong email or password" } }
]
```

### Birkaç sayfadan tablo toplamak

```json
[
  { "goto": "https://example.com/products" },
  { "collect": {
    "name": "prices",
    "rows": ".product",
    "columns": { "name": "h2", "price": ".price", "link": "a@href" },
    "next": { "link": "Next" }
  } }
]
```

Satırlar CSV ve JSON olarak kaydedilir; raporda yalnızca sayı, dosya yolu ve ilk satırlar bulunur.

### Bir formda birkaç değer denemek

```json
[
  { "repeat": {
    "values": ["ali@example.com", "not-an-address"],
    "steps": [
      { "goto": "https://example.com/register" },
      { "type": { "field": "Email", "text": "{{value}}" } },
      { "click": { "button": "Send" } },
      { "wait": { "text": "Thank you" } }
    ]
  } }
]
```

Bir değerin kalması diğerlerini durdurmaz. Rapor hangisinin neden kaldığını söyler.

### Siteyi telefon ekranında denetlemek

```json
[
  { "screen": "phone" },
  { "goto": "https://example.com" },
  { "check": "accessibility" },
  { "links": { "maxPages": 20 } }
]
```

### Kayıtlı işi yapay zekâ olmadan çalıştırmak

```
node dist/src/cli.js login.json --html report.html --junit report.xml
```

Canlı sitede çalışan gerçek işler: [scenarios/altintime](https://github.com/alpayklncrsln/tekmil/tree/main/scenarios/altintime). Bütün adımlar: [kılavuz](https://github.com/alpayklncrsln/tekmil/blob/main/docs/KILAVUZ.md).
