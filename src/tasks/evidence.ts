import type { Mark, Session, Witness } from "../browser/session.js";
import type { Settings } from "../config/settings.js";
import type { Target } from "../page/page-api.js";
import type { Step } from "./steps.js";

export type StepPicture = { image: string; marks: Mark[] };

const SHOWN_AFTERWARDS = ["fill", "type", "select", "tick", "upload"];

export class Evidence implements Witness {
  private pictures = new Map<number, StepPicture>();
  private targets: Target[] = [];
  private isPictured = false;
  private index = 0;
  private session?: Session;
  private step?: Step;

  constructor(private size: Settings["recording"], private isWanted: () => boolean) {}

  get isActive(): boolean {
    return this.isWanted();
  }

  get steps(): number[] {
    return [...this.pictures.keys()];
  }

  pictureOf(index: number): StepPicture | undefined {
    return this.pictures.get(index);
  }

  forget(): void {
    this.pictures.clear();
  }

  begin(session: Session, step: Step, index: number): void {
    Object.assign(this, { session, step, index, targets: [], isPictured: false });
    session.witness = this.isWanted() && !("repeat" in step) ? this : undefined;
  }

  located(target: Target): void {
    this.targets.push(target);
  }

  async acting(): Promise<void> {
    if (SHOWN_AFTERWARDS.some((kind) => kind in this.step!)) return;
    await this.capture(this.targets.slice(-1));
  }

  async finish(): Promise<void> {
    if (!this.session || !this.step) return;
    this.session.witness = undefined;
    if (this.isWanted() && !this.isPictured) await this.capture(this.targets);
    this.step = undefined;
  }

  private async capture(targets: Target[]): Promise<void> {
    const picture = await this.session!.takeMarkedPicture(this.size, targets).catch(() => undefined);
    if (!picture) return;
    this.isPictured = true;
    this.pictures.set(this.index, picture);
  }
}
