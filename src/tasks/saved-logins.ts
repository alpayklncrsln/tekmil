import type { LoginState, Session } from "../browser/session.js";
import { NamedFiles } from "../shared/named-files.js";
import { StepError } from "./report.js";

export async function handleLogin(session: Session, { save, use }: { save?: string; use?: string; clear?: true }): Promise<void> {
  const files = new NamedFiles(session.settings.logins.directory, "logins", ".json");
  if (save) {
    await files.write(save, JSON.stringify(await session.readLogin()));
  } else if (use) {
    const content = await files.read(use);
    if (content === undefined) throw new StepError(`No saved login "${use}". Saved logins: ${(await files.list()).join(", ") || "none"}`);
    await session.restoreLogin(JSON.parse(content) as LoginState);
  } else {
    await session.clearLogin();
  }
}
