import type { Session } from "../browser/session.js";
import type { Settings } from "../config/settings.js";
import type { StepState } from "./run-control.js";
import type { Step } from "./steps.js";

export type StepMoment = { step: Step; index: number; attempt?: number; failedAttempts: number; state: StepState };
export type Picture = StepMoment & { image: string };
export type OmissionReason = "size" | "attempts" | "capture";

const BYTES_PER_MEGABYTE = 1_000_000;

function chooseLeastUseful(recordings: Recording[]): { recording: Recording; picture: Picture } {
  const candidates = recordings.flatMap((recording) => {
    const counts = new Map<number, number>();
    recording.pictures.forEach(({ index }) => counts.set(index, (counts.get(index) ?? 0) + 1));
    return recording.pictures.map((picture) => ({ recording, picture, similar: picture.state === "done" ? counts.get(picture.index)! : 0 }));
  });
  return candidates.reduce((chosen, candidate) => (candidate.similar > chosen.similar ? candidate : chosen));
}

export class Recording {
  pictures: Picture[] = [];
  readonly omitted: Record<OmissionReason, number> = { size: 0, attempts: 0, capture: 0 };
  private knownError?: unknown;

  constructor(private limits: Settings["recording"], private onAdded: () => void) {}

  get size(): number {
    const images = new Set(this.pictures.map(({ image }) => image));
    return [...images].reduce((sum, { length }) => sum + length, 0);
  }

  async captureFailure(session: Session, moment: StepMoment, error: unknown): Promise<void> {
    if (error === this.knownError) return;
    this.knownError = error;
    await this.capture(session, moment);
  }

  async capture(session: Session, moment: StepMoment): Promise<void> {
    if (this.isRepetitive(moment)) return void this.omitted.attempts++;
    try {
      const image = await session.takePicture(this.limits);
      if (image === undefined) return;
      this.pictures.push({ ...moment, image });
      this.onAdded();
    } catch {
      this.omitted.capture++;
    }
  }

  private isRepetitive({ attempt, failedAttempts, state }: StepMoment): boolean {
    if (attempt === undefined) return false;
    return (state === "failed" ? failedAttempts + 1 : attempt) > this.limits.maxAttempts;
  }
}

export class RecordingAlbum {
  private recordings: Recording[] = [];

  constructor(private limits: Settings["recording"]) {}

  open(): Recording {
    const recording = new Recording(this.limits, () => this.trim());
    this.recordings.push(recording);
    return recording;
  }

  discard(discarded?: Recording): void {
    this.recordings = this.recordings.filter((recording) => recording !== discarded);
  }

  private get size(): number {
    return this.recordings.reduce((sum, { size }) => sum + size, 0);
  }

  private trim(): void {
    while (this.size > this.limits.maxTotalMegabytes * BYTES_PER_MEGABYTE) {
      const { recording, picture } = chooseLeastUseful(this.recordings);
      recording.pictures = recording.pictures.filter((kept) => kept !== picture);
      recording.omitted.size++;
    }
  }
}
