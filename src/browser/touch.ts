import { sleep } from "../shared/time.js";
import type { PageTarget } from "./page-target.js";
import type { RemotePoint } from "./remote-control.js";

export const SWIPE_DIRECTIONS = ["left", "right", "up", "down"] as const;
export type SwipeDirection = (typeof SWIPE_DIRECTIONS)[number];

const MOVES = 8;
const MOVE_MS = 16;
const REACH = 0.3;
const PINCH_REACH = 60;

const VECTORS: Record<SwipeDirection, RemotePoint> = { left: { x: -1, y: 0 }, right: { x: 1, y: 0 }, up: { x: 0, y: -1 }, down: { x: 0, y: 1 } };

export class Touch {
  constructor(private target: PageTarget) {}

  async swipe(direction: SwipeDirection, center: RemotePoint, screen: { width: number; height: number }): Promise<void> {
    const { x, y } = VECTORS[direction];
    const reach = { x: x * screen.width * REACH, y: y * screen.height * REACH };
    await this.perform((progress) => [{ x: center.x + reach.x * (progress - 0.5), y: center.y + reach.y * (progress - 0.5) }]);
  }

  async pinch(scale: number, center: RemotePoint): Promise<void> {
    const start = scale > 1 ? PINCH_REACH / scale : PINCH_REACH;
    await this.perform((progress) => {
      const distance = start * (1 + (scale - 1) * progress);
      return [{ x: center.x - distance, y: center.y }, { x: center.x + distance, y: center.y }];
    });
  }

  private async perform(place: (progress: number) => RemotePoint[]): Promise<void> {
    const toPoints = (progress: number) => place(progress).map((point, id) => ({ ...point, id }));
    await this.target.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: toPoints(0) });
    for (let move = 1; move <= MOVES; move++) {
      await sleep(MOVE_MS);
      await this.target.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: toPoints(move / MOVES) });
    }
    await this.target.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  }
}
