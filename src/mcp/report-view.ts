import { randomBytes } from "node:crypto";
import type { PageView, Report } from "../tasks/report.js";

export function renderPageText(...lines: string[]): string {
  const tag = `page_data_${randomBytes(4).toString("hex")}`;
  return [`<${tag}>`, ...lines, `</${tag}>`].join("\n");
}

export function renderPageData({ view, ...details }: Partial<PageView>): string {
  return renderPageText(JSON.stringify(details), ...(view === undefined ? [] : [view]));
}

export function renderReport({ status, progress, user, ...pageData }: Report): string {
  return [`${status} ${progress}`, ...(user ? [`user ${JSON.stringify(user)}`] : []), renderPageData(pageData)].join("\n");
}
