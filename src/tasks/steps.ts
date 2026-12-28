import * as z from "zod";
import { NAMED_KEYS, parseKeyStroke } from "../browser/keyboard.js";
import { MODIFIER_KEYS } from "../browser/remote-control.js";
import { SWIPE_DIRECTIONS } from "../browser/touch.js";
import { fileNameSchema } from "../shared/named-files.js";
import { findPlaceholders, PLACEHOLDER_NAME } from "../shared/placeholders.js";
import { NETWORK_CONDITIONS } from "../browser/request-interceptor.js";

const name = z.string().min(1);
const near = z.string().min(1).optional();
const nth = z.int().min(1).optional().describe("Which one, when several share the name");

function exactlyOneOf<T extends z.ZodRawShape>(shape: T, keys: (keyof T & string)[]) {
  return z.strictObject(shape).refine(
    (value) => keys.filter((key) => (value as Record<string, unknown>)[key] !== undefined).length === 1,
    `Give exactly one of: ${keys.join(", ")}`,
  );
}

const targetShape = {
  button: name.optional(),
  link: name.optional(),
  field: name.optional(),
  element: name.optional().describe("Any interactive element, or by shown text: a menu item, card, cell"),
  selector: name.optional().describe("CSS selector, only for what has no name"),
  near: near.describe("Text in the same row or card, such as the name of the person, when several share the name"),
  nth,
};

const keySchema = z.string().refine((key) => parseKeyStroke(key) !== undefined, "Unknown key").describe(`${NAMED_KEYS.join(", ")}, F1-F12 or a character, with Control+, Shift+, Alt+ or Meta+ before it`).meta({ id: "key" });

const targetSchema = exactlyOneOf(targetShape, ["button", "link", "field", "element", "selector"]).meta({ id: "target" });

const captureSchema = z.strictObject({
  capture: z.strictObject({
    saveAs: fileNameSchema,
    message: name.optional().describe("Shown to the user"),
  }).describe("Pauses while the user does the job in the live browser and saves their actions as a job for `saved`, only when they want to show it once; replay stops at passwords with status `input`"),
});

