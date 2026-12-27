import type { Step } from "../../src/tasks/steps.js";
import { products } from "./pattern-pages.js";
import { codeOf } from "./pattern-site.js";

export type Job = { name: string; steps(address: (path: string) => string): Step[]; answer: RegExp; submission?: object };

const total = products.reduce((sum, { price }) => sum + price, 0);
const codeFor = (submission: object) => new RegExp(String(codeOf(JSON.stringify(submission))));
const submit = (button: string): Step => ({ submit: { on: { button }, result: "out" } });

const sending = (name: string, path: string, submission: object, steps: Step[]): Job =>
  ({ name, submission, answer: codeFor(submission), steps: (address) => [{ goto: address(path) }, ...steps] });

const reading = (name: string, path: string, answer: RegExp, steps: Step[]): Job =>
  ({ name, answer, steps: (address) => [{ goto: address(path) }, ...steps] });

export const JOBS: Job[] = [
  reading("numbered pages", "/paged", new RegExp(`24 rows from 3 pages[\\s\\S]*totals: Fiyat ${total} TL`), [{ collect: { name: "out", table: 1, next: { button: "2" } } }]),
  reading("endless scrolling", "/scrolling", /24 rows/, [{ collect: { name: "out", rows: "article", columns: { name: "h3", price: "p" }, next: "scroll" } }]),
  reading("load more", "/load-more", new RegExp(`24 rows[\\s\\S]*totals: Fiyat ${total} TL`), [{ collect: { name: "out", table: 1, next: { button: "Daha fazla göster" } } }]),
  sending("late cookie notice", "/banner", { mail: "deniz@example.com" }, [{ when: { element: { button: "Yalnızca gerekli" }, steps: [{ click: { button: "Yalnızca gerekli" } }] } }, { type: { field: "E-posta", text: "deniz@example.com" } }, submit("Kaydol")]),
  sending("confirm window of the browser", "/confirm", { action: "cancel" }, [{ dialog: { accept: true } }, submit("Üyeliği iptal et")]),
  sending("confirm window of the site", "/modal", { action: "publish" }, [{ click: { button: "Yayınla" } }, submit("Evet, yayınla")]),
  sending("nameless colour marks", "/marks", { colour: "turuncu", words: "Günaydın" }, [{ click: { button: "turuncu" } }, { type: { field: "Yazı", text: "Günaydın" } }, submit("Sipariş ver")]),
  sending("dependent lists", "/dependent", { city: "Bursa", district: "Osmangazi" }, [{ select: { field: "İl", option: "Bursa" } }, { select: { field: "İlçe", option: "Osmangazi" } }, submit("Kaydet")]),
  sending("rows redrawn all the time", "/redrawn", { buy: "Ceviz" }, [{ click: { button: "Al", near: "Ceviz" } }, { wait: { text: "İşlem kodu" } }, { read: { name: "out", selector: "#result" } }]),
  reading("late suggestions", "/suggest", new RegExp(`Ürün 17 fiyatı ${products[16].price} TL`), [{ type: { field: "Ürün ara", text: "Ürün 17", slowly: true } }, { click: { element: "Ürün 17" } }, { read: { name: "out", selector: "#chosen" } }]),
  sending("refused and corrected form", "/refusing", { name: "Deniz", phone: "5550102030" }, [{ fill: { Ad: "Deniz", Telefon: "0555 010 20 30" } }, { submit: { on: { button: "Başvur" }, result: "refusal" } }, { type: { field: "Telefon", text: "5550102030", clear: true } }, submit("Başvur")]),
  reading("frame out of sight", "/framed", /384 km/, [{ click: { button: "Sayfa sonu" } }, { frame: "Tarife tablosu" }, { click: { button: "Mesafeler" } }, { read: { name: "out", selector: "#content" } }]),
];
