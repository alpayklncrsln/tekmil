import { findInputs } from "../tasks/saved-jobs.js";
import type { Step } from "../tasks/steps.js";
import { describeStep, type Language } from "../timeline/step-label.js";
import { escapeHtml } from "./html-text.js";

const TEXTS = {
  tr: { needs: "Gereken bilgiler", steps: "Adımlar", source: "Bu rehber Tekmil'deki kayıtlı işten hazırlandı." },
  en: { needs: "What you need", steps: "Steps", source: "This guide was made from a job saved in Tekmil." },
};
const STYLE = "body{font:17px/1.6 system-ui,sans-serif;max-width:42rem;margin:3rem auto;padding:0 1.25rem;color:#1c2321;background:#fff}h1{font-size:1.7rem;line-height:1.25}h2{font-size:1.1rem;margin-top:2rem}li{margin:.5rem 0;overflow-wrap:anywhere}footer{margin-top:3rem;color:#5b625f;font-size:.9rem}";

export function createJobGuide(name: string, steps: Step[], language: Language): string {
  const { needs, steps: heading, source } = TEXTS[language];
  const toItems = (texts: string[]) => texts.map((text) => `<li>${escapeHtml(text)}</li>`).join("\n");
  const inputs = findInputs(steps);
  return `<!doctype html>
<html lang="${language}">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<title>${escapeHtml(name)}</title>
<style>${STYLE}</style>
<h1>${escapeHtml(name)}</h1>
${inputs.length ? `<h2>${needs}</h2>\n<ul>\n${toItems(inputs)}\n</ul>\n` : ""}<h2>${heading}</h2>
<ol>
${toItems(steps.map((step) => describeStep(step, language)))}
</ol>
<footer>${source}</footer>
</html>
`;
}
