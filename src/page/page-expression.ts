import { installActionRecorder, type RecorderOptions } from "./action-recorder.js";
import { createAuditor } from "./auditor.js";
import { createControls } from "./controls.js";
import { createDom } from "./dom.js";
import { createExtractor } from "./extractor.js";
import { createForm } from "./form.js";
import { createIdentity } from "./identity.js";
import { createLocator } from "./locator.js";
import type { PageApi, PageOptions } from "./page-api.js";
import { createPayment } from "./payment.js";
import { createPointer } from "./pointer.js";
import { createReader } from "./reader.js";
import { createSnapshot } from "./snapshot.js";

const CORE_SOURCE = `
  const dom = (${createDom})();
  const controls = (${createControls})(dom);
  const locator = (${createLocator})(dom, controls, options);
  const form = (${createForm})(dom, locator, controls);`;

const PAGE_SOURCE = `(options) => {${CORE_SOURCE}
  return {
    hasElement: locator.hasElement,
    targetAreas: locator.targetAreas,
    ...(${createSnapshot})(dom, controls, options),
    ...(${createPointer})(dom, locator, form),
    ...form,
    ...(${createIdentity})(dom, controls, locator),
    ...(${createPayment})(dom, controls, locator),
    ...(${createReader})(dom),
    ...(${createExtractor})(dom, controls),
    ...(${createAuditor})(dom, controls),
  };
}`;

export function buildPageExpression<K extends keyof PageApi>(method: K, args: Parameters<PageApi[K]>, options: PageOptions): string {
  return `(${PAGE_SOURCE})(${JSON.stringify(options)}).${method}(...${JSON.stringify(args)})`;
}

export function buildRecorderExpression(options: PageOptions & RecorderOptions): string {
  return `((options) => {${CORE_SOURCE}
  (${installActionRecorder})(dom, controls, locator, form, options);
})(${JSON.stringify(options)})`;
}
