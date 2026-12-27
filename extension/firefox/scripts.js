const REACTION_TIMEOUT_MS = 10_000;
const NO_REACTION = "The page does not react; it is probably showing a question window. Tekmil cannot answer such windows in the user's own Firefox: ask the user to answer it there";
const CHANGING_PAGE_MS = 2_000;
const RETRY_MS = 50;
const NO_ACCESS = /Missing host permission/;
const CLOSED_PAGE = "Firefox does not let extensions into this page, such as its own settings, error pages and addons.mozilla.org";
const MISSING = "tekmil-page-missing";

const REQUEST_NOTICE_MS = 40;

const waitForRequests = (result) => new Promise((resolve) => setTimeout(resolve, REQUEST_NOTICE_MS, result));
const toContext = (tabId, frameId) => (frameId ? `tab-${tabId}-${frameId}` : `tab-${tabId}`);

function toPlace(context) {
  const [, tabId, frameId = 0] = /^tab-(\d+)(?:-(\d+))?$/.exec(context) ?? [];
  if (tabId === undefined) throw new Error("no such frame");
  return { tabId: Number(tabId), frameId: Number(frameId) };
}

class PageScripts {
  preloads = new Map();
  nextId = 0;

  constructor(requireTab) {
    this.requireTab = requireTab;
  }

  get actions() {
    return {
      "script.evaluate": ({ expression, target, awaitPromise }) => this.run(target.context, "evaluate", { expression, awaitPromise }),
      "script.callFunction": ({ functionDeclaration, target, this: self, arguments: values, awaitPromise }) => this.run(target.context, "call", { functionDeclaration, self, values, awaitPromise }),
      "script.addPreloadScript": ({ functionDeclaration, arguments: values, contexts }) => {
        const script = `preload-${++this.nextId}`;
        this.preloads.set(script, { functionDeclaration, values, tabId: toPlace(contexts[0]).tabId });
        return { script };
      },
      "script.removePreloadScript": ({ script }) => { this.preloads.delete(script); },
      "input.performActions": ({ context, actions }) => this.perform(context, actions),
      "input.setFiles": () => { throw new Error("The Firefox extension cannot choose files; ask the user to choose the file in the page"); },
    };
  }

  perform(context, actions) {
    const waiting = new Promise((_, reject) => setTimeout(() => reject(new Error(NO_REACTION)), REACTION_TIMEOUT_MS));
    return Promise.race([this.run(context, "perform", { actions }).then(this.requireSuccess).then(waitForRequests), waiting]);
  }

  requireSuccess({ exceptionDetails }) {
    if (exceptionDetails) throw new Error(exceptionDetails.text);
    return {};
  }

  async run(context, action, details) {
    const deadline = Date.now() + CHANGING_PAGE_MS;
    for (;;) {
      try {
        return await this.runOnce(context, action, details);
      } catch (error) {
        if (!NO_ACCESS.test(error.message)) throw error;
        if (Date.now() >= deadline) throw new Error(CLOSED_PAGE);
        await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
      }
    }
  }

  async runOnce(context, action, details) {
    const { tabId, frameId } = toPlace(context);
    this.requireTab(tabId);
    const code = `globalThis.tekmilPage ? tekmilPage.${action}(${JSON.stringify({ ...details, context })}) : ${JSON.stringify(MISSING)}`;
    const execute = (source) => browser.tabs.executeScript(tabId, { frameId, matchAboutBlank: true, runAt: "document_start", ...source });
    const [answer] = await execute({ code });
    if (answer !== MISSING) return answer;
    await execute({ file: "/page.js" });
    return (await execute({ code }))[0];
  }

  async prepare(tabId, frameId) {
    const context = toContext(tabId, frameId);
    const wanted = [...this.preloads.values()].filter((preload) => preload.tabId === tabId);
    await Promise.allSettled(wanted.map(({ functionDeclaration, values }) => this.run(context, "call", { functionDeclaration, values })));
  }

  forget(tabId) {
    for (const [script, preload] of this.preloads) if (preload.tabId === tabId) this.preloads.delete(script);
  }
}
