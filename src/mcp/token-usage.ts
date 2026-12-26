import type { PageView } from "../tasks/report.js";
import type { Step } from "../tasks/steps.js";
import type { JobUsage, TokenUsage } from "../timeline/timeline-app.js";
import { renderReport } from "./report-view.js";

const CHARACTERS_PER_TOKEN = 4;

export type StepView = { step: Step; page: PageView };

type Exchange = { request: object; response: string };
type Job = { tekmil: number; stepByStep: number; runs: number; counted: Map<string, number> };

const createJob = (): Job => ({ tekmil: 0, stepByStep: 0, runs: 0, counted: new Map() });
const toTokens = (characters: number) => Math.round(characters / CHARACTERS_PER_TOKEN);
const measureExchange = ({ request, response }: Exchange) => JSON.stringify(request).length + response.length;

function measureStepByStep({ step, page }: StepView): number {
  return measureExchange({ request: { steps: [step], includeView: true }, response: renderReport({ status: "done", progress: "1/1", ...page }) });
}

export class TokenMeter {
  private job = createJob();
  private isJobOpen = true;
  private pendingLooks = 0;
  private earlier = { tekmil: 0, stepByStep: 0 };

  addLook(exchange: Exchange): void {
    this.pendingLooks += measureExchange(exchange);
  }

  addRun(exchange: Exchange, stepViews: StepView[], { isDone, continues = false }: { isDone: boolean; continues?: boolean }): { job: JobUsage; total: TokenUsage } {
    if (!this.isJobOpen && !continues) this.startJob();
    const { job, earlier } = this;
    job.runs++;
    job.tekmil += this.pendingLooks + measureExchange(exchange);
    job.stepByStep += this.takeUncounted(job, stepViews).reduce((sum, stepView) => sum + measureStepByStep(stepView), 0);
    this.pendingLooks = 0;
    this.isJobOpen = !isDone;
    return {
      job: { tekmil: toTokens(job.tekmil), stepByStep: toTokens(job.stepByStep), runs: job.runs },
      total: { tekmil: toTokens(earlier.tekmil + job.tekmil), stepByStep: toTokens(earlier.stepByStep + job.stepByStep) },
    };
  }

  private startJob(): void {
    const { job, earlier } = this;
    this.earlier = { tekmil: earlier.tekmil + job.tekmil, stepByStep: earlier.stepByStep + job.stepByStep };
    this.job = createJob();
  }

  private takeUncounted({ counted }: Job, stepViews: StepView[]): StepView[] {
    const seen = new Map<string, number>();
    return stepViews.filter(({ step }) => {
      const key = JSON.stringify(step);
      const occurrence = (seen.get(key) ?? 0) + 1;
      seen.set(key, occurrence);
      if (occurrence <= (counted.get(key) ?? 0)) return false;
      counted.set(key, occurrence);
      return true;
    });
  }
}
