import { createControls } from "./controls.js";
import { createDom } from "./dom.js";
import { createForm } from "./form.js";
import { createLocator } from "./locator.js";
import type { PageApi, PageOptions } from "./page-api.js";
import { createPointer } from "./pointer.js";
import { createReader } from "./reader.js";
import { createSnapshot } from "./snapshot.js";

const PAGE_SOURCE = `(options) => {
  const dom = (${createDom})();
  const controls = (${createControls})(dom);
  const locator = (${createLocator})(dom, controls, options);
  return {
    hasElement: locator.hasElement,
    ...(${createSnapshot})(dom, controls, options),
    ...(${createPointer})(dom, locator),
    ...(${createForm})(dom, locator),
    ...(${createReader})(dom),
  };
}`;

export function buildPageExpression<K extends keyof PageApi>(method: K, args: Parameters<PageApi[K]>, options: PageOptions): string {
  return `(${PAGE_SOURCE})(${JSON.stringify(options)}).${method}(...${JSON.stringify(args)})`;
}
