import type { BidiConnection } from "./bidi-connection.js";
import type { Commands } from "./firefox-tabs.js";

export function windowCommands(connection: BidiConnection): Commands {
  return {
    "Browser.close": () => connection.send("browser.close"),
    "Browser.getWindowForTarget": async () => {
      const [{ clientWindow, state, x, y }] = (await connection.send("browser.getClientWindows")).clientWindows;
      return { windowId: clientWindow, bounds: { windowState: state, left: x, top: y } };
    },
    "Browser.setWindowBounds": ({ windowId, bounds: { left, top } }) => connection.send("browser.setClientWindowState", { clientWindow: windowId, state: "normal", ...(left !== undefined && { x: left, y: top }) }),
  };
}
