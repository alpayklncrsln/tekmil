import type { BidiConnection } from "./bidi-connection.js";
import type { FirefoxTabs } from "./firefox-tabs.js";
import { toRemoteObject, toStackTrace } from "./remote-values.js";

export function watchLog(connection: BidiConnection, tabs: FirefoxTabs): void {
  connection.on("log.entryAdded", ({ type, method, args, level, text, stackTrace, source }) => {
    const { context } = source;
    if (type === "console") tabs.notify(context, "Runtime.consoleAPICalled", { type: method === "warn" ? "warning" : method, args: args.map(toRemoteObject), stackTrace: toStackTrace(stackTrace) });
    else if (type === "javascript" && level === "error") tabs.notify(context, "Runtime.exceptionThrown", { exceptionDetails: { text: "Uncaught", exception: { description: text }, stackTrace: toStackTrace(stackTrace) } });
  });
}
