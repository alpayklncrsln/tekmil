function isRedundant(key: string, value: unknown): boolean {
  return key === "$schema"
    || (key === "additionalProperties" && value === false)
    || (key === "minLength" && value === 1)
    || (["minimum", "maximum"].includes(key) && Math.abs(value as number) === Number.MAX_SAFE_INTEGER);
}

export function compactSchema<T>(schema: T): T {
  return JSON.parse(JSON.stringify(schema), (key, value) => (isRedundant(key, value) ? undefined : value));
}
