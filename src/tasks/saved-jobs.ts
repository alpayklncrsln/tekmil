import type { Settings } from "../config/settings.js";
import { NamedFiles } from "../shared/named-files.js";
import { fillPlaceholders, findPlaceholders } from "../shared/placeholders.js";
import { JobSecrets } from "./job-secrets.js";
import { permissionFor, type JobPermission } from "./job-permissions.js";
import { stepListSchema, type Step } from "./steps.js";
import { TargetMemory, type RememberedTarget } from "./target-memory.js";

export type JobSummary = { name: string; inputs: string[]; permission: JobPermission };

export class SavedJobs {
  private files: NamedFiles;
  private marks: NamedFiles;

  constructor(private settings: Settings["jobs"]) {
    this.files = new NamedFiles(settings.directory, "jobs", ".json");
    this.marks = new NamedFiles(settings.directory, "jobs", ".targets");
  }

  async save(name: string, steps: Step[], typedSecrets: Iterable<string> = [], memory?: TargetMemory): Promise<string[]> {
    const secrets = new JobSecrets(typedSecrets);
    const safeSteps = secrets.hide(steps);
    await this.files.write(name, `${JSON.stringify(safeSteps, null, 2)}\n`);
    await this.marks.write(name, JSON.stringify(memory?.collect(safeSteps) ?? []));
    return secrets.names;
  }

  async has(name: string): Promise<boolean> {
    return await this.files.read(name) !== undefined;
  }

  createMemory(): TargetMemory | undefined {
    return this.settings.repair ? new TargetMemory() : undefined;
  }

  async recall(name: string, addedSteps = 0): Promise<TargetMemory | undefined> {
    return this.settings.repair ? new TargetMemory(parseMarks(await this.marks.read(name)), addedSteps) : undefined;
  }

  async keep(name: string, steps: Step[], memory: TargetMemory): Promise<string[]> {
    const repaired = stepListSchema.parse(memory.applyTo(steps));
    if (memory.repairs.length) await this.files.write(name, `${JSON.stringify(repaired, null, 2)}\n`);
    await this.marks.write(name, JSON.stringify(memory.collect(repaired)));
    return memory.repairs.map(({ step, from, to }) => `saved job "${name}" repaired: step ${step + 1} now uses ${JSON.stringify(to)} instead of ${JSON.stringify(from)}`);
  }

  async load(name: string): Promise<Step[]> {
    const content = await this.files.read(name);
    if (content === undefined) throw new Error(`No saved job "${name}". Saved jobs: ${(await this.files.list()).join(", ") || "none"}`);
    return stepListSchema.parse(JSON.parse(content));
  }

  async describe(): Promise<JobSummary[]> {
    const names = await this.files.list();
    const jobs = await Promise.all(names.map(async (name) => {
      const steps = await this.load(name).catch(() => undefined);
      return steps ? [{ name, inputs: findInputs(steps), permission: permissionFor(name, this.settings) }] : [];
    }));
    return jobs.flat();
  }
}

function parseMarks(content = "[]"): RememberedTarget[] {
  try {
    return JSON.parse(content) as RememberedTarget[];
  } catch {
    return [];
  }
}

export const findInputs = (steps: Step[]): string[] => findPlaceholders(steps.filter((step) => !("repeat" in step)));

export function fillInputs(steps: Step[], inputs: Record<string, string>): Step[] {
  const filled = fillPlaceholders(steps, inputs);
  const missing = findInputs(filled);
  if (missing.length) throw new Error(`Give \`inputs\` for: ${missing.join(", ")}`);
  return stepListSchema.parse(filled);
}