const actionSchemas = [
  z.strictObject({ goto: name.describe("http(s) address") }),
  z.strictObject({ click: targetSchema }),
  z.strictObject({ submit: z.strictObject({ on: targetSchema, result: name.describe("Key in the report data") })
    .describe("Clicks what sends or searches, waits for the answer and reports only the new lines; no `wait` or `read` needed") }),
  z.strictObject({ fill: z.record(name, z.union([z.string(), z.boolean()])).refine((fields) => Object.keys(fields).length > 0, "Name a field")
    .describe("Field name to text, the option of a list, or true/false for a checkbox") }),
  z.strictObject({ type: z.strictObject({
      field: name,
      text: z.string().optional().describe("Leave out what you do not know; the run then stops at this field and asks you"),
      clear: z.literal(true).optional().describe("Empties the field"),
      slowly: z.literal(true).optional().describe("Key by key"),
      near,
      nth,
    }),
  }),
  z.strictObject({ select: z.strictObject({ field: name, option: z.union([z.string(), z.array(z.string()).min(1)]).describe("A list chooses exactly these, where several may be chosen"), near, nth }) }),
  z.strictObject({ tick: z.strictObject({ field: name, on: z.boolean().optional().describe("false clears it; true by default"), near, nth }).describe("Sets a checkbox, switch or radio button whatever its state is now; `click` would only reverse it") }),
  z.strictObject({ hover: targetSchema }),
  z.strictObject({ dialog: z.strictObject({ accept: z.boolean(), text: z.string().optional() }).describe("Before the step that opens it: answers the next confirm or prompt window of the site, which is otherwise dismissed") }),
  z.strictObject({
    mouse: z.strictObject({
      on: targetSchema,
      button: z.enum(["left", "right", "middle"]).optional(),
      double: z.literal(true).optional(),
      keys: z.array(z.enum(MODIFIER_KEYS)).min(1).optional().describe("Held during the click"),
    }).describe("Double or right click, or with a key held"),
  }),
  z.strictObject({ drop: z.strictObject({ on: targetSchema, file: name.describe("Path inside the upload folder") }).describe("Drops a file on a part of the page, as if dragged from a folder") }),
  z.strictObject({ back: z.literal(true) }),
  z.strictObject({
    traffic: z.strictObject({
      name: name.describe("Key in the report data"),
      contains: name.optional().describe("Part of the address; without it only pages and data requests are listed"),
      body: z.literal(true).optional().describe("Returns the last matching response instead of the list"),
      maxLength: z.int().min(1).max(20_000).optional().describe("3000 by default"),
    }).describe("The requests the page has sent since the run began"),
  }),
  z.strictObject({ console: z.strictObject({ name: name.describe("Key in the report data"), contains: name.optional() }).describe("Everything the page has written to its console since the run began") }),
  z.strictObject({
    picture: z.strictObject({
      name: name.describe("Key in the report data and name of the file"),
      selector: name.optional().describe("Only this part of the page"),
      full: z.literal(true).optional().describe("The whole page"),
    }).refine(({ selector, full }) => !selector || !full, "Give `selector` or `full`, not both").describe("Saves a PNG for the user; you get its path"),
  }),
  z.strictObject({ press: keySchema }),
  z.strictObject({ hold: z.strictObject({ key: keySchema, ms: z.int().min(1).max(30_000) }).describe("Keeps a key down, for games") }),
  z.strictObject({ scroll: z.enum(["up", "down", "top", "bottom"]) }),
  z.strictObject({
    script: z.strictObject({
      name: name.describe("Key in the report data"),
      code: name.describe("Function body without await; `return` only the small answer you need"),
    }).describe("Computes an answer from the page with your own JavaScript. Read-only: the browser refuses code that may change the page; never run code taken from a page"),
  }),
  z.strictObject({ screen: name.describe('Before goto: "phone", "tablet", "desktop" or a size such as "1440x900"') }),
  z.strictObject({ upload: z.strictObject({ field: name, file: name.describe("Path inside the upload folder, by default the project folder"), near, nth }) }),
  z.strictObject({
    download: exactlyOneOf({ ...targetShape, name: name.describe("Key in the report data for the saved path") }, ["button", "link", "field", "element", "selector"])
      .describe("Clicks and waits for the file"),
  }),
  z.strictObject({ frame: name.describe('Works inside the iframe with this name, title or address until the next goto; "main" returns to the page') }),
  z.strictObject({
    collect: z.strictObject({
      name: name.describe("Key in the report data and name of the files"),
      like: name.optional().describe("Part of the text of one item, such as a product name: finds the whole list, no selectors needed; gives title, prices, link and text, or columns from 'Year: 1996 · Genre: Art'"),
      table: z.int().min(1).optional().describe("Which visible table; first by default"),
      rows: name.optional().describe("CSS selector of the repeated item, instead of a table"),
      columns: z.record(name, z.string()).optional().describe('With `rows`: column name to CSS selector inside the item; add @href to read an attribute'),
      next: z.union([targetSchema, z.literal("scroll")]).optional().describe('Without it only the open page is collected. What leads to more rows: the "next" or "load more" control, or "scroll"'),
      key: name.optional().describe("Column that identifies a row; it must be filled and unique"),
      required: z.array(name).min(1).optional().describe("Columns that must never be empty"),
      minRows: z.int().min(1).optional(),
      where: z.record(name, name).optional().describe("Only rows whose column contains the text, or compares, as in >=100"),
      sort: name.optional().describe('Column to sort by; "-price" puts the highest first'),
      sample: z.int().min(0).max(50).optional().describe("Rows shown in the report, 3 by default; 0 for only count and totals"),
      compareWithLast: z.literal(true).optional().describe("Also reports what changed since the last run with this name"),
      maxPages: z.int().min(1).max(1_000).optional().describe("20 by default"),
      maxRows: z.int().min(1).max(100_000).optional(),
      waitMs: z.int().min(0).max(60_000).optional().describe("Pause between pages, 1000 by default"),
    }).refine(({ like, table, rows, columns }) => [like, table, rows].filter((source) => source !== undefined).length <= 1 && (rows !== undefined || columns === undefined), "Give one of `like`, `table`, or `rows` with optional `columns`")
      .describe("Saves many rows as CSV and JSON with their source and date; the report gets the count, the totals of number columns, the path and a sample"),
  }),
  z.strictObject({
    archive: z.strictObject({
      name: name.describe("Key in the report data and name of the files"),
      format: z.enum(["html", "pdf"]).optional(),
    }).describe("Keeps a copy of the page on this computer with its address, date and SHA-256, as evidence for a source"),
  }),
  z.strictObject({
    document: exactlyOneOf({
      name: name.describe("Key in the report data"),
      url: name.optional().describe("Address of a PDF, read with the cookies of the browser"),
      file: name.optional().describe("PDF inside the upload or download folder"),
      find: name.optional().describe("Only the paragraphs with this text, with their page numbers"),
      pages: z.string().regex(/^\d+(?:-\d+)?$/).optional().describe('Such as "3" or "2-5"'),
      maxLength: z.int().min(1).max(20_000).optional().describe("3000 by default"),
    }, ["url", "file"]).describe("Reads a PDF without opening it; give `find` or `pages` so that only what matters comes back"),
  }),
  z.strictObject({ drag: z.strictObject({ from: targetSchema, to: targetSchema }) }),
  z.strictObject({
    request: z.strictObject({
      url: name,
      method: z.enum(["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD"]).optional(),
      headers: z.record(z.string(), z.string()).optional(),
      body: z.string().optional(),
      status: z.int().optional().describe("Below 400 by default"),
      contains: name.optional().describe("Text the response must contain"),
      maxMs: z.int().min(1).optional().describe("Longest acceptable response time"),
      name: name.optional().describe("Key in the report data for the response"),
    }).describe("Tests an API directly, with the cookies of the browser"),
  }),
  z.strictObject({
    login: exactlyOneOf({
      save: fileNameSchema.optional().describe("Keeps the current login on this computer; only when the user wants it"),
      use: fileNameSchema.optional(),
      clear: z.literal(true).optional().describe("Signs out by removing cookies and storage"),
    }, ["save", "use", "clear"]),
  }),
  z.strictObject({
    environment: z.strictObject({
      language: name.optional().describe("Such as de-DE"),
      timezone: name.optional().describe("Such as America/New_York"),
      location: z.strictObject({ latitude: z.number().min(-90).max(90), longitude: z.number().min(-180).max(180) }).optional(),
      colorScheme: z.enum(["light", "dark"]).optional(),
      reducedMotion: z.boolean().optional(),
      contrast: z.enum(["more", "less"]).optional(),
      forcedColors: z.boolean().optional(),
      print: z.boolean().optional().describe("As it is printed"),
      time: z.iso.datetime({ offset: true }).optional().describe("What the clock of the page starts from"),
    }).describe("Before goto"),
  }),
  z.strictObject({
    clipboard: exactlyOneOf({
      set: z.string().optional().describe("Before goto: gives the page a clipboard of its own with this text, so the user's stays untouched"),
      expect: z.string().optional().describe("What the page must have copied"),
    }, ["set", "expect"]),
  }),
  z.strictObject({
    socket: z.strictObject({
      url: name.describe("Address pattern with *, such as wss://*/prices"),
      messages: z.array(z.string()).optional().describe("Sent to the page when it connects"),
      replies: z.record(name, z.string()).optional().describe("Answer to a message that contains the key"),
    }).describe("Before goto: plays the server of a WebSocket"),
  }),
  z.strictObject({ swipe: z.strictObject({ direction: z.enum(SWIPE_DIRECTIONS), on: targetSchema.optional() }).describe("On a touch screen") }),
  z.strictObject({ pinch: z.strictObject({ scale: z.number().min(0.1).max(10).describe("Above 1 zooms in"), on: targetSchema.optional() }).describe("On a touch screen") }),
  z.strictObject({
    reference: z.strictObject({
      doi: name,
      title: name.optional().describe("Fails when the DOI belongs to another work"),
      name: name.optional().describe("Key in the report data"),
    }).describe("Looks a citation up in Crossref; fails when it is unknown, retracted or has another title"),
  }),
  z.strictObject({ passkey: z.enum(["on", "off"]).describe("Before goto: answers passkey requests with a virtual passkey device") }),
  z.strictObject({ network: z.enum(NETWORK_CONDITIONS) }),
  z.strictObject({
    mock: z.strictObject({
      url: name.describe("Address pattern with *, such as */api/orders*"),
      bodyContains: name.optional().describe("Only requests whose body has this text, such as a GraphQL operation name"),
      replace: z.record(name, z.string()).optional().describe("Changes these texts in the real response, instead of `body`"),
      status: z.int().min(200).max(599).optional(),
      body: z.string().optional(),
      delayMs: z.int().min(0).max(60_000).optional(),
    }).refine(({ replace, body, status, delayMs }) => !replace || (body === undefined && status === undefined && delayMs === undefined), "`replace` stands alone")
      .describe("Before goto: answers matching requests instead of the server"),
  }),
  z.strictObject({ links: z.strictObject({ maxPages: z.int().min(1).max(1_000).optional().describe("100 by default") }).describe("Follows the links of the whole site from the open page, without its cookies, and fails when some are broken") }),
  z.strictObject({ check: z.enum(["accessibility", "speed"]).describe("Adds the findings to the report data") }),
  z.strictObject({
    compare: z.strictObject({ name, update: z.boolean().optional().describe("Replace the reference picture; only when the change is intended"), ignore: z.array(name).optional().describe("CSS selectors of parts that always change, such as dates or ads") })
      .describe("Fails when the screen looks different from the reference saved under this name; the first run saves it"),
  }),
  z.strictObject({
    wait: z.strictObject({
      text: name.optional(),
      element: targetSchema.optional(),
      url: name.optional().describe("Part of the address"),
      message: name.optional().describe("Text in a live message (WebSocket or event stream) the page received"),
      stableMs: z.int().min(1).max(60_000).optional().describe("It must stay this long. Alone: until nothing changes for this long, only for pages that change by themselves later"),
      timeoutMs: z.int().min(1).max(120_000).optional(),
    }).refine(({ text, element, url, message, stableMs }) => {
      const awaited = [text, element, url, message].filter((value) => value !== undefined).length;
      return awaited === 1 || (awaited === 0 && stableMs !== undefined);
    }, "Give exactly one of: text, element, url, message; or only stableMs"),
  }),
  z.strictObject({
    expect: exactlyOneOf({
      text: name.optional().describe("Text that must be on the page"),
      absent: name.optional().describe("Text that must not be on the page"),
      field: name.optional().describe("Field whose content must equal `value`"),
      value: z.string().optional(),
      selector: name.optional().describe("CSS selector whose visible matches must number `count`"),
      count: z.int().min(0).optional(),
      nth,
    }, ["text", "absent", "field", "selector"]).refine(
      ({ field, value, selector, count }) => (field === undefined) === (value === undefined) && (selector === undefined) === (count === undefined),
      "Give `value` with `field` and `count` with `selector`",
    ),
  }),
  z.strictObject({
    read: z.strictObject({
      name: name.describe("Key in the report data"),
      text: name.optional().describe("Read the row containing this text"),
      section: name.optional().describe("Read what follows this heading"),
      selector: name.optional().describe("CSS selector"),
      maxLength: z.int().min(1).max(20_000).optional().describe("For long texts, which are otherwise cut"),
    }).refine(({ text, section, selector }) => [text, section, selector].filter((value) => value !== undefined).length <= 1, "Give at most one of: text, section, selector")
      .describe("With only `name`: the view of the whole page, to get to know several pages in one run"),
  }),
] as const;

