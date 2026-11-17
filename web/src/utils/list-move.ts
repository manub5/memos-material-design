import type { List, ListItem, Root, RootContent } from "mdast";
import { parseListSource } from "./list-source";

export interface ListMoveItem {
  from: number;
  to: number;
  listFrom: number;
  depth: number;
}
export interface ListMoveSlot {
  id: string;
  from: number;
  to: number;
  side: "before" | "after";
  kind: "item" | "block";
  listFrom?: number;
}
export interface ListMoveChange {
  from: number;
  to: number;
  insert: string;
  mapPosition: (position: number) => number;
}
export interface ListMoveIndex {
  readonly source: string;
  readonly items: readonly ListMoveItem[];
  readonly slots: readonly ListMoveSlot[];
  move: (from: number, slotId: string) => ListMoveChange | null;
}
interface Group {
  node: List;
  depth: number;
  from: number;
}
interface Token {
  from: number;
  to: number;
  text: string;
  separator?: boolean;
}
const start = (source: string, node: RootContent) => source.lastIndexOf("\n", (node.position?.start.offset ?? 0) - 1) + 1;
const end = (node: RootContent) => node.position!.end.offset!;
const key = (node: RootContent) => node.position!.start.offset!;
const signature = (root: Root) => JSON.stringify(root, (name, value) => (name === "position" || name === "spread" ? undefined : value));

function collect(source: string, root: Root): Group[] {
  const groups: Group[] = [];
  const visit = (node: Root | RootContent, depth: number) => {
    if (node.type === "code" || node.type === "html" || node.type === "blockquote") return;
    if (node.type === "list") {
      groups.push({ node, depth, from: key(node) });
      depth++;
    }
    if ("children" in node) for (const child of node.children) visit(child as RootContent, depth);
  };
  visit(root, 0);
  return groups.filter(({ node }) =>
    node.children.every((item) => {
      const from = start(source, item),
        offset = key(item);
      return /^[ \t]*$/.test(source.slice(from, offset)) && /^(?:[-+*]|\d{1,9}[.)])(?:[ \t]+|$)/.test(source.slice(offset, end(item)));
    }),
  );
}

/** Index immutable source once; slots are semantic boundaries, never DOM indices. */
export function createListMoveIndex(source: string): ListMoveIndex {
  const root = parseListSource(source);
  const groups = collect(source, root);
  const items = groups
    .flatMap((group) =>
      group.node.children.map((node) => ({ from: start(source, node), to: end(node), listFrom: group.from, depth: group.depth })),
    )
    .sort((a, b) => a.from - b.from);
  const slots: ListMoveSlot[] = [];
  const add = (kind: "item" | "block", from: number, to: number, listFrom?: number) => {
    for (const side of ["before", "after"] as const) slots.push({ id: `${kind}:${from}:${side}`, from, to, kind, side, listFrom });
  };
  for (const item of items) add("item", item.from, item.to, item.listFrom);
  for (const block of root.children) add("block", start(source, block), end(block));
  return {
    source,
    items,
    slots,
    move: (from, slotId) => {
      const item = items.find((item) => item.from === from),
        slot = slots.find((slot) => slot.id === slotId);
      return item && slot ? transform(source, root, groups, item, slot) : null;
    },
  };
}

function marker(source: string, list: List): string {
  return (
    /^(?:\d+([.)])|([-+*]))/
      .exec(source.slice(key(list.children[0])))
      ?.slice(1)
      .find(Boolean) ?? ""
  );
}

