import { PageCrashed } from "../shared/interruption.js";
import type { PageTarget } from "./page-target.js";

export type PictureSize = { maxWidth: number; quality: number; format?: "jpeg" | "webp" };

export type Picture = { image: string; width: number; height: number };

const BLANK_PAGE = "about:blank";
const RESPONSE_TIMEOUT_MS = 10_000;

export async function takePicture(target: PageTarget, { maxWidth, quality, format = "jpeg" }: PictureSize): Promise<Picture | undefined> {
  if (target.isCrashed) throw new PageCrashed();
  if (await target.describeTab() === BLANK_PAGE) return undefined;
  const { cssVisualViewport } = await target.send("Page.getLayoutMetrics", {}, RESPONSE_TIMEOUT_MS);
  const { pageX: x, pageY: y, clientWidth: width, clientHeight: height } = cssVisualViewport;
  const clip = { x, y, width, height, scale: Math.min(1, maxWidth / width) };
  const { data } = await target.send("Page.captureScreenshot", { format, quality, clip }, RESPONSE_TIMEOUT_MS);
  return { image: data, width, height };
}
