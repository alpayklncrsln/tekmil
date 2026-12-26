import { randomBytes } from "node:crypto";
import type { PageView, Report } from "../tasks/report.js";

export function renderPageData({ view, ...details }: Partial<PageView>): string {
  const tag = `page_data_${randomBytes(4).toString("hex")}`;
  return [`<${tag}>`, JSON.stringify(details), ...(view === undefined ? [] : [view]), `</${tag}>`].join("\n");
}

export function renderReport({ status, progress, user, ...pageData }: Report): string {
  return [`${status} ${progress}`, ...(user ? [`user ${JSON.stringify(user)}`] : []), renderPageData(pageData)].join("\n");
}
