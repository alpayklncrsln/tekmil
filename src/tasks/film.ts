import type { Session } from "../browser/session.js";
import type { Settings } from "../config/settings.js";
import { readWebpFrame, writeWebm, type VideoFrame } from "../reporting/webm-writer.js";
import { sleep } from "../shared/time.js";

const FRAME_MS = 200;
const LONGEST_STILL_MS = 1_500;
const BYTES_PER_MEGABYTE = 1_000_000;

export class Film {
  private frames: VideoFrame[] = [];
  private latest = "";
  private clock = 0;
  private shotAt = 0;
  private size = 0;
  private isRolling = false;
  private shooting = Promise.resolve();

  constructor(private limits: Settings["recording"]) {}

  get isFull(): boolean {
    return this.size >= this.limits.maxVideoMegabytes * BYTES_PER_MEGABYTE;
  }

  start(session: Session): void {
    this.isRolling = true;
    this.shooting = this.shoot(session);
  }

  async stop(session: Session): Promise<void> {
    this.isRolling = false;
    await this.shooting;
    await this.takeFrame(session);
  }

  finish(): Buffer | undefined {
    return this.frames.length ? writeWebm(this.frames, this.frames.at(-1)!.at + LONGEST_STILL_MS) : undefined;
  }

  private async shoot(session: Session): Promise<void> {
    while (this.isRolling && !this.isFull) {
      const startedAt = Date.now();
      await this.takeFrame(session);
      await sleep(Math.max(0, FRAME_MS - (Date.now() - startedAt)));
    }
  }

  private async takeFrame(session: Session): Promise<void> {
    const image = await session.takePicture({ ...this.limits, format: "webp" }).catch(() => undefined);
    if (image === undefined || image === this.latest || this.isFull) return;
    const frame = readWebpFrame(Buffer.from(image, "base64"));
    if (!frame) return;
    const now = Date.now();
    if (this.frames.length) this.clock += Math.min(Math.max(now - this.shotAt, 1), LONGEST_STILL_MS);
    Object.assign(this, { latest: image, shotAt: now });
    this.size += frame.data.length;
    this.frames.push({ ...frame, at: this.clock });
  }
}
