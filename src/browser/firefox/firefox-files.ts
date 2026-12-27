import { randomUUID } from "node:crypto";
import { rename } from "node:fs/promises";
import { join } from "node:path";
import type { BidiConnection } from "./bidi-connection.js";
import type { FirefoxStorage } from "./firefox-storage.js";
import type { Commands, Emit } from "./firefox-tabs.js";

type Started = { guid: string; context: string };

export class FirefoxFiles {
  private started = new Map<string, Started>();
  private resources = new Map<string, Buffer>();
  private directory = "";

  constructor(private connection: BidiConnection, private storage: FirefoxStorage, private userAgent: string, private emit: Emit) {
    connection.on("browsingContext.downloadWillBegin", ({ context, navigation, url, suggestedFilename }) => {
      const guid = randomUUID();
      this.started.set(navigation ?? url, { guid, context });
      emit("Browser.downloadWillBegin", { frameId: context, guid, suggestedFilename });
    });
    connection.on("browsingContext.downloadEnd", (event) => void this.finish(event));
  }

  readonly commands: Commands = {
    "Browser.setDownloadBehavior": ({ behavior, downloadPath, browserContextId }) => {
      this.directory = downloadPath ?? "";
      const downloadBehavior = behavior === "deny" ? { type: "denied" } : { type: "allowed", destinationFolder: downloadPath };
      return this.connection.send("browser.setDownloadBehavior", { downloadBehavior, userContexts: [browserContextId] });
    },
    "Network.loadNetworkResource": ({ url }, context) => this.load(url, context),
    "IO.read": ({ handle }) => ({ data: this.resources.get(handle)?.toString("base64") ?? "", base64Encoded: true, eof: true }),
    "IO.close": ({ handle }) => { this.resources.delete(handle); },
  };

  private async finish({ navigation, url, status, filepath }: { navigation: string | null; url: string; status: string; filepath?: string }): Promise<void> {
    const key = navigation ?? url;
    const download = this.started.get(key);
    if (!download) return;
    this.started.delete(key);
    const { guid } = download;
    const isKept = status === "complete" && filepath && await rename(filepath, join(this.directory, guid)).then(() => true, () => false);
    this.emit("Browser.downloadProgress", { guid, state: isKept ? "completed" : "canceled" });
  }

  private async load(url: string, context: string): Promise<object> {
    const { cookies } = await this.storage.commands["Network.getCookies"]({ urls: [url] }, context) as { cookies: { name: string; value: string }[] };
    const cookie = cookies.map(({ name, value }) => `${name}=${value}`).join("; ");
    const response = await fetch(url, { headers: { "user-agent": this.userAgent, ...(cookie && { cookie }) } });
    if (!response.ok) return { resource: { success: false } };
    const stream = randomUUID();
    this.resources.set(stream, Buffer.from(await response.arrayBuffer()));
    return { resource: { success: true, stream } };
  }
}
