type MainResponse = { status: number; headers: Record<string, string> };

const REFUSALS = [403, 405, 429, 503];
const WALL_HEADERS = ["cf-mitigated", "x-datadome"];
const WALL_TEXT = /just a moment|bir dakika lütfen|attention required|verify(?:ing)? (?:that )?you are (?:a )?human|not a (?:ro)?bot|bot olmadığ|robot olmadığ|güvenlik doğrulaması|unusual (?:traffic|activity)|olağandışı|captcha|automated (?:access|requests|queries)|errors\.edgesuite\.net|pardon our interruption/iu;

export class BotWall extends Error {
  constructor(status: number) {
    super(`The site refuses automated visits (HTTP ${status}). Do not try again or look for a way around it: use another source, or if the page offers a check, continue with an \`ask\` step so that the user passes it in the live browser`);
  }
}

export function isBotWall({ status, headers }: MainResponse, text: string): boolean {
  if (!REFUSALS.includes(status)) return false;
  return Object.keys(headers).some((name) => WALL_HEADERS.includes(name.toLowerCase())) || WALL_TEXT.test(text);
}
