import type { Session } from "../browser/session.js";
import { StepError, type ReportData } from "./report.js";
import type { RunControl } from "./run-control.js";

type Link = { url: string; from: string };
type Broken = Link & { problem: string };

const DEFAULT_PAGES = 100;
const MAX_LINKS = 5_000;
const PARALLEL = 6;
const MAX_SHOWN = 20;
const UNCERTAIN = [401, 403, 405, 429, 999];
const ENTITIES: [RegExp, string][] = [[/&amp;|&#38;/g, "&"], [/&quot;/g, '"'], [/&#39;/g, "'"]];

function findLinks(html: string, url: string): string[] {
  const visible = html.replace(/<!--[^]*?-->|<(script|style|template)\b[^]*?<\/\1>/gi, "");
  const base = /<base\s[^>]*href=["']([^"']+)/i.exec(visible)?.[1] ?? "";
  const origin = URL.canParse(base, url) ? new URL(base, url).href : url;
  return [...visible.matchAll(/<a\s(?:[^>]*?\s)?href\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi)]
    .map(([, double, single, bare]) => ENTITIES.reduce((text, [pattern, character]) => text.replace(pattern, character), double ?? single ?? bare).trim())
    .flatMap((address) => (address && URL.canParse(address, origin) ? [new URL(address, origin).href] : []));
}

const clean = (url: string) => url.replace(/#.*$/, "");

export async function checkLinks(session: Session, { maxPages = DEFAULT_PAGES }: { maxPages?: number }, data: ReportData, control: RunControl): Promise<void> {
  const { url: start } = await session.location();
  if (!/^https?:/i.test(start)) throw new StepError("Open a page of the site with `goto` before `links`");
  const { origin } = new URL(start);
  const seen = new Set([clean(start)]);
  const waiting: Link[] = [];
  const broken: Broken[] = [];
  let pages = 1;
  let uncertain = 0;

  const add = (addresses: string[], from: string) => {
    for (const address of addresses.map(clean)) {
      if (!/^https?:/i.test(address) || seen.has(address) || seen.size > MAX_LINKS || !session.isAllowedHost(address)) continue;
      seen.add(address);
      waiting.push({ url: address, from });
    }
  };

  const visit = async ({ url, from }: Link) => {
    const isOwn = new URL(url).origin === origin;
    try {
      const { status, body } = await session.visitLink(url, isOwn);
      if (UNCERTAIN.includes(status)) uncertain++;
      else if (status >= 400) broken.push({ url, from, problem: String(status) });
      else if (isOwn && body !== undefined && pages < maxPages) {
        pages++;
        add(findLinks(body, url), url);
      }
    } catch (error) {
      broken.push({ url, from, problem: (error as Error).name === "TimeoutError" ? "no answer" : "cannot be reached" });
    }
  };

  add(await session.listLinks(), start);
  while (waiting.length) {
    await control.rest(1);
    await Promise.all(waiting.splice(0, PARALLEL).map(visit));
  }
  data.links = [
    `${seen.size} links checked on ${pages} pages, ${broken.length} broken${uncertain ? `, ${uncertain} refused automatic checks` : ""}${pages >= maxPages ? " (stopped at maxPages)" : ""}`,
    ...broken.slice(0, MAX_SHOWN).map(({ url, from, problem }) => `${problem}: ${url} (on ${from})`),
    ...(broken.length > MAX_SHOWN ? [`${broken.length - MAX_SHOWN} more`] : []),
  ];
  if (broken.length) throw new StepError(`${broken.length} broken links`);
}
