export type ReportData = Record<string, string | string[]>;

export type PageView = { url: string; title: string; view: string };

export type UserActivity = { stopped?: true; blockedSteps?: number[]; operatedBrowser?: true; answers?: Record<string, string> };

export type Report = {
  status: "done" | "stopped" | "handover";
  progress: string;
  user?: UserActivity;
  reason?: string;
  candidates?: string[];
  url: string;
  title: string;
  data?: ReportData;
  changes?: string[];
  notes?: string[];
  view?: string;
};

export class StepError extends Error {
  constructor(message: string, readonly candidates?: string[]) {
    super(message);
  }
}
