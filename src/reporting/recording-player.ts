import { maskSecrets } from "../shared/mask.js";
import type { Picture, Recording } from "../tasks/recording.js";
import { describeStep, type Language } from "../timeline/step-label.js";
import { escapeHtml, STATE_MARKS } from "./html-text.js";

type PlayerData = { images: string[]; frames: { image: number; state: string; mark: string; place: string; label: string }[] };

const TEXT = {
  tr: {
    title: "Adım adım kayıt", previous: "Önceki", next: "Sonraki", play: "Oynat", pause: "Duraklat", position: "Görüntü", script: "Kaydı izlemek için JavaScript gerekir.", empty: "Bu kayıtta görüntü yok.",
    step: "Adım", attempt: "deneme",
    omitted: { size: "boyut sınırı nedeniyle çıkarıldı", attempts: "tekrar sınırı nedeniyle alınmadı", capture: "sayfa yanıt vermediği için alınamadı" }, pictures: () => "görüntü",
  },
  en: {
    title: "Step-by-step recording", previous: "Previous", next: "Next", play: "Play", pause: "Pause", position: "Picture", script: "JavaScript is needed to watch the recording.", empty: "This recording has no pictures.",
    step: "Step", attempt: "attempt",
    omitted: { size: "left out because of the size limit", attempts: "not taken because of the repeat limit", capture: "not taken because the page did not respond" }, pictures: (count: number) => (count === 1 ? "picture" : "pictures"),
  },
};

export const PLAYER_STYLES = `
  .recording { margin: 0 16px 16px; padding: 12px; border: 1px solid var(--line); border-radius: 12px; background: var(--surface); }
  .recording h2 { margin: 0 0 10px; font-size: 14px; }
  .recording img { width: 100%; max-width: none; height: min(62vh, 560px); margin: 0; background: var(--raised); object-fit: contain; }
  .recording figcaption { min-height: 42px; margin: 10px 0; overflow-wrap: anywhere; }
  .recording figcaption small { display: block; color: var(--muted); }
  .recording nav { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
  .recording input { flex: 1; min-width: 120px; accent-color: var(--done); }
  .recording output { color: var(--muted); font-variant-numeric: tabular-nums; }
  .recording p { margin: 10px 0 0; color: var(--muted); font-size: 13px; }
`;

function collectPlayerData(pictures: Picture[], language: Language): PlayerData {
  const text = TEXT[language];
  const images = [...new Set(pictures.map(({ image }) => image))];
  const frames = pictures.map(({ step, index, attempt, state, image }) => ({
    image: images.indexOf(image),
    state,
    mark: STATE_MARKS[state],
    place: `${text.step} ${index + 1}${attempt ? ` · ${text.attempt} ${attempt}` : ""}`,
    label: maskSecrets(describeStep(step, language)),
  }));
  return { images, frames };
}

const escapeJson = (data: object) => JSON.stringify(data).replace(/</g, "\\u003c");

function renderPlayer(pictures: Picture[], language: Language): string {
  const text = TEXT[language];
  return `<img alt=""><figcaption aria-live="polite"></figcaption>`
    + `<nav><button type="button" data-move="-1">${text.previous}</button><button type="button" data-play="${text.play}" data-pause="${text.pause}">${text.play}</button><button type="button" data-move="1">${text.next}</button>`
    + `<input type="range" min="0" max="${pictures.length - 1}" value="0" aria-label="${text.position}"><output></output></nav>`
    + `<noscript><p>${text.script}</p></noscript><script type="application/json">${escapeJson(collectPlayerData(pictures, language))}</script>`;
}

export function renderRecording({ pictures, omitted }: Recording, language: Language): string {
  const text = TEXT[language];
  const notes = (["size", "attempts", "capture"] as const)
    .filter((reason) => omitted[reason])
    .map((reason) => `${omitted[reason]} ${text.pictures(omitted[reason])} ${text.omitted[reason]}.`);
  return `<figure class="recording"><h2>${text.title}</h2>${pictures.length ? renderPlayer(pictures, language) : `<p>${text.empty}</p>`}`
    + `${notes.length ? `<p>${escapeHtml(notes.join(" "))}</p>` : ""}</figure>`;
}

function startPlayers(): void {
  const FRAME_MS = 1_200;
  document.querySelectorAll<HTMLElement>(".recording:has(nav)").forEach((player) => {
    const find = <T extends HTMLElement>(selector: string) => player.querySelector<T>(selector)!;
    const { images, frames } = JSON.parse(find("script").textContent!) as PlayerData;
    const picture = find<HTMLImageElement>("img");
    const caption = find("figcaption");
    const play = find<HTMLButtonElement>("[data-play]");
    const slider = find<HTMLInputElement>("input");
    const moves = [...player.querySelectorAll<HTMLButtonElement>("[data-move]")];
    let current = 0;
    let timer: ReturnType<typeof setInterval> | undefined;

    const create = (tag: string, text: string, className = "") => Object.assign(document.createElement(tag), { textContent: text, className });
    const show = (index: number) => {
      current = index;
      const { image, state, mark, place, label } = frames[index];
      picture.src = `data:image/jpeg;base64,${images[image]}`;
      picture.alt = label;
      const title = create("span", "", state);
      title.append(create("b", mark), ` ${label}`);
      caption.replaceChildren(title, create("small", place));
      slider.value = String(index);
      find("output").textContent = `${index + 1} / ${frames.length}`;
      moves.forEach((button) => { button.disabled = !frames[index + Number(button.dataset.move)]; });
    };
    const pause = () => {
      clearInterval(timer);
      timer = undefined;
      play.textContent = play.dataset.play!;
    };
    const advance = () => {
      if (current < frames.length - 1) show(current + 1);
      if (current === frames.length - 1) pause();
    };

    play.addEventListener("click", () => {
      if (timer) return pause();
      if (frames.length < 2) return;
      if (current === frames.length - 1) show(0);
      timer = setInterval(advance, FRAME_MS);
      play.textContent = play.dataset.pause!;
    });
    moves.forEach((button) => button.addEventListener("click", () => {
      pause();
      show(current + Number(button.dataset.move));
    }));
    slider.addEventListener("input", () => {
      pause();
      show(Number(slider.value));
    });
    show(0);
  });
}

export const PLAYER_SCRIPT = `<script>(${startPlayers})()</script>`;
