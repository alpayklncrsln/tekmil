import * as z from "zod";

const name = z.string().min(1);
const nth = z.int().min(1).optional().describe("Which one, when several share the name");

function exactlyOneOf<T extends z.ZodRawShape>(shape: T, keys: (keyof T & string)[]) {
  return z.strictObject(shape).refine(
    (value) => keys.filter((key) => (value as Record<string, unknown>)[key] !== undefined).length === 1,
    `Give exactly one of: ${keys.join(", ")}`,
  );
}

const targetSchema = exactlyOneOf({
  button: name.optional(),
  link: name.optional(),
  field: name.optional(),
  element: name.optional().describe("Any interactive element"),
  nth,
}, ["button", "link", "field", "element"]);

export const stepSchema = z.union([
  z.strictObject({ goto: name.describe("http(s) address") }),
  z.strictObject({ click: targetSchema }),
  z.strictObject({ type: z.strictObject({ field: name, text: z.string(), nth }) }),
  z.strictObject({ select: z.strictObject({ field: name, option: z.string(), nth }) }),
  z.strictObject({
    wait: exactlyOneOf({
      text: name.optional(),
      element: targetSchema.optional(),
      url: name.optional().describe("Part of the address"),
      timeoutMs: z.int().min(1).max(120_000).optional(),
    }, ["text", "element", "url"]),
  }),
  z.strictObject({
    read: exactlyOneOf({
      name: name.describe("Key in the report data"),
      text: name.optional().describe("Read the row containing this text"),
      section: name.optional().describe("Read what follows this heading"),
      selector: name.optional().describe("CSS selector"),
    }, ["text", "section", "selector"]),
  }),
  z.strictObject({
    ask: z.strictObject({
      question: name.describe("Shown to the user, who can also operate the live browser before continuing"),
      name: name.optional().describe("Key for a typed answer; omit when the user only has to do something and continue"),
    }),
  }),
]);

export type Step = z.infer<typeof stepSchema>;
