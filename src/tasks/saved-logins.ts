import { join } from "node:path";
import type { LoginState, Session } from "../browser/session.js";
import { obtainKey } from "../shared/key-store.js";
import { NamedFiles } from "../shared/named-files.js";
import { isSealed, seal, unseal } from "../shared/sealed-text.js";
import { StepError } from "./report.js";

const KEY_FILE = "logins.key";

export class SavedLogins {
  private files: NamedFiles;
  private key?: Promise<Buffer>;

  constructor(directory: string) {
    this.files = new NamedFiles(directory, "logins", ".json");
  }

  list(): Promise<string[]> {
    return this.files.list();
  }

  async save(name: string, state: LoginState): Promise<void> {
    await this.files.write(name, seal(JSON.stringify(state), await this.obtainKey()));
  }

  async load(name: string): Promise<LoginState> {
    const content = await this.files.read(name);
    if (content === undefined) throw new StepError(`No saved login "${name}". Saved logins: ${(await this.list()).join(", ") || "none"}`);
    if (isSealed(content)) return JSON.parse(await this.open(name, content)) as LoginState;
    const state = JSON.parse(content) as LoginState;
    await this.save(name, state);
    return state;
  }

  private async open(name: string, content: string): Promise<string> {
    try {
      return unseal(content, await this.obtainKey());
    } catch {
      throw new StepError(`The saved login "${name}" can only be opened by the same user on the same computer; sign in again and save it`);
    }
  }

  private obtainKey(): Promise<Buffer> {
    this.key ??= obtainKey(join(this.files.directory, KEY_FILE));
    return this.key;
  }
}

export async function handleLogin(session: Session, { save, use }: { save?: string; use?: string; clear?: true }): Promise<void> {
  const logins = new SavedLogins(session.settings.logins.directory);
  if (save) await logins.save(save, await session.readLogin());
  else if (use) await session.restoreLogin(await logins.load(use));
  else await session.clearLogin();
}
