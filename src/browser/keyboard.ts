const KEY_CODES = {
  Backspace: 8,
  Tab: 9,
  Enter: 13,
  Escape: 27,
  Space: 32,
  PageUp: 33,
  PageDown: 34,
  End: 35,
  Home: 36,
  ArrowLeft: 37,
  ArrowUp: 38,
  ArrowRight: 39,
  ArrowDown: 40,
  Delete: 46,
} as const;

const MODIFIERS = { Alt: 1, Control: 2, Meta: 4, Shift: 8 } as const;
const COMBINATION = /^((?:(?:Alt|Control|Meta|Shift)\+)*)(.+)$/;
const FUNCTION_KEY = /^F([1-9]|1[0-2])$/;
const FIRST_FUNCTION_CODE = 111;

export type NamedKey = keyof typeof KEY_CODES;
export type KeyStroke = { key: string; code: string; windowsVirtualKeyCode: number; modifiers: number; text?: string };

export const NAMED_KEYS = Object.keys(KEY_CODES) as [NamedKey, ...NamedKey[]];

function describeKey(name: string): Omit<KeyStroke, "modifiers"> | undefined {
  if (name === "Space") return { key: " ", code: name, windowsVirtualKeyCode: KEY_CODES.Space, text: " " };
  if (name === "Enter") return { key: name, code: name, windowsVirtualKeyCode: KEY_CODES.Enter, text: "\r" };
  if (Object.hasOwn(KEY_CODES, name)) return { key: name, code: name, windowsVirtualKeyCode: KEY_CODES[name as NamedKey] };
  const [, number] = FUNCTION_KEY.exec(name) ?? [];
  if (number) return { key: name, code: name, windowsVirtualKeyCode: FIRST_FUNCTION_CODE + Number(number) };
  if (/^[a-z]$/i.test(name)) return { key: name, code: `Key${name.toUpperCase()}`, windowsVirtualKeyCode: name.toUpperCase().charCodeAt(0), text: name };
  if (/^\d$/.test(name)) return { key: name, code: `Digit${name}`, windowsVirtualKeyCode: name.charCodeAt(0), text: name };
  return [...name].length === 1 ? { key: name, code: "", windowsVirtualKeyCode: 0, text: name } : undefined;
}

export function parseKeyStroke(combination: string): KeyStroke | undefined {
  const [, prefix = "", name = ""] = COMBINATION.exec(combination) ?? [];
  const held = prefix.split("+").filter(Boolean) as (keyof typeof MODIFIERS)[];
  const described = describeKey(name);
  if (!described) return undefined;
  const { text, ...stroke } = described;
  const isLetter = /^[a-z]$/i.test(name);
  const isShifted = held.includes("Shift");
  const key = isLetter && prefix ? (isShifted ? name.toUpperCase() : name.toLowerCase()) : stroke.key;
  const isCommand = held.some((modifier) => modifier !== "Shift");
  return {
    ...stroke,
    key,
    modifiers: held.reduce((sum, modifier) => sum | MODIFIERS[modifier], 0),
    ...(text !== undefined && !isCommand && { text: isLetter ? key : text }),
  };
}
