import type { Target } from "../page/page-api.js";

export type ReportData = Record<string, string | string[]>;

export type PageView = { url: string; title: string; view: string };

export type UserActivity = { stopped?: true; blockedSteps?: number[]; operatedBrowser?: true; answers?: Record<string, string>; reran?: string[] };

export type FailedAttempt = { attempt: number; value?: string | Record<string, string>; reason: string };

export type AttemptData = { attempt: number } & Record<string, number | string | string[]>;

export type AttemptReport = { step: number; passed: number; total: number; failed?: FailedAttempt[]; moreFailed?: number; data?: AttemptData[]; results?: string };

export type ErrorComparison = { fixed: number; remaining: number; new: number; notReached?: number };

export type Report = {
  status: "done" | "stopped" | "handover" | "input";
  progress: string;
  user?: UserActivity;
  reason?: string;
  candidates?: string[];
  url: string;
  title: string;
  data?: ReportData;
  attempts?: AttemptReport[];
  errors?: string[];
  moreErrors?: number;
  sinceLastRun?: ErrorComparison;
  changes?: string[];
  notes?: string[];
  view?: string;
};

export class StepError extends Error {
  constructor(message: string, readonly candidates?: string[]) {
    super(message);
  }
}

export class MissingTarget extends StepError {
  constructor(readonly target: Target, message: string, candidates?: string[]) {
    super(message, candidates);
  }
}

export class MissingInput extends StepError {
  constructor(fields: string[]) {
    super(`needs a value: ${fields.map((field) => JSON.stringify(field)).join(", ")}`);
  }
}
