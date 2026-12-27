import * as z from "zod";
import type { Session } from "../browser/session.js";
import { StepError, type ReportData } from "./report.js";

const DOI = /10\.\d{4,9}\/\S+$/i;
const MIN_TITLE_OVERLAP = 0.8;
const NOTICES = ["retraction", "withdrawal", "removal", "expression_of_concern"];

const updateSchema = z.object({ type: z.string(), DOI: z.string().optional() });
const workSchema = z.object({
  message: z.object({
    title: z.array(z.string()).default([]),
    author: z.array(z.object({ family: z.string().optional(), name: z.string().optional() })).default([]),
    issued: z.object({ "date-parts": z.array(z.array(z.number().nullable())) }).optional(),
    "container-title": z.array(z.string()).default([]),
    "updated-by": z.array(updateSchema).default([]),
  }),
});

const toWords = (text: string) => new Set(text.replace(/<[^>]*>/g, " ").toLocaleLowerCase("en").match(/[\p{L}\p{N}]+/gu) ?? []);

function measureOverlap(first: string, second: string): number {
  const [expected, found] = [toWords(first), toWords(second)];
  return (2 * [...expected].filter((word) => found.has(word)).length) / Math.max(1, expected.size + found.size);
}

export async function checkReference(session: Session, { doi, title, name = "reference" }: { doi: string; title?: string; name?: string }, data: ReportData): Promise<void> {
  const [id] = DOI.exec(doi) ?? [];
  if (!id) throw new StepError(`${JSON.stringify(doi)} is not a DOI`);
  const { status, body } = await session.sendRequest({ url: `${session.settings.references.crossrefUrl}/works/${encodeURIComponent(id)}` });
  if (status === 404) throw new StepError(`Crossref does not know ${id}; it may be registered elsewhere, such as DataCite, so check it by hand`);
  if (status >= 400) throw new StepError(`Crossref could not be asked: it returned ${status}`);
  const { message: work } = workSchema.parse(JSON.parse(body));
  const [foundTitle = ""] = work.title;
  const authors = work.author.map(({ family, name: group }) => family ?? group).filter(Boolean);
  const year = work.issued?.["date-parts"][0]?.[0];
  data[name] = [foundTitle, authors.slice(0, 3).join(", ") + (authors.length > 3 ? " et al." : ""), [work["container-title"][0], year].filter(Boolean).join(", "), `https://doi.org/${id}`].filter(Boolean);
  const notice = work["updated-by"].find(({ type }) => NOTICES.includes(type));
  if (notice) throw new StepError(`${id} has a ${notice.type.replaceAll("_", " ")} notice${notice.DOI ? `: https://doi.org/${notice.DOI}` : ""}`);
  if (title !== undefined && measureOverlap(title, foundTitle) < MIN_TITLE_OVERLAP) throw new StepError(`${id} belongs to another work: ${JSON.stringify(foundTitle)}`);
}