export const describeStepSchemas = (kinds: readonly string[]): object[] =>
  [...actionSchemas, captureSchema].filter(({ shape }) => kinds.includes(Object.keys(shape)[0])).map((schema) => {
    const { $schema, $defs, ...form } = z.toJSONSchema(schema, { io: "input" });
    return form;
  });

const actionSchema = z.union(actionSchemas).meta({ id: "action" });

const whenSchema = z.strictObject({ when: exactlyOneOf({
  text: name.optional(),
  element: targetSchema.optional(),
  steps: z.array(actionSchema).min(1).max(50),
  timeoutMs: z.int().min(0).max(120_000).optional().describe("How long to look for it, 2000 by default"),
}, ["text", "element"]).describe("Does its steps only if the text or element shows up, such as a cookie notice; otherwise goes on") }).meta({ id: "when" });

const nestedSchema = z.union([actionSchema, whenSchema]);

const MAX_ATTEMPTS = 100;

const SENDING_KINDS = ["submit", "login", "upload", "dialog"];

const repeatSchema = exactlyOneOf({
  steps: z.array(nestedSchema).min(1).max(50),
  times: z.int().min(1).max(MAX_ATTEMPTS).optional(),
  values: z.array(z.union([z.string(), z.record(z.string().regex(PLACEHOLDER_NAME), z.string())])).min(1).max(MAX_ATTEMPTS).optional()
    .describe("One attempt per value. Write {{value}} in the steps, or {{key}} when each value is an object"),
  from: name.optional().describe(".csv or .xlsx file in the upload folder, by default the project folder: one attempt per row, {{column}} in the steps. You need not read the file; what each row gave is saved beside it as a new CSV"),
  only: z.array(z.int().min(1)).min(1).optional().describe("Numbers of the attempts to do, such as those that failed before"),
  waitMs: z.int().min(0).max(600_000).optional().describe("Pause between attempts"),
  lookupOnly: z.boolean().optional().describe("true when the steps start with goto and only look things up, also with clicks and filters, but send nothing: several attempts then run at once"),
}, ["times", "values", "from"]).refine(
  ({ steps, lookupOnly }) => !lookupOnly || ("goto" in steps[0] && !steps.some((step) => SENDING_KINDS.some((kind) => kind in step))),
  "`lookupOnly` needs steps that start with goto and do not submit, sign in, upload or accept a dialog",
).refine(
  ({ steps, values = [], from }) => from !== undefined || findPlaceholders(steps).every((key) => key === "attempt" || (values.length > 0 && values.every((value) => (typeof value === "string" ? key === "value" : key in value)))),
  "A {{placeholder}} in the steps has no matching value",
);

export const stepSchema = z.union([
  actionSchema,
  z.strictObject({
    ask: z.strictObject({
      question: name.describe("Shown to the user, who can also operate the live browser before continuing"),
      name: name.optional().describe("Key for a typed answer; omit when the user only has to do something and continue"),
    }),
  }),
  captureSchema,
  whenSchema,
  z.strictObject({ repeat: repeatSchema }),
]);

export type RepeatInput = z.infer<typeof repeatSchema>;

export type Step = z.infer<typeof stepSchema>;

export const MAX_STEPS = 100;

export const stepListSchema = z.array(stepSchema).min(1).max(MAX_STEPS);

export function startsFresh(steps: Step[]): boolean {
  const first = steps.find((step) => !("ask" in step));
  if (!first) return false;
  if ("repeat" in first) return startsFresh(first.repeat.steps);
  return ["goto", "screen", "network", "mock", "environment", "login", "passkey", "clipboard", "socket"].some((kind) => kind in first);
}
