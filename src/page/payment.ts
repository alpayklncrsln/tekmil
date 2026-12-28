import type { Controls } from "./controls.js";
import type { Dom } from "./dom.js";
import type { Locator } from "./locator.js";
import type { PaymentSummary, Target } from "./page-api.js";

export function createPayment({ collapse, normalize, shorten, textOf, isVisible, allElements, PRICE }: Dom, { nameOf }: Controls, { locate }: Locator) {
  const FINAL_NAME = /^(?:(?:güvenli |şimdi |hemen |kartla )?öde(?:meyi (?:yap|tamamla|onayla|bitir)|me yap| ve bitir)?|siparişi (?:onayla|ver|tamamla|bitir)|sipariş ver|satin almayi (?:tamamla|onayla)|onayla ve öde|(?:securely )?pay(?: (?:now|securely|and .*|with .*))?|(?:place|submit|complete|confirm)(?: your| my| the)? (?:order|purchase|payment)|confirm (?:and|&) pay)(?=$|[^\p{L}])/u;
  const AMOUNT_NAME = /^(?:pay|öde|donate|bağişla)\s+\D{0,4}\d|\d\D{0,5}\s(?:öde|bağişla)$/u;
  const LIKELY_NAME = /^(?:satin al|hemen al|şimdi al|tek tikla al|buy(?: it)?(?: now)?|purchase|subscribe|abone ol|donate|bağiş yap|bağişla|start (?:trial|subscription)|onayla|tamamla|confirm|complete)(?=$|[^\p{L}])/u;
  const CARD_FIELDS = "input[autocomplete^=cc-],input[name*=cardnumber i],input[id*=cardnumber i],input[name*=card_number i],input[id*=card-number i]";
  const CARD_FRAMES = /stripe|iyzi|paytr|adyen|braintree|checkout\.com|paypal|3d-?secure|sanalpos/i;
  const SAVED_CARD = /(?:[•*xX·]{2,}[\s-]*){1,4}\d{4}(?!\d)|(?:sonu|ending(?: in)?|biten)\s+\d{4}(?!\d)/u;
  const TOTAL = /toplam|ödenecek|tutar|total|amount due|to pay/;
  const MAX_LINES = 8;
  const LINE_LENGTH = 100;
  const BUTTON_LENGTH = 60;

  const pageLines = () => textOf(document.body).split("\n").map((line) => collapse(line)).filter(Boolean);
  const holdsPrice = (line: string) => line.search(PRICE) >= 0;

  function asksForCard(lines: string[]): boolean {
    return allElements().some((element) => (element.matches(CARD_FIELDS) && isVisible(element)) || (element.localName === "iframe" && CARD_FRAMES.test((element as HTMLIFrameElement).src) && isVisible(element)))
      || lines.some((line) => SAVED_CARD.test(line));
  }

  function findButton(target?: Target): Element | null {
    if (target) {
      const found = locate(target);
      if (found instanceof Element) return found;
      const shown = target.element === undefined ? found : locate({ ...target, byText: true });
      return shown instanceof Element ? shown : null;
    }
    const form = (document.activeElement as HTMLInputElement | null)?.form;
    return document.activeElement?.localName === "textarea" ? null : form?.querySelector("button:not([type=button]):not([type=reset]),input[type=submit],input[type=image]") ?? null;
  }

  function withLabel(lines: string[], index: number): string {
    const line = lines[index];
    const isBare = line.replace(PRICE, "").replace(/[^\p{L}]/gu, "") === "";
    return shorten(isBare && index > 0 && !holdsPrice(lines[index - 1]) ? `${lines[index - 1]} ${line}` : line, LINE_LENGTH);
  }

  function describePayment(target?: Target): PaymentSummary | null {
    const button = findButton(target);
    if (!button) return null;
    const name = collapse(nameOf(button)) || collapse(textOf(button));
    const wanted = normalize(name);
    const isLink = button.closest("a[href]") !== null;
    const isFinal = FINAL_NAME.test(wanted) || AMOUNT_NAME.test(wanted);
    if (!isFinal && !LIKELY_NAME.test(wanted)) return null;
    const lines = pageLines();
    if ((!isFinal || isLink) && !asksForCard(lines)) return null;
    const priced = [...new Set(lines.flatMap((line, index) => (holdsPrice(line) ? [withLabel(lines, index)] : [])))];
    const totals = priced.filter((line) => TOTAL.test(normalize(line)));
    return { button: shorten(name, BUTTON_LENGTH), site: location.host, totals: totals.slice(-MAX_LINES), items: priced.filter((line) => !totals.includes(line)).slice(0, MAX_LINES) };
  }

  return { describePayment };
}
