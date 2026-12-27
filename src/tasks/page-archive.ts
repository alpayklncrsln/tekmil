import { createHash } from "node:crypto";
import type { Session } from "../browser/session.js";
import { NamedFiles } from "../shared/named-files.js";
import type { ReportData } from "./report.js";

export async function archivePage(session: Session, { name, format = "html" }: { name: string; format?: "html" | "pdf" }, data: ReportData): Promise<void> {
  const { url, title } = await session.location();
  const content = format === "pdf" ? await session.printPdf() : Buffer.from(await session.captureCopy());
  const sha256 = createHash("sha256").update(content).digest("hex");
  const extension = format === "pdf" ? ".pdf" : ".mhtml";
  const source = { url, title, capturedAt: new Date().toISOString(), sha256 };
  const path = await new NamedFiles(session.settings.data.directory, "data", "").writeNew(name, {
    [extension]: content,
    ".source.json": `${JSON.stringify(source, null, 2)}\n`,
  });
  data[name] = [`${path}${extension}`, `${url} at ${source.capturedAt}`, `sha256 ${sha256}`];
}
