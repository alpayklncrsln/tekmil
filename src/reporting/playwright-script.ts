import { parseKeyStroke } from "../browser/keyboard.js";
import { fillPlaceholders, findPlaceholders } from "../shared/placeholders.js";
import { findInputs } from "../tasks/saved-jobs.js";
import type { Step } from "../tasks/steps.js";
import { describeStep, type Language } from "../timeline/step-label.js";

type Target = { button?: string; link?: string; field?: string; element?: string; selector?: string; near?: string; nth?: number };

const ROWS = "tr, li, article, [role=row], [role=listitem]";
const MODIFIER_NAMES: Record<string, string> = { Control: "Control", Shift: "Shift", Alt: "Alt", Meta: "Meta" };

const toVariable = (name: string) => `TEKMIL_${name.normalize("NFKD").replace(/\p{M}/gu, "").replaceAll("ı", "i").toUpperCase().replace(/[^A-Z0-9]+/g, "_")}`;

function toText(text: string): string {
  const names = findPlaceholders(text);
  if (!names.length) return JSON.stringify(text);
  const escaped = text.replace(/[`\\]|\$\{/g, "\\$&");
  return `\`${fillPlaceholders(escaped, Object.fromEntries(names.map((name) => [name, `\${process.env[${JSON.stringify(toVariable(name))}] ?? ""}`])))}\``;
}

function locate({ button, link, field, element, selector, near, nth = 1 }: Target): string {
  const scope = near ? `page.locator(${JSON.stringify(ROWS)}).filter({ hasText: ${toText(near)} }).last()` : "page";
  const find = (kind: string, name: string) => `${scope}.${kind}(${toText(name)})`;
  const role = (kind: string, name: string) => `${scope}.getByRole("${kind}", { name: ${toText(name)} })`;
  const base = button !== undefined ? role("button", button)
    : link !== undefined ? role("link", link)
      : field !== undefined ? `${find("getByLabel", field)}.or(${find("getByPlaceholder", field)})`
        : element !== undefined ? find("getByText", element)
          : find("locator", selector!);
  return `${base}.nth(${nth - 1})`;
}

function convert(step: Step): string[] | undefined {
  if ("goto" in step) return [`await page.goto(${toText(step.goto)});`];
  if ("click" in step) return [`await ${locate(step.click)}.click();`];
  if ("hover" in step) return [`await ${locate(step.hover)}.hover();`];
  if ("back" in step) return ["await page.goBack();"];
  if ("type" in step) return [`await ${locate(step.type)}.fill(${toText(step.type.clear ? "" : step.type.text ?? "")});`];
  if ("select" in step) {
    const options = [step.select.option].flat().map((label) => `{ label: ${toText(label)} }`);
    return [`await ${locate(step.select)}.selectOption([${options.join(", ")}]);`];
  }
  if ("tick" in step) return [`await ${locate(step.tick)}.setChecked(${step.tick.on !== false});`];
  if ("fill" in step) {
    return Object.entries(step.fill).map(([field, value]) => `await ${locate({ field })}.${typeof value === "boolean" ? `setChecked(${value})` : `fill(${toText(value)})`};`);
  }
  if ("press" in step) return parseKeyStroke(step.press) && [`await page.keyboard.press(${JSON.stringify(step.press === "Space" ? " " : step.press)});`];
  if ("mouse" in step) {
    const { on, button, double, keys = [] } = step.mouse;
    const options = [...(button ? [`button: "${button}"`] : []), ...(keys.length ? [`modifiers: [${keys.map((key) => `"${MODIFIER_NAMES[key] ?? key}"`).join(", ")}]`] : [])];
    return [`await ${locate(on)}.${double ? "dblclick" : "click"}(${options.length ? `{ ${options.join(", ")} }` : ""});`];
  }
  if ("wait" in step) {
    const { text, element, url } = step.wait;
    if (text !== undefined) return [`await expect(page.getByText(${toText(text)}).first()).toBeVisible();`];
    if (element) return [`await expect(${locate(element)}).toBeVisible();`];
    return url === undefined ? undefined : [`await page.waitForURL((url) => url.href.includes(${toText(url)}));`];
  }
  if ("expect" in step) {
    const { text, absent, field, value, selector, count, nth } = step.expect;
    if (text !== undefined) return [`await expect(page.getByText(${toText(text)}).first()).toBeVisible();`];
    if (absent !== undefined) return [`await expect(page.getByText(${toText(absent)})).toHaveCount(0);`];
    if (field !== undefined) return [`await expect(${locate({ field, nth })}).toHaveValue(${toText(value!)});`];
    return [`await expect(page.locator(${JSON.stringify(selector)}).filter({ visible: true })).toHaveCount(${count});`];
  }
  if ("read" in step && step.read.selector !== undefined) return [`console.log(${JSON.stringify(step.read.name)}, await page.locator(${toText(step.read.selector)}).allInnerTexts());`];
  return undefined;
}

export function createPlaywrightScript(name: string, steps: Step[], language: Language): string {
  const [variables, missing] = language === "tr" ? ["Ortam değişkenleri", "Çevrilemedi"] : ["Environment variables", "Not converted"];
  const toComment = (text: string) => `// ${text.replace(/[\r\n\u2028\u2029]+/g, " ")}`;
  const inputs = findInputs(steps);
  const lines = steps.flatMap((step) => convert(step) ?? [toComment(`${missing}: ${describeStep(step, language)}`)]);
  return [
    'import { expect, test } from "@playwright/test";',
    "",
    ...(inputs.length ? [toComment(`${variables}: ${inputs.map(toVariable).join(", ")}`), ""] : []),
    `test(${JSON.stringify(name)}, async ({ page }) => {`,
    ...lines.map((line) => `  ${line}`),
    "});",
    "",
  ].join("\n");
}
