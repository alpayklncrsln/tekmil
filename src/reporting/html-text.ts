import type { StepState } from "../tasks/run-control.js";

export const STATE_MARKS: Record<StepState, string> = { done: "✓", failed: "✕", blocked: "–", waiting: "·", active: "·" };

export const escapeHtml = (text: string) => text.replace(/[<>&"']/g, (character) => `&#${character.charCodeAt(0)};`);
