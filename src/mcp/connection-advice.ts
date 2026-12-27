import type { Settings } from "../config/settings.js";

const SEPARATE_COOKIES = "each with its own cookies";
const SHARED_COOKIES = "in tabs that all share the user's own sign-in";

const CONNECTED_ADVICE = " You are connected to the user's own browser and act as the signed-in user: whatever you send, buy, change or delete is real. Ask the user before any step they did not clearly request. "
  + "`login`, `download` and the language, timezone and location of `environment` are refused, because they reach the whole profile.";

export const adviseOnConnection = ({ browser }: Settings): string => (browser.connect ? CONNECTED_ADVICE : "");

export const describeSessions = ({ browser }: Settings): string =>
  `Independent jobs with different session names run at the same time, ${browser.connect ? SHARED_COOKIES : SEPARATE_COOKIES}; omit for the usual session`;
