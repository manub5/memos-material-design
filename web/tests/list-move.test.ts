import { describe, expect, it } from "vitest";
import { createListMoveIndex, moveListItem } from "@/utils/list-move";

function move(source: string, itemText: string, anchor: string, side: "before" | "after", kind: "item" | "block" = "item") {
  const index = createListMoveIndex(source);
  const from = source.indexOf(itemText);
  const slot = index.slots.find((slot) => slot.kind === kind && slot.from === source.indexOf(anchor) && slot.side === side);
  expect(slot, `missing slot ${anchor}:${side}`).toBeDefined();
  const change = moveListItem(source, from, slot!.id, index);
  expect(change).not.toBeNull();
  return { change: change!, text: source.slice(0, change!.from) + change!.insert + source.slice(change!.to) };
}

describe("list moves across document slots", () => {
  it.each([
    ["before", "- A\n\nAvant\n\nAprès"],
    ["after", "Avant\n\nAprès\n\n- A"],
  ] as const)("moves an isolated item %s ordinary text", (side, expected) => {
    const source = "Avant\n\n- A\n\nAprès";
    expect(createListMoveIndex(source).items).toHaveLength(1);
    expect(move(source, "- A", side === "before" ? "Avant" : "Après", side, "block").text).toBe(expected);
  });

  it.each([
    ["- A\n- B\n- C", "- B\n- C\n- A"],
    ["paragraphe\n1. A\n2. B\n3. C", "paragraphe\n1. B\n2. C\n3. A"],
    ["7. A\n8. B\n9. C", "7. B\n8. C\n9. A"],
    ["- [ ] A\n- B\n- [x] C", "- B\n- [x] C\n- [ ] A"],
    ["- A\n  - enfant\n- B\n- C", "- B\n- C\n- A\n  - enfant"],
    ["- A\ncontinuation\n- B\n- C", "- B\n- C\n- A\ncontinuation"],
    ["- \n- B\n- C", "- B\n- C\n- "],
    ["- émoji 🎉\r\n- B\r\n- C\r\n", "- B\r\n- C\r\n- émoji 🎉\r\n"],
  ])("preserves the source structure: %s", (source, expected) => {
    const index = createListMoveIndex(source);
    const first = index.items[0],
      last = index.items.filter((item) => item.listFrom === first.listFrom).at(-1)!;
    const slot = index.slots.find((slot) => slot.kind === "item" && slot.from === last.from && slot.side === "after")!;
    const change = index.move(first.from, slot.id);
    expect(change).not.toBeNull();
    expect(source.slice(0, change!.from) + change!.insert + source.slice(change!.to)).toBe(expected);
  });

  it("joins a compatible list without losing task states", () => {
    expect(move("- [x] A\n\nTexte\n\n- B", "- [x] A", "- B", "after").text).toBe("Texte\n\n- B\n- [x] A");
  });

  it.each([
    ["1.\n2. B\n3. C", "1.", "3. C", "1. B\n2. C\n3."],
    ["1)\n2) B\n3) C", "1)", "3) C", "1) B\n2) C\n3)"],
    ["Texte\n\n1.\n\nAutre\n\n- A\n- B", "- A", "- B", "Texte\n\n1.\n\nAutre\n\n- B\n- A"],
  ])("moves items without dropping an empty ordered marker: %s", (source, item, anchor, expected) => {
    expect(move(source, item, anchor, "after").text).toBe(expected);
  });

  it("starts an extracted ordered item at one and preserves the remaining start", () => {
    expect(move("7. A\n8. B\n\nTexte", "8. B", "Texte", "after", "block").text).toBe("7. A\n\nTexte\n\n1. B");
  });

  it.each([
    ["5. X\n1. Y\n\nTexte\n\n- A\n- B", "- A", "- B", "5. X\n1. Y\n\nTexte\n\n- B\n- A"],
    ["- A\n  5. X\n  1. Y\n- B", "- A", "- B", "- B\n- A\n  5. X\n  1. Y"],
    ["5. parent\n   - A\n   - B\n1. autre", "   - A", "   - B", "5. parent\n   - B\n   - A\n1. autre"],
  ])("preserves ordered markers outside the changed group: %s", (source, item, anchor, expected) => {
    expect(move(source, item, anchor, "after").text).toBe(expected);
  });

  it("does not convert an incompatible marker at a document boundary", () => {
    expect(move("- A\n\nTexte\n\n1. B", "- A", "1. B", "after", "block").text).toBe("Texte\n\n1. B\n\n- A");
  });

  it("only reorders nested items within their parent", () => {
    const source = "- parent\n  - A\n  - B\n\nTexte";
    const index = createListMoveIndex(source);
    const from = source.indexOf("  - A");
    const target = index.slots.find((slot) => slot.kind === "block" && slot.from === source.indexOf("Texte"))!;
    expect(index.move(from, target.id)).toBeNull();
    expect(move(source, "  - A", "  - B", "after").text).toBe("- parent\n  - B\n  - A\n\nTexte");
  });

  it("rejects unchanged, unknown, subtree and opaque destinations", () => {
    const source = "- A\n  - enfant\n\n```\n- code\n```";
    const index = createListMoveIndex(source);
    expect(index.items).toHaveLength(2);
    expect(index.move(0, "unknown")).toBeNull();
    const own = index.slots.find((slot) => slot.kind === "item" && slot.from === 0)!;
    expect(index.move(0, own.id)).toBeNull();
    const child = index.slots.find((slot) => slot.kind === "item" && slot.from === source.indexOf("  - enfant"))!;
    expect(index.move(0, child.id)).toBeNull();
  });

  it("maps selection positions through movement and inserted separators", () => {
    const source = "Avant\n\n- A 🎉\n\nAprès";
    const { change, text } = move(source, "- A", "Après", "after", "block");
    expect(text).toBe("Avant\n\nAprès\n\n- A 🎉");
    expect(change.mapPosition(source.indexOf("🎉"))).toBe(text.indexOf("🎉"));
    expect(change.mapPosition(source.indexOf("Après"))).toBe(text.indexOf("Après"));
    expect(change.mapPosition(0)).toBe(0);
  });

  it("keeps child indentation when an ordered prefix changes width", () => {
    const source = "9. A\n   - child\n10. B";
    const { text, change } = move(source, "9. A", "10. B", "after");
    expect(text).toBe("9. B\n10. A\n    - child");
    expect(change.mapPosition(source.indexOf("child"))).toBe(text.indexOf("child"));
  });
});
