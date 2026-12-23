/**
 * 🧩 Micro-parseur HTML (parse5) — API minimale compatible avec les usages
 * de `skin-actions.ts` (`load` → `$(selector).find/text/attr/closest/prev/next/first/last/each`).
 * Remplace `cheerio` côté production pour garder la porte de sécurité sans
 * dépendance HTML vulnérable ; aucun réseau, aucun état.
 */

import { parse } from "parse5";

type P5Attr = { name: string; value: string };
type P5Node = {
  nodeName: string;
  tagName?: string;
  attrs?: P5Attr[];
  childNodes?: P5Node[];
  value?: string;
  parentNode?: P5Node | null;
};
type P5Element = P5Node & { tagName: string; attrs: P5Attr[] };

function isElement(node: P5Node | null | undefined): node is P5Element {
  return !!node && typeof node.tagName === "string";
}

function attrOf(node: P5Node, name: string): string | undefined {
  if (!isElement(node)) return undefined;
  return node.attrs.find((attr) => attr.name === name)?.value;
}

function textOf(node: P5Node | null | undefined): string {
  if (!node) return "";
  if (node.nodeName === "#text") return node.value ?? "";
  return (node.childNodes ?? []).map((child) => textOf(child)).join("");
}

function elementChildren(node: P5Node): P5Node[] {
  return (node.childNodes ?? []).filter(isElement);
}

function splitOutside(value: string, separator: string): string[] {
  const out: string[] = [];
  let current = "";
  let bracket = 0;
  let paren = 0;
  let quote: string | null = null;
  for (let i = 0; i < value.length; i += 1) {
    const char = value[i];
    if (quote) {
      current += char;
      if (char === quote) quote = null;
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      current += char;
      continue;
    }
    if (char === "[") bracket += 1;
    if (char === "]") bracket = Math.max(0, bracket - 1);
    if (char === "(") paren += 1;
    if (char === ")") paren = Math.max(0, paren - 1);
    if (char === separator && bracket === 0 && paren === 0) {
      out.push(current);
      current = "";
      continue;
    }
    current += char;
  }
  out.push(current);
  return out;
}

function matchesSimple(node: P5Element, simple: string): boolean {
  let rest = simple.trim();
  if (!rest) return true;
  const tagMatch = rest.match(/^[a-zA-Z][a-zA-Z0-9-]*/);
  if (tagMatch) {
    if (node.tagName.toLowerCase() !== tagMatch[0].toLowerCase()) return false;
    rest = rest.slice(tagMatch[0].length);
  }
  while (rest.length > 0) {
    if (rest.startsWith("#")) {
      const match = rest.match(/^#([\w-]+)/);
      if (!match) return false;
      if (attrOf(node, "id") !== match[1]) return false;
      rest = rest.slice(match[0].length);
      continue;
    }
    if (rest.startsWith(".")) {
      const match = rest.match(/^\.([\w-]+)/);
      if (!match) return false;
      const classes = (attrOf(node, "class") ?? "").split(/\s+/).filter(Boolean);
      if (!classes.includes(match[1])) return false;
      rest = rest.slice(match[0].length);
      continue;
    }
    if (rest.startsWith("[")) {
      const match = rest.match(/^\[([^\]\s~|^$*!=]+)\s*(\*?=)\s*(?:"([^"]*)"|'([^']*)'|([^\]]*))?\]/);
      if (!match) return false;
      const name = match[1];
      const op = match[2];
      const expected = match[3] ?? match[4] ?? match[5] ?? "";
      const actual = attrOf(node, name);
      if (op === "*=") {
        if (actual == null || !actual.includes(expected)) return false;
      } else if (actual !== expected) {
        return false;
      }
      rest = rest.slice(match[0].length);
      continue;
    }
    const contains = rest.match(/^:contains\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*))\s*\)/);
    if (contains) {
      const needle = contains[1] ?? contains[2] ?? contains[3] ?? "";
      if (!textOf(node).includes(needle)) return false;
      rest = rest.slice(contains[0].length);
      continue;
    }
    if (rest.startsWith(":")) {
      const pseudo = rest.match(/^:[\w-]+/);
      if (!pseudo) return false;
      rest = rest.slice(pseudo[0].length);
      continue;
    }
    return false;
  }
  return true;
}

