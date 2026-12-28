import type { Session } from "../browser/session.js";
import type { PaymentSummary, Target } from "../page/page-api.js";
import type { Language } from "../timeline/step-label.js";
import type { RunControl } from "./run-control.js";

const TEXTS = {
  tr: {
    title: ({ button, site }: PaymentSummary) => `Ödeme onayı: ${site} sitesinde "${button}" düğmesine basılacak.`,
    totals: "Tutar", items: "Sayfadaki diğer fiyatlar",
    unknown: "Tutar sayfada bulunamadı; onaylamadan önce kendin kontrol et.",
    ending: "Doğruysa Devam et'e, değilse İşi bitir'e bas.",
  },
  en: {
    title: ({ button, site }: PaymentSummary) => `Payment approval: "${button}" on ${site} is about to be pressed.`,
    totals: "Amount", items: "Other prices on the page",
    unknown: "No amount was found on the page; check it yourself before you approve.",
    ending: "Press Continue if this is right, or End the run if it is not.",
  },
};

function renderSummary(summary: PaymentSummary, language: Language): string {
  const { title, totals, items, unknown, ending } = TEXTS[language];
  const list = (heading: string, lines: string[]) => (lines.length ? [`${heading}:`, ...lines.map((line) => `• ${line}`)] : []);
  return [title(summary), ...(summary.totals.length ? list(totals, summary.totals) : [unknown]), ...list(items, summary.items), ending].join("\n");
}

export async function findPayment(session: Session, target?: Target): Promise<string | undefined> {
  const { behavior, timeline } = session.settings;
  if (!behavior.confirmPayments) return undefined;
  const summary = await session.callPage("describePayment", ...(target ? [target] : []));
  return summary ? renderSummary(summary, timeline.language) : undefined;
}

export async function approvePayment(session: Session, control: RunControl, target?: Target): Promise<void> {
  let approved: string | undefined;
  for (;;) {
    const payment = await findPayment(session, target);
    if (payment === undefined || payment === approved) return;
    await control.ask(payment);
    approved = payment;
  }
}
