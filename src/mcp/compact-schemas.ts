import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { compactSchema } from "./compact-schema.js";
import { RARE_OPTIONS, rareKindsOf, TOPIC_NAMES } from "./guide.js";

type JsonSchema = { anyOf?: JsonSchema[]; properties?: Record<string, JsonSchema>; items?: JsonSchema; definitions?: Record<string, JsonSchema>; [key: string]: unknown };
type ListedTool = { name: string; inputSchema: JsonSchema };

const RARE_RUN_OPTIONS = ["saved", "inputs", "saveAs", "reportAs", "record", "browsers"];
const PLACE_OPTIONS = ["near", "nth"];

const RARE_KINDS = TOPIC_NAMES.flatMap((name) => rareKindsOf(name));

function pointToGuide(schema: JsonSchema | undefined, pointer: JsonSchema[]): void {
  if (schema?.anyOf) schema.anyOf = [...schema.anyOf.filter(({ properties = {} }) => !RARE_KINDS.includes(Object.keys(properties)[0])), ...pointer];
}

const without = (properties: Record<string, JsonSchema>, names: string[]) => Object.fromEntries(Object.entries(properties).filter(([name]) => !names.includes(name)));

function shortenSteps(steps: JsonSchema[]): void {
  for (const { properties = {} } of steps) {
    const [[kind, form]] = Object.entries(properties);
    if (!form.properties) continue;
    form.properties = without(form.properties, RARE_OPTIONS.filter(({ step }) => step === kind).flatMap(({ names }) => names));
    PLACE_OPTIONS.forEach((name) => { delete form.properties![name]?.description; });
  }
}

function shortenRunTool(tools: ListedTool[]): void {
  const run = tools.find(({ name }) => name === "run")?.inputSchema;
  if (!run) return;
  run.properties = without(run.properties!, RARE_RUN_OPTIONS);
  shortenSteps(run.definitions?.action.anyOf ?? []);
  const topics = TOPIC_NAMES.filter((name) => rareKindsOf(name).length).map((name) => `${name}: ${rareKindsOf(name).join(", ")}`).join("; ");
  pointToGuide(run.definitions?.action, [{ type: "object", description: `More kinds of step; call \`guide\` with the topic for their form. ${topics}. It also has more options: lists for \`collect\`; testing for \`run\`, to keep and repeat jobs, use several browsers or write a test report` }]);
  pointToGuide(run.properties?.steps?.items, []);
}

export function announceCompactSchemas({ server }: McpServer): void {
  const register = server.setRequestHandler.bind(server) as (schema: unknown, handler: (...input: unknown[]) => unknown) => void;
  server.setRequestHandler = ((schema: unknown, handler: (...input: unknown[]) => unknown) =>
    register(schema, schema === ListToolsRequestSchema ? async (...input) => {
      const listed = compactSchema(await handler(...input)) as { tools: ListedTool[] };
      shortenRunTool(listed.tools);
      return listed;
    } : handler)) as typeof server.setRequestHandler;
}