function matchesSelector(node: P5Element, selector: string): boolean {
  for (const group of splitOutside(selector, ",")) {
    const parts = splitOutside(group.trim(), " ").map((p) => p.trim()).filter(Boolean);
    if (parts.length === 0) continue;
    if (!matchesSimple(node, parts[parts.length - 1])) continue;
    let current: P5Node | null | undefined = node.parentNode;
    let matched = true;
    for (let i = parts.length - 2; i >= 0; i -= 1) {
      while (current && !(isElement(current) && matchesSimple(current, parts[i]))) {
        current = current.parentNode;
      }
      if (!current) {
        matched = false;
        break;
      }
      current = current.parentNode;
    }
    if (matched) return true;
  }
  return false;
}

function queryAll(root: P5Node, selector: string, includeRoot = false): P5Element[] {
  const out: P5Element[] = [];
  const visit = (node: P5Node) => {
    if (isElement(node) && matchesSelector(node, selector)) out.push(node);
    for (const child of node.childNodes ?? []) visit(child);
  };
  if (includeRoot && isElement(root) && matchesSelector(root, selector)) out.push(root);
  for (const child of root.childNodes ?? []) visit(child);
  return out;
}

class HtmlCollection {
  private readonly nodes: P5Node[];

  constructor(nodes: P5Node[]) {
    this.nodes = nodes;
  }

  get length(): number {
    return this.nodes.length;
  }

  each(callback: (index: number, element: HtmlCollection) => void): this {
    this.nodes.forEach((node, index) => callback(index, new HtmlCollection([node])));
    return this;
  }

  find(selector: string): HtmlCollection {
    const found: P5Element[] = [];
    for (const node of this.nodes) {
      found.push(...queryAll(node, selector));
    }
    return new HtmlCollection(found);
  }

  text(): string {
    return this.nodes.map((node) => textOf(node)).join("");
  }

  attr(name: string): string | undefined {
    for (const node of this.nodes) {
      const value = attrOf(node, name);
      if (value !== undefined) return value;
    }
    return undefined;
  }

  first(): HtmlCollection {
    return new HtmlCollection(this.nodes.slice(0, 1));
  }

  last(): HtmlCollection {
    return new HtmlCollection(this.nodes.slice(-1));
  }

  closest(selector: string): HtmlCollection {
    const out: P5Element[] = [];
    for (const start of this.nodes) {
      let current: P5Node | null | undefined = start;
      while (current) {
        if (isElement(current) && matchesSelector(current, selector)) {
          out.push(current);
          break;
        }
        current = current.parentNode;
      }
    }
    return new HtmlCollection(out);
  }

  private sibling(selector: string | undefined, direction: "prev" | "next"): HtmlCollection {
    const out: P5Element[] = [];
    for (const start of this.nodes) {
      if (!isElement(start) || !start.parentNode) continue;
      const siblings = elementChildren(start.parentNode);
      const index = siblings.findIndex((sibling) => sibling === start);
      if (index < 0) continue;
      const candidate = siblings[index + (direction === "prev" ? -1 : 1)];
      if (!candidate || !isElement(candidate)) continue;
      if (!selector || matchesSelector(candidate, selector)) out.push(candidate);
    }
    return new HtmlCollection(out);
  }

  prev(selector?: string): HtmlCollection {
    return this.sibling(selector, "prev");
  }

  next(selector?: string): HtmlCollection {
    return this.sibling(selector, "next");
  }

  get(index: number): P5Node | undefined {
    return this.nodes[index];
  }
}

export type HtmlLiteQuery = (selector: string | HtmlCollection) => HtmlCollection;

/** Charge un document HTML et rend la fonction de sélection (même geste que `cheerio.load`). */
export function loadHtml(html: string): HtmlLiteQuery {
  const document = parse(String(html ?? "")) as unknown as P5Node;
  return (selector: string | HtmlCollection) => {
    if (selector instanceof HtmlCollection) return selector;
    return new HtmlCollection(queryAll(document, selector));
  };
}
