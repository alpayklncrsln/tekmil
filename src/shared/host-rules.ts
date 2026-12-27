export function isHostAllowed(url: string, allowedHosts: string[]): boolean {
  if (!allowedHosts.length || !URL.canParse(url)) return true;
  const { hostname } = new URL(url);
  return allowedHosts.some((host) => (host.startsWith("*.") ? hostname.endsWith(host.slice(1)) : hostname === host));
}

export function toResolverRules(allowedHosts: string[]): string {
  return ["MAP * ~NOTFOUND", ...allowedHosts.map((host) => `EXCLUDE ${host}`)].join(", ");
}
