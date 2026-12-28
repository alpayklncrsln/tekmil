import type { Controls } from "./controls.js";
import type { Dom } from "./dom.js";
import type { ExtractRequest, Row } from "./page-api.js";

export function createExtractor({ collapse, normalize, textOf, isVisible, PRICE }: Dom, { kindOf, nameOf, isDisabled }: Controls) {
  const TEXT_COLUMN = "text";
  const MIN_REPEATS = 3;
  const SPLIT_LEVELS = 3;
  const MAX_SUGGESTED = 6;
  const MAX_PARTS = 12;
  const PART_LENGTH = 30;
  const TABLE_COLUMNS = 3;
  const MAX_TABLES = 3;
  const SHOWN_OF_ALL = /(\d[\d.,]*)\s*(?:-|–|to|ile)\s*(\d[\d.,]*)\s*(?:of|\/)\s*(\d[\d.,]*)/i;
  const OF_ALL_SHOWN = /(\d[\d.,]*)\s*(?:kayıttan|kayıt içinden|sonuçtan|üründen)\s*(\d[\d.,]*)\s*(?:-|–|ile)\s*(\d[\d.,]*)/i;
  const NEXT_NAME = /^(?:next(?: page)?|sonraki(?: sayfa)?|ileri|older|[›»>→])(?:\s*[›»>→])?$/i;

  function readCell(row: Element, source: string): string | null {
    const [, selector, attribute] = /^(.*?)(?:@([\w-]+))?$/.exec(source)!;
    const element = selector.trim() ? row.querySelector(selector) ?? (row.matches(selector) ? row : null) : row;
    if (!element) return null;
    if (!attribute) return collapse(textOf(element));
    const value = element.getAttribute(attribute);
    return ["href", "src"].includes(attribute) && value ? new URL(value, document.baseURI).href : value;
  }

  function nameColumns(cells: Element[]): string[] {
    const names: string[] = [];
    for (const [index, cell] of cells.entries()) {
      const name = collapse(textOf(cell)) || `column ${index + 1}`;
      const repeats = names.filter((known) => known === name || known.startsWith(`${name} (`)).length;
      names.push(repeats ? `${name} (${repeats + 1})` : name);
    }
    return names;
  }

  const visibleTables = () => [...document.querySelectorAll("table")].filter(isVisible);

  function readTable(position: number): Row[] | null {
    const table = visibleTables()[position - 1];
    if (!table) return null;
    const rows = [...table.rows].filter(isVisible);
    const header = rows.findIndex((row) => [...row.cells].every(({ localName }) => localName === "th"));
    const width = Math.max(0, ...rows.map(({ cells }) => cells.length));
    const names = header < 0 ? Array.from({ length: width }, (_, index) => `column ${index + 1}`) : nameColumns([...rows[header].cells]);
    return rows.slice(header + 1).filter(({ cells }) => cells.length > 0)
      .map(({ cells }) => Object.fromEntries([...cells].map((cell, index) => [names[index] ?? `column ${index + 1}`, collapse(textOf(cell))])));
  }

  function describeOtherTables(chosen: number): string | null {
    const others = visibleTables().flatMap((_, index) => (index + 1 === chosen ? [] : [{ position: index + 1, rows: readTable(index + 1) ?? [] }])).filter(({ rows }) => rows.length > 0);
    if (!others.length) return null;
    const shown = others.sort((first, second) => second.rows.length - first.rows.length).slice(0, MAX_TABLES).map(({ position, rows }) => {
      const hasNames = Object.keys(rows[0]).some((name) => !/^column \d+$/.test(name));
      const start = (hasNames ? Object.keys(rows[0]) : Object.values(rows[0])).slice(0, TABLE_COLUMNS).map((text) => (text ?? "").slice(0, PART_LENGTH));
      return `table ${position} "${start.join(" | ")}" ×${rows.length}`;
    });
    const left = others.length - shown.length;
    return `this is table ${chosen}; the page also has ${shown.join(", ")}${left ? ` and ${left} more` : ""}`;
  }

  function findSimilar(element: Element): Element[] {
    const siblings = [...(element.parentElement?.children ?? [])].filter(({ localName }) => localName === element.localName);
    const isAlike = ({ classList }: Element) => (element.classList.length ? [...classList].some((name) => element.classList.contains(name)) : classList.length === 0);
    return siblings.filter((sibling) => isAlike(sibling) && isVisible(sibling));
  }

  function joinSplitList(items: Element[]): Element[] {
    const [first] = items;
    if (!first.classList.length) return items;
    const signature = (element: Element) => `${element.localName} ${[...element.classList].filter((name) => items.every(({ classList }) => classList.contains(name))).sort().join(" ")}`;
    const wanted = signature(first);
    let area = first.parentElement;
    for (let level = 0; level < SPLIT_LEVELS && area && !area.parentElement?.matches("body, main"); level++) area = area.parentElement;
    if (!area) return items;
    const alike = [...area.querySelectorAll(first.localName)].filter((element) => signature(element) === wanted && isVisible(element));
    const outermost = alike.filter((element) => !alike.some((other) => other !== element && other.contains(element)));
    return items.every((item) => outermost.includes(item)) ? outermost : items;
  }

  function findRepeated(example: string): Element[] {
    const wanted = normalize(example);
    const holders = [...document.body.querySelectorAll("*")].filter((element) => isVisible(element) && normalize(textOf(element)).includes(wanted));
    const smallest = holders.filter((element) => !holders.some((other) => other !== element && element.contains(other)));
    let best: Element[] = [];
    for (const start of smallest) {
      for (let element: Element | null = start; element && element !== document.body; element = element.parentElement) {
        const similar = findSimilar(element);
        if (similar.length > best.length) best = similar;
      }
    }
    return best.length >= MIN_REPEATS ? joinSplitList(best) : [];
  }

  function listPattern(like: string): string | null {
    const items = findRepeated(like);
    if (!items.length) return null;
    const classesOf = (element: Element, among: Element[]) => [...element.classList].filter((name) => among.every(({ classList }) => classList.contains(name))).map((name) => `.${CSS.escape(name)}`).join("");
    let area = items[0].parentElement;
    const own = items[0].localName + classesOf(items[0], items);
    let pattern = own;
    while (pattern === items[0].localName || !pattern.includes(".") && !pattern.includes("#")) {
      if (!area || area === document.body) break;
      pattern = `${area.localName}${area.id ? `#${CSS.escape(area.id)}` : classesOf(area, [area])} > ${pattern}`;
      area = area.parentElement;
    }
    const found = [...document.querySelectorAll(pattern)].filter(isVisible);
    return found.length === items.length && found.every((element) => items.includes(element)) ? pattern : null;
  }

  function describeItem(item: Element): Row {
    const text = collapse(textOf(item));
    const links = [...item.querySelectorAll<HTMLAnchorElement>("a[href]")].filter(isVisible);
    const names = [...item.querySelectorAll("h1, h2, h3, h4, h5, h6"), ...links].filter(isVisible).map((element) => collapse(textOf(element)));
    const title = names.reduce((longest, name) => (name.length > longest.length ? name : longest), "") || null;
    const main = links.find((link) => collapse(textOf(link)) === title) ?? links[0];
    return { title, prices: text.match(PRICE)?.join(" | ") ?? null, link: main?.href ?? null, text };
  }

  function extractRows({ like, pattern, table, rows, columns = { [TEXT_COLUMN]: "" } }: ExtractRequest): Row[] | null {
    const known = pattern ? [...document.querySelectorAll(pattern)].filter(isVisible) : [];
    if (known.length) return known.map(describeItem);
    if (like !== undefined) return findRepeated(like).map(describeItem);
    if (rows === undefined) return readTable(table ?? 1);
    return [...document.querySelectorAll(rows)].filter(isVisible)
      .map((row) => Object.fromEntries(Object.entries(columns).map(([name, source]) => [name, readCell(row, source)])));
  }

  const signatureOf = (element: Element) => element.localName + [...element.classList].slice(0, 2).map((name) => `.${CSS.escape(name)}`).join("");

  function suggestRows(): string[] {
    const groups = Map.groupBy([...document.body.querySelectorAll("[class],li,tr,article")].filter((element) => isVisible(element) && collapse(textOf(element)) !== ""), signatureOf);
    return [...groups]
      .filter(([, elements]) => elements.length > 1)
      .map(([signature, elements]) => ({ signature, count: elements.length, length: elements.reduce((sum, element) => sum + textOf(element).length, 0) }))
      .sort((first, second) => second.length - first.length)
      .slice(0, MAX_SUGGESTED)
      .map(({ signature, count }) => `${signature} ×${count}`);
  }

  function describeParts(rows: string): string {
    const row = [...document.querySelectorAll(rows)].find(isVisible);
    const parts = new Map([...(row?.querySelectorAll("*") ?? [])].filter((element) => isVisible(element) && collapse(textOf(element)) !== "")
      .map((element) => [signatureOf(element), collapse(textOf(element)).slice(0, PART_LENGTH)]));
    return [...parts].slice(0, MAX_PARTS).map(([signature, text]) => `${signature} "${text}"`).join(", ");
  }

  function findRest(): string | null {
    const text = collapse(textOf(document.body));
    const toNumber = (digits: string) => Number(digits.replace(/[.,]/g, ""));
    const usual = SHOWN_OF_ALL.exec(text);
    const turkish = OF_ALL_SHOWN.exec(text);
    const [from, to, all] = (usual ? usual.slice(1) : turkish ? [turkish[2], turkish[3], turkish[1]] : []).map(toNumber);
    if (!(from <= to && to < all)) return null;
    const next = [...document.querySelectorAll("a,button,[role=button]")].find((element) => {
      const kind = kindOf(element);
      return kind && isVisible(element) && !isDisabled(element) && NEXT_NAME.test(nameOf(element));
    });
    return `it shows ${from}–${to} of ${all}${next ? `; add "next": ${JSON.stringify({ [kindOf(next)!]: nameOf(next) })} to collect the rest` : ""}`;
  }

  return { listPattern, extractRows: (request: ExtractRequest) => extractRows(request)?.map((row) => Object.entries(row)) ?? null, describeOtherTables, suggestRows, describeParts, findRest };
}
