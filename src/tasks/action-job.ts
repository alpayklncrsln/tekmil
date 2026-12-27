import type { Session } from "../browser/session.js";
import { describeStep } from "../timeline/step-label.js";
import { StepError } from "./report.js";
import { SavedJobs } from "./saved-jobs.js";
import type { StepContext } from "./step-handlers.js";
import { StepRecorder } from "./step-recorder.js";
import { MAX_STEPS, stepListSchema } from "./steps.js";

const DEFAULT_MESSAGES = {
  tr: "İşi canlı tarayıcıda bir kez yap, bitince Devam et'e bas. Yaptıkların kaydedilecek.",
  en: "Do the job once in the live browser and press Continue when you finish. What you do will be recorded.",
};

export async function captureJob(session: Session, { saveAs, message }: { saveAs: string; message?: string }, { data, control }: StepContext): Promise<void> {
  const { jobs, timeline } = session.settings;
  const { url } = await session.location();
  if (!/^https?:/i.test(url)) throw new StepError("Open a page with `goto` before `capture`");
  const recorder = new StepRecorder(url);
  await session.actions.record(
    { onEvent: (event) => recorder.add(event), onNewPage: () => recorder.startPage() },
    () => control.ask(message ?? DEFAULT_MESSAGES[timeline.language]),
  );
  await session.settle();
  const { secretFields, notRecorded } = recorder;
  if (recorder.steps.length < 2) throw new StepError("The user did nothing that could be recorded, so no job was saved", notRecorded);
  const steps = stepListSchema.parse(recorder.steps.slice(0, MAX_STEPS));
  const left = recorder.steps.length - steps.length;
  await new SavedJobs(jobs.directory).save(saveAs, steps);
  data[saveAs] = [
    `${steps.length} steps saved as the job "${saveAs}"`,
    ...steps.map((step) => describeStep(step, "en")),
    ...secretFields.map((field) => `not stored: the value of "${field}"; replay stops there with status input and needs it from the user`),
    ...notRecorded.map((action) => `not recorded: ${action}`),
    ...(left ? [`not recorded: the last ${left} steps, because a job holds ${MAX_STEPS}`] : []),
  ];
}
