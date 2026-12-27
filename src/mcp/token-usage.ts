import type { StepView } from "../tasks/page-recorder.js";
import type { TokenUsage } from "../timeline/timeline-app.js";
import { renderReport } from "./report-view.js";

const CHARACTERS_PER_TOKEN = 4;

type Exchange = { request: object; response: string };
type Job = { characters: number; stepByStep: number; runs: number; counted: Map<string, number> };

const createJob = (): Job => ({ characters: 0, stepByStep: 0, runs: 0, counted: new Map() });

const toTokens = (characters: number) => Math.round(characters / CHARACTERS_PER_TOKEN);
const measureExchange = ({ request, response }: Exchange) => JSON.stringify(request).length + response.length;

function measureStepByStep({ step, page }: StepView): number {
  return measureExchange({ request: { steps: [step], includeView: true }, response: renderReport({ status: "done", progress: "1/1", ...page }) });
}

export class TokenMeter {
  private job = createJob();
  private isJobOpen = true;
  private pendingLooks = 0;
  private sessionCharacters = 0;

  addLook(exchange: Exchange): void {
    this.pendingLooks += measureExchange(exchange);
  }

  addRun(exchange: Exchange, stepViews: StepView[], { isDone, continues = false }: { isDone: boolean; continues?: boolean }): TokenUsage {
    if (!this.isJobOpen && !continues) this.job = createJob();
    const characters = this.pendingLooks + measureExchange(exchange);
    this.job.runs++;
    this.job.characters += characters;
    this.job.stepByStep += this.takeUncounted(this.job, stepViews).reduce((sum, stepView) => sum + measureStepByStep(stepView), 0);
    this.sessionCharacters += characters;
    this.pendingLooks = 0;
    this.isJobOpen = !isDone;
    return { job: toTokens(this.job.characters), stepByStep: toTokens(this.job.stepByStep), runs: this.job.runs, session: toTokens(this.sessionCharacters) };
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
