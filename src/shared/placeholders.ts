const NAME = "[\\p{L}\\p{N}_][\\p{L}\\p{N}_ .-]*?";
const PLACEHOLDER = new RegExp(`\\{\\{\\s*(${NAME})\\s*\\}\\}`, "gu");

export const PLACEHOLDER_NAME = new RegExp(`^${NAME}$`, "u");

export function findPlaceholders(content: unknown): string[] {
  return [...new Set([...JSON.stringify(content).matchAll(PLACEHOLDER)].map(([, name]) => name))];
}

export function fillPlaceholders<T>(content: T, values: Record<string, string>): T {
  return JSON.parse(JSON.stringify(content), (_key, part) =>
    typeof part === "string" ? part.replace(PLACEHOLDER, (placeholder, name) => (Object.hasOwn(values, name) ? values[name] : placeholder)) : part);
}
