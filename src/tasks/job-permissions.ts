import type { Settings } from "../config/settings.js";
import type { Language } from "../timeline/step-label.js";
import type { Step } from "./steps.js";

export type JobPermission = Settings["jobs"]["defaultPermission"];

const QUESTIONS: Record<Language, (name: string) => string> = {
  tr: (name) => `Kayıtlı iş "${name}" çalışsın mı? Onaylıyorsan Devam et'e, istemiyorsan İşi bitir'e bas.`,
  en: (name) => `Run the saved job "${name}"? Press Continue to allow it or End the run to refuse.`,
};

const toKey = (name: string) => name.trim().toLowerCase();

export function permissionFor(name: string, { defaultPermission, permissions }: Settings["jobs"]): JobPermission {
  return Object.entries(permissions).find(([known]) => toKey(known) === toKey(name))?.[1] ?? defaultPermission;
}

export function requireAllowed(name: string, jobs: Settings["jobs"]): JobPermission {
  const permission = permissionFor(name, jobs);
  if (permission === "never") throw new Error(`The user does not allow the job "${name}" to run (jobs.permissions). Do not do the same with other steps; tell the user`);
  return permission;
}

export const questionFor = (name: string, language: Language): string => QUESTIONS[language](name);

export function askFirst(name: string, steps: Step[], language: Language): Step[] {
  return [{ ask: { question: questionFor(name, language) } }, ...steps];
}
