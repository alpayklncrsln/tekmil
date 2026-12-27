type RemoteValue = { type: string; value?: any; sharedId?: string };

const SPECIAL_NUMBERS = ["NaN", "-0", "Infinity", "-Infinity"];
const toKey = (key: string | RemoteValue): string => (typeof key === "string" ? key : String(toPlainValue(key)));

export function toPlainValue({ type, value }: RemoteValue): any {
  if (type === "undefined") return undefined;
  if (type === "null") return null;
  if (type === "number") return SPECIAL_NUMBERS.includes(value) ? Number(value) : value;
  if (type === "bigint") return BigInt(value);
  if (type === "array" || type === "nodelist" || type === "htmlcollection") return (value ?? []).map((entry: RemoteValue) => toPlainValue(entry) ?? null);
  if (type === "object") {
    const entries = (value ?? []).map(([key, entry]: [string | RemoteValue, RemoteValue]) => [toKey(key), toPlainValue(entry)]);
    return Object.fromEntries(entries.filter(([, entry]: [string, unknown]) => entry !== undefined));
  }
  return ["string", "boolean", "date"].includes(type) ? value : {};
}

const describe = (remote: RemoteValue): string => {
  const plain = toPlainValue(remote);
  return typeof plain === "object" && plain !== null ? remote.type : String(plain);
};

function toPreview({ type, value }: RemoteValue): object | undefined {
  if (!Array.isArray(value)) return undefined;
  if (type === "array") return { subtype: "array", properties: value.map((entry: RemoteValue, index) => ({ name: String(index), value: describe(entry) })) };
  if (type === "object") return { properties: value.map(([key, entry]: [string | RemoteValue, RemoteValue]) => ({ name: toKey(key), value: describe(entry) })) };
  return undefined;
}

export function toRemoteObject(remote: RemoteValue): object {
  const { type, value } = remote;
  if (["string", "boolean", "undefined"].includes(type)) return { type, value };
  if (type === "null") return { type: "object", subtype: "null", value: null };
  if (type === "number") return SPECIAL_NUMBERS.includes(value) ? { type, unserializableValue: value } : { type, value };
  if (type === "bigint") return { type, unserializableValue: `${value}n` };
  return { type: "object", subtype: type, description: type, preview: toPreview(remote) };
}

export function toStackTrace(stackTrace?: { callFrames: object[] }): object | undefined {
  return stackTrace && { callFrames: stackTrace.callFrames };
}
