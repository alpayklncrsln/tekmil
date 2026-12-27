const HIDDEN = "[hidden]";
const SECRET_NAME = "[\\w-]*(?:password|passwd|parola|secret|token|api[_-]?key|authorization|cookie|session[_-]?id)[\\w-]*";

const PATTERNS: [RegExp, string][] = [
  [/\beyJ[\w-]+\.[\w-]+\.[\w-]*/g, HIDDEN],
  [/\b(Bearer|Basic)\s+[\w.~+/=-]{6,}/gi, `$1 ${HIDDEN}`],
  [/\b(?:sk|pk|rk|gh[opsu]|github_pat|xox[abprs]|AKIA|AIza)[-_]?[\w-]{12,}/g, HIDDEN],
  [new RegExp(`(["']?${SECRET_NAME}["']?\\s*[:=]\\s*)("[^"]*"|'[^']*'|(?!\\[hidden\\]|(?:Bearer|Basic)\\s)[^\\s,;&}\\])]+)`, "gi"), `$1${HIDDEN}`],
];

const SECRET_PARAMETER = new RegExp(`^${SECRET_NAME}$`, "i");

export const SECRET_FIELD_PATTERN = "passw|parola|şifre|sifre|secret|token|api[ _-]?key|card ?(?:number|no)|kart (?:no|numaras)|güvenlik kodu|security code|(?:^|[^a-z])(?:pin|cvv?|cvc2?|otp)(?:[^a-z]|$)";

const SECRET_FIELD = new RegExp(SECRET_FIELD_PATTERN, "i");
const SECRET_VALUE = new RegExp(`(["']?(${SECRET_NAME})["']?\\s*[:=]\\s*["']?)([^"'\\s&,;{}]+)`, "gi");
const SECRET_LOGIN = /^(https?:\/\/[^/?#:@]*:)([^/?#@{}]+)(?=@)/i;

export const isSecretName = (name: string): boolean => SECRET_FIELD.test(name.toLocaleLowerCase("tr")) || SECRET_FIELD.test(name) || SECRET_PARAMETER.test(name);

export function hideSecretValues(text: string, hide: (name: string, value: string) => string): string {
  return text
    .replace(SECRET_LOGIN, (_, start, value) => start + hide("password", value))
    .replace(SECRET_VALUE, (_, start, name, value) => start + hide(name, value));
}

export function removeSecretParameters(address: string): string {
  const url = new URL(address);
  const isSecret = ([name, value]: [string, string]) => SECRET_PARAMETER.test(name) || maskSecrets(value) !== value;
  [...url.searchParams].filter(isSecret).forEach(([name]) => url.searchParams.delete(name));
  if (maskSecrets(url.hash) !== url.hash) url.hash = "";
  url.username = "";
  url.password = "";
  return url.href;
}

export function maskSecrets(text: string): string {
  return PATTERNS.reduce((masked, [pattern, replacement]) => masked.replace(pattern, replacement), text);
}