/** Replace token text while retaining a map back to original character spans. */
function replaceTokens(tokens: Token[], from: number, to: number, insert: string): Token[] {
  let offset = 0;
  const before: Token[] = [],
    after: Token[] = [];
  let originalFrom = tokens[0]?.from ?? 0,
    originalTo = originalFrom;
  for (const token of tokens) {
    const last = offset + token.text.length;
    const at = (position: number) => token.from + Math.min(Math.max(position - offset, 0), token.to - token.from);
    if (last <= from) before.push(token);
    else if (offset >= to) after.push(token);
    else {
      if (offset <= from) originalFrom = at(from);
      originalTo = at(Math.min(to, last));
      if (from > offset) before.push({ from: token.from, to: at(from), text: token.text.slice(0, from - offset) });
      if (to < last) after.push({ from: at(to), to: token.to, text: token.text.slice(to - offset) });
    }
    offset = last;
  }
  return [...before, { from: originalFrom, to: originalTo, text: insert }, ...after];
}

function transform(source: string, root: Root, groups: Group[], item: ListMoveItem, slot: ListMoveSlot): ListMoveChange | null {
  if (slot.from > item.from && slot.from < item.to) return null;
  const origin = groups.find((group) => group.from === item.listFrom)!;
  let destination = slot.kind === "item" ? groups.find((group) => group.from === slot.listFrom) : undefined;
  const ownBlock = slot.kind === "block" && slot.from === start(source, origin.node) && slot.to === end(origin.node);
  if (ownBlock) destination = origin;
  if (item.depth && destination !== origin) return null;
  if (destination && (destination.depth !== item.depth || marker(source, destination.node) !== marker(source, origin.node))) return null;
  const expected = structuredClone(root);
  const cloned = collect(source, expected);
  const sourceList = cloned.find((group) => group.from === origin.from)!.node;
  const changedLists = new Set<List>([sourceList]);
  const selected = sourceList.children.find((child) => start(source, child) === item.from)!;
  const oldOrder = sourceList.children.slice();
  const targetList = destination && cloned.find((group) => group.from === destination.from)!.node;
  const targetItem =
    targetList &&
    (ownBlock
      ? slot.side === "before"
        ? targetList.children[0]
        : targetList.children.at(-1)
      : targetList.children.find((child) => start(source, child) === slot.from));
  if (targetItem === selected) return null;
  sourceList.children.splice(sourceList.children.indexOf(selected), 1);
  const newLists = new Set<List>();
  if (targetList && targetItem) {
    changedLists.add(targetList);
    targetList.children.splice(targetList.children.indexOf(targetItem) + (slot.side === "after" ? 1 : 0), 0, selected);
    if (targetList === sourceList && oldOrder.every((node, index) => sourceList.children[index] === node)) return null;
  } else {
    const anchor = expected.children.find((node) => start(source, node) === slot.from && end(node) === slot.to);
    if (!anchor) return null;
    const list: List = { ...structuredClone(origin.node), children: [selected], start: origin.node.ordered ? 1 : null };
    newLists.add(list);
    changedLists.add(list);
    expected.children.splice(expected.children.indexOf(anchor) + (slot.side === "after" ? 1 : 0), 0, list);
  }
  expected.children = expected.children.filter((node) => node.type !== "list" || node.children.length);
  // Adjacent compatible top-level groups are one Markdown list. Make that join
  // explicit in the expected AST rather than accidentally changing its structure.
  for (let i = 1; i < expected.children.length; i++) {
    const a = expected.children[i - 1],
      b = expected.children[i];
    if (a.type === "list" && b.type === "list" && a.ordered === b.ordered && marker(source, a) === marker(source, b)) {
      a.children.push(...b.children);
      changedLists.add(a);
      expected.children.splice(i--, 1);
    }
  }
  const newline = source.includes("\r\n") ? "\r\n" : "\n";
  const raw = (from: number, to: number): Token => ({ from, to, text: source.slice(from, to) });
  const synthetic = (text: string): Token => ({ from: -1, to: -1, text });
  const renderItem = (node: ListItem): Token[] => {
    const tokens: Token[] = [];
    let cursor = start(source, node);
    for (const child of node.children) {
      if (child.type !== "list") continue;
      const from = start(source, child);
      tokens.push(raw(cursor, from), ...renderList(child));
      cursor = end(child);
    }
    tokens.push(raw(cursor, end(node)));
    return tokens;
  };
  const renderList = (node: List): Token[] => {
    const original = groups.find((group) => group.from === key(node))?.node;
    const separators = original?.children.slice(1).map((child, i) => source.slice(end(original.children[i]), start(source, child))) ?? [];
    const tokens: Token[] = [];
    node.children.forEach((child, index) => {
      let piece = renderItem(child);
      if (node.ordered && changedLists.has(node)) {
        const text = piece.map((token) => token.text).join("");
        const match = /^([ \t]*)(\d+)([.)])([ \t]+|$)/.exec(text);
        if (!match) return;
        const number = String((node.start ?? 1) + index);
        const delta = number.length - match[2].length;
        piece = replaceTokens(piece, match[1].length, match[1].length + match[2].length, number);
        if (delta) {
          const changed = piece.map((token) => token.text).join("");
          const contentIndent = match[0].length;
          const lines = [...changed.matchAll(/\n([ \t]*)/g)].reverse();
          for (const line of lines) {
            if (line[1].length >= contentIndent && !line[1].includes("\t")) {
              const at = line.index! + 1;
              piece = replaceTokens(piece, at, at + contentIndent, " ".repeat(contentIndent + delta));
            }
          }
        }
      }
      if (index) {
        if (!newLists.has(node) && original && index < original.children.length) {
          tokens.push({ ...raw(end(original.children[index - 1]), start(source, original.children[index])), separator: true });
        } else tokens.push(synthetic(newLists.has(node) ? newline : separators[0] || newline));
      }
      tokens.push(...piece);
    });
    return tokens;
  };
  const output: Token[] = [];
  if (root.children.length) output.push(raw(0, start(source, root.children[0])));
  expected.children.forEach((block, index) => {
    if (index) {
      const previous = expected.children[index - 1];
      const originalIndex = root.children.findIndex((node) => key(node) === key(previous));
      const adjacent =
        !newLists.has(block as List) &&
        !newLists.has(previous as List) &&
        root.children[originalIndex + 1] &&
        key(root.children[originalIndex + 1]) === key(block);
      output.push(
        adjacent ? { ...raw(end(root.children[originalIndex]), start(source, block)), separator: true } : synthetic(newline + newline),
      );
    }
    output.push(...(block.type === "list" ? renderList(block) : [raw(start(source, block), end(block))]));
  });
  if (root.children.length) output.push(raw(end(root.children.at(-1)!), source.length));
  const result = output.map((token) => token.text).join("");
  if (result === source || signature(parseListSource(result)) !== signature(expected)) return null;
  let from = 0,
    to = source.length,
    resultTo = result.length;
  while (from < to && from < resultTo && source[from] === result[from]) from++;
  while (to > from && resultTo > from && source[to - 1] === result[resultTo - 1]) {
    to--;
    resultTo--;
  }
  let offset = 0;
  const mapping = output
    .map((token) => {
      const mapped = { ...token, offset };
      offset += token.text.length;
      return mapped;
    })
    .filter((token) => token.from >= 0);
  return {
    from,
    to,
    insert: result.slice(from, resultTo),
    mapPosition: (position) => {
      const token =
        mapping.find((token) => !token.separator && token.from === position && token.to > token.from) ??
        mapping.find((token) => !token.separator && token.from < position && position <= token.to) ??
        mapping.find((token) => token.from <= position && position < token.to);
      if (token) return token.offset + Math.min(position - token.from, token.text.length);
      if (position === source.length) return result.length;
      const next = mapping.filter((token) => token.from > position).sort((a, b) => a.from - b.from)[0];
      return next?.offset ?? result.length;
    },
  };
}

/** Revalidate immutable source and produce one atomic replacement at drop. */
export function moveListItem(source: string, from: number, slotId: string, index?: ListMoveIndex): ListMoveChange | null {
  return (index?.source === source ? index : createListMoveIndex(source)).move(from, slotId);
}
