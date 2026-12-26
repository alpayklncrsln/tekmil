import type { Step } from "../tasks/steps.js";

export type Language = "tr" | "en";

export function describeStep(step: Step, language: Language): string {
  const quote = (text: string) => `“${text}”`;
  const targetName = (target: { button?: string; link?: string; field?: string; element?: string }) =>
    quote(target.button ?? target.link ?? target.field ?? target.element ?? "");
  const choose = (turkish: string, english: string) => (language === "tr" ? turkish : english);
  if ("goto" in step) {
    const address = step.goto.replace(/^https?:\/\//, "").replace(/[?#].*$/, "").replace(/\/$/, "");
    return choose(`${address} sayfasını aç`, `Open ${address}`);
  }
  if ("click" in step) return choose(`${targetName(step.click)} öğesine tıkla`, `Click ${targetName(step.click)}`);
  if ("type" in step) return choose(`${quote(step.type.field)} alanını doldur`, `Fill in ${quote(step.type.field)}`);
  if ("select" in step) {
    const { field, option } = step.select;
    return choose(`${quote(field)} alanında ${quote(option)} seç`, `Select ${quote(option)} in ${quote(field)}`);
  }
  if ("wait" in step) {
    const { text, element, url } = step.wait;
    const awaited = element ? targetName(element) : quote(text ?? url ?? "");
    return choose(`${awaited} görünene kadar bekle`, `Wait for ${awaited}`);
  }
  if ("ask" in step) return choose(`Sana sor: ${quote(step.ask.question)}`, `Ask you: ${quote(step.ask.question)}`);
  return choose(`${quote(step.read.name)} bilgisini oku`, `Read ${quote(step.read.name)}`);
}
