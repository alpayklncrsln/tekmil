import { NamedFiles } from "../shared/named-files.js";
import { fillPlaceholders, findPlaceholders } from "../shared/placeholders.js";
import { JobSecrets } from "./job-secrets.js";
import { stepListSchema, type Step } from "./steps.js";

export class SavedJobs {
  private files: NamedFiles;

  constructor(directory: string) {
    this.files = new NamedFiles(directory, "jobs", ".json");
  }

  async save(name: string, steps: Step[], typedSecrets: Iterable<string> = []): Promise<string[]> {
    const secrets = new JobSecrets(typedSecrets);
    const safeSteps = secrets.hide(steps);
    await this.files.write(name, `${JSON.stringify(safeSteps, null, 2)}\n`);
    return secrets.names;
  }

  async load(name: string): Promise<Step[]> {
    const content = await this.files.read(name);
    if (content === undefined) throw new Error(`No saved job "${name}". Saved jobs: ${(await this.files.list()).join(", ") || "none"}`);
    return stepListSchema.parse(JSON.parse(content));
  }
}

export function fillInputs(steps: Step[], inputs: Record<string, string>): Step[] {
  const filled = fillPlaceholders(steps, inputs);
  const missing = findPlaceholders(filled.filter((step) => !("repeat" in step)));
  if (missing.length) throw new Error(`Give \`inputs\` for: ${missing.join(", ")}`);
  return stepListSchema.parse(filled);
}
