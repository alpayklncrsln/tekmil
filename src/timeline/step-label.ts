import type { Step } from "../tasks/steps.js";

export type Language = "tr" | "en";

export function describeStep(step: Step, language: Language): string {
  const quote = (text: string) => `“${text}”`;
  const targetName = (target: { button?: string; link?: string; field?: string; element?: string; selector?: string; near?: string }) =>
    (target.near ? `${quote(target.near)} › ` : "") + quote(target.button ?? target.link ?? target.field ?? target.element ?? target.selector ?? "");
  const choose = (turkish: string, english: string) => (language === "tr" ? turkish : english);
  if ("goto" in step) {
    const address = step.goto.replace(/^https?:\/\//, "").replace(/[?#].*$/, "").replace(/\/$/, "");
    return choose(`${address} sayfasını aç`, `Open ${address}`);
  }
  if ("submit" in step) return choose(`${targetName(step.submit.on)} öğesine tıkla ve yanıtı bekle`, `Click ${targetName(step.submit.on)} and wait for the answer`);
  if ("click" in step) return choose(`${targetName(step.click)} öğesine tıkla`, `Click ${targetName(step.click)}`);
  if ("type" in step) {
    const { field, text, clear } = step.type;
    const isSecret = /passw|parola|şifre|sifre|secret|token|\bpin\b|\bcvv?\b|kart no|card number/i.test(field);
    if (clear) return choose(`${quote(field)} alanını temizle`, `Clear ${quote(field)}`);
    if (!text || isSecret) return choose(`${quote(field)} alanını doldur`, `Fill in ${quote(field)}`);
    const shown = quote(text.length > 40 ? `${text.slice(0, 40)}…` : text);
    return choose(`${quote(field)} alanına ${shown} yaz`, `Type ${shown} into ${quote(field)}`);
  }
  if ("fill" in step) return choose(`${Object.keys(step.fill).map(quote).join(", ")} alanlarını doldur`, `Fill in ${Object.keys(step.fill).map(quote).join(", ")}`);
  if ("mouse" in step) {
    const { on, button, double, keys = [] } = step.mouse;
    const held = keys.length ? `${keys.join("+")}+` : "";
    const [turkish, english] = double ? ["çift tıkla", "Double-click"] : button === "right" ? ["sağ tıkla", "Right-click"] : button === "middle" ? ["orta tuşla tıkla", "Middle-click"] : ["tıkla", "Click"];
    return choose(`${targetName(on)} öğesine ${held}${turkish}`, `${held}${english} ${targetName(on)}`);
  }
  if ("drop" in step) return choose(`${quote(step.drop.file)} dosyasını ${targetName(step.drop.on)} üzerine bırak`, `Drop ${quote(step.drop.file)} on ${targetName(step.drop.on)}`);
  if ("back" in step) return choose("Önceki sayfaya dön", "Go back");
  if ("traffic" in step) return choose(`Ağ isteklerine bak: ${quote(step.traffic.name)}`, `Look at the requests: ${quote(step.traffic.name)}`);
  if ("console" in step) return choose(`Konsol iletilerine bak: ${quote(step.console.name)}`, `Look at the console: ${quote(step.console.name)}`);
  if ("picture" in step) return choose(`Resim kaydet: ${quote(step.picture.name)}`, `Save a picture: ${quote(step.picture.name)}`);
  if ("tick" in step) return step.tick.on === false ? choose(`${quote(step.tick.field)} işaretini kaldır`, `Untick ${quote(step.tick.field)}`) : choose(`${quote(step.tick.field)} kutusunu işaretle`, `Tick ${quote(step.tick.field)}`);
  if ("hover" in step) return choose(`${targetName(step.hover)} üzerine gel`, `Hover over ${targetName(step.hover)}`);
  if ("script" in step) return choose(`Sayfada küçük bir kod çalıştır: ${quote(step.script.name)}`, `Run a small script in the page: ${quote(step.script.name)}`);
  if ("dialog" in step) return step.dialog.accept ? choose("Sitenin soracağı pencereyi onayla", "Accept the next window of the site") : choose("Sitenin soracağı pencereyi reddet", "Dismiss the next window of the site");
  if ("press" in step) return choose(`${step.press} tuşuna bas`, `Press ${step.press}`);
  if ("hold" in step) return choose(`${step.hold.key} tuşunu ${step.hold.ms / 1_000} sn basılı tut`, `Hold ${step.hold.key} for ${step.hold.ms / 1_000} s`);
  if ("scroll" in step) {
    const [turkish, english] = { up: ["Yukarı kaydır", "Scroll up"], down: ["Aşağı kaydır", "Scroll down"], top: ["En üste kaydır", "Scroll to the top"], bottom: ["En alta kaydır", "Scroll to the bottom"] }[step.scroll];
    return choose(turkish, english);
  }
  if ("upload" in step) return choose(`${quote(step.upload.field)} alanına ${quote(step.upload.file)} dosyasını ekle`, `Attach ${quote(step.upload.file)} to ${quote(step.upload.field)}`);
  if ("download" in step) return choose(`${targetName(step.download)} dosyasını indir`, `Download ${targetName(step.download)}`);
  if ("frame" in step) return step.frame === "main" ? choose("Ana sayfaya dön", "Return to the page") : choose(`${quote(step.frame)} çerçevesine gir`, `Enter the frame ${quote(step.frame)}`);
  if ("collect" in step) return choose(`${quote(step.collect.name)} verilerini topla`, `Collect ${quote(step.collect.name)}`);
  if ("archive" in step) return choose(`Sayfanın kopyasını sakla: ${quote(step.archive.name)}`, `Keep a copy of the page: ${quote(step.archive.name)}`);
  if ("links" in step) return choose("Sitedeki bağlantıları denetle", "Check the links of the site");
  if ("document" in step) {
    const { url, file, find } = step.document;
    const source = quote((url ?? file ?? "").replace(/[?#].*$/, "").split("/").at(-1)!);
    return find ? choose(`${source} içinde ${quote(find)} ara`, `Search ${source} for ${quote(find)}`) : choose(`${source} belgesini oku`, `Read ${source}`);
  }
  if ("drag" in step) return choose(`${targetName(step.drag.from)} öğesini ${targetName(step.drag.to)} üzerine sürükle`, `Drag ${targetName(step.drag.from)} to ${targetName(step.drag.to)}`);
  if ("request" in step) {
    const address = step.request.url.replace(/^https?:\/\//, "").replace(/[?#].*$/, "");
    return choose(`API isteği gönder: ${address}`, `Call the API: ${address}`);
  }
  if ("login" in step) {
    const { save, use } = step.login;
    if (save) return choose(`Oturumu ${quote(save)} adıyla sakla`, `Keep the login as ${quote(save)}`);
    return use ? choose(`${quote(use)} oturumunu aç`, `Use the login ${quote(use)}`) : choose("Oturumu kapat", "Sign out");
  }
  if ("environment" in step) {
    const { language: locale, timezone, location, colorScheme, reducedMotion, contrast, forcedColors, print, time } = step.environment;
    const details = [locale, timezone, location && `${location.latitude}, ${location.longitude}`, colorScheme, reducedMotion && "reduced motion", contrast && `contrast ${contrast}`, forcedColors && "forced colors", print && "print", time].filter(Boolean).join(", ");
    return choose(`Ortamı ayarla: ${details}`, `Set the environment: ${details}`);
  }
  if ("network" in step) {
    const [turkish, english] = { online: ["Ağı normale döndür", "Restore the network"], slow: ["Ağı yavaşlat", "Slow the network down"], offline: ["Bağlantıyı kes", "Go offline"] }[step.network];
    return choose(turkish, english);
  }
  if ("clipboard" in step) return step.clipboard.set === undefined ? choose("Kopyalanan metni doğrula", "Check the copied text") : choose("Sayfaya ayrı bir pano ver", "Give the page its own clipboard");
  if ("socket" in step) return choose(`${quote(step.socket.url)} canlı bağlantısını taklit et`, `Fake the live connection ${quote(step.socket.url)}`);
  if ("swipe" in step) {
    const [turkish, english] = { left: ["Sola", "left"], right: ["Sağa", "right"], up: ["Yukarı", "up"], down: ["Aşağı", "down"] }[step.swipe.direction];
    return choose(`${turkish} parmakla kaydır`, `Swipe ${english}`);
  }
  if ("pinch" in step) return step.pinch.scale > 1 ? choose("İki parmakla yakınlaştır", "Pinch to zoom in") : choose("İki parmakla uzaklaştır", "Pinch to zoom out");
  if ("reference" in step) return choose(`Kaynağı doğrula: ${step.reference.doi}`, `Check the reference: ${step.reference.doi}`);
  if ("passkey" in step) return step.passkey === "on" ? choose("Sanal geçiş anahtarını aç", "Turn the virtual passkey on") : choose("Sanal geçiş anahtarını kapat", "Turn the virtual passkey off");
  if ("mock" in step) return choose(`${quote(step.mock.url)} için sahte yanıt ver`, `Fake the response of ${quote(step.mock.url)}`);
  if ("check" in step) {
    return step.check === "speed" ? choose("Sayfa hızını ölç", "Measure the page speed") : choose("Erişilebilirliği denetle", "Check accessibility");
  }
  if ("compare" in step) return choose(`Görünümü karşılaştır: ${quote(step.compare.name)}`, `Compare the look: ${quote(step.compare.name)}`);
  if ("screen" in step) {
    const known = new Map([["phone", "Telefon"], ["tablet", "Tablet"], ["desktop", "Masaüstü"]]);
    return choose(`${known.get(step.screen) ?? step.screen} ekranına geç`, `Switch to the ${step.screen} screen`);
  }
  if ("select" in step) {
    const { field } = step.select;
    const option = [step.select.option].flat().join(", ");
    return choose(`${quote(field)} alanında ${quote(option)} seç`, `Select ${quote(option)} in ${quote(field)}`);
  }
  if ("wait" in step) {
    const { text, element, url, message, stableMs } = step.wait;
    if ((text ?? element ?? url ?? message) === undefined) return choose(`Sayfa ${stableMs! / 1_000} sn değişmeyene kadar bekle`, `Wait until the page is still for ${stableMs! / 1_000} s`);
    const awaited = element ? targetName(element) : quote(text ?? url ?? message ?? "");
    return choose(`${awaited} görünene kadar bekle`, `Wait for ${awaited}`);
  }
  if ("repeat" in step) {
    const { steps, times, values, from } = step.repeat;
    if (from) return choose(`${quote(from)} dosyasının her satırı için ${steps.length} adım`, `${steps.length} steps for every row of ${quote(from)}`);
    return values
      ? choose(`${steps.length} adımı ${values.length} değerle dene`, `Try ${steps.length} steps with ${values.length} values`)
      : choose(`${steps.length} adımı ${times} kez tekrarla`, `Repeat ${steps.length} steps ${times} times`);
  }
  if ("when" in step) {
    const { text, element, steps } = step.when;
    const awaited = element ? targetName(element) : quote(text ?? "");
    return choose(`${awaited} çıkarsa ${steps.length} adım yap`, `If ${awaited} shows up, do ${steps.length} steps`);
  }
  if ("expect" in step) {
    const { text, absent, field, selector, count } = step.expect;
    if (text) return choose(`${quote(text)} yazdığını doğrula`, `Check that ${quote(text)} is shown`);
    if (absent) return choose(`${quote(absent)} olmadığını doğrula`, `Check that ${quote(absent)} is absent`);
    if (field) return choose(`${quote(field)} alanının değerini doğrula`, `Check the value of ${quote(field)}`);
    return choose(`${quote(selector ?? "")} sayısının ${count} olduğunu doğrula`, `Check that ${quote(selector ?? "")} appears ${count} times`);
  }
  if ("capture" in step) return choose(`Yaptıklarını ${quote(step.capture.saveAs)} işi olarak kaydet`, `Record what you do as the job ${quote(step.capture.saveAs)}`);
  if ("ask" in step) return choose(`Sana sor: ${quote(step.ask.question)}`, `Ask you: ${quote(step.ask.question)}`);
  return choose(`${quote(step.read.name)} bilgisini oku`, `Read ${quote(step.read.name)}`);
}
