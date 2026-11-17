import { describe, expect, it } from "vitest";
import { createListReorderIndex, reorderListItem } from "@/utils/list-reorder";

describe("shared source list reordering", () => {
  it.each([
    ["- red\n- blue\n- ", "- blue\n- red\n- "],
    ["- [ ] red\n- blue\n- [x] green", "- blue\n- [ ] red\n- [x] green"],
    ["1. red\n2. blue\n3. green", "2. blue\n1. red\n3. green"],
    ["- red\n  - child\n- blue", "- blue\n- red\n  - child"],
  ])("preserves structure moving the first sibling after the second: %s", (source, expected) => {
    const index = createListReorderIndex(source);
    const siblings = index.items.filter((item) => item.listFrom === 0);
    const change = reorderListItem(source, siblings[0].from, siblings[1].from, "after", index);
    expect(change).not.toBeNull();
    expect(source.slice(0, change!.from) + change!.insert + source.slice(change!.to)).toBe(expected);
    expect(index.validate(siblings[0].from, siblings[0].from, "after")).toBeNull();
  });

  it("rejects inter-list moves", () => {
    const source = "- one\n- two\n\nparagraph\n\n- three\n- four";
    const index = createListReorderIndex(source);
    expect(index.validate(0, source.indexOf("- three"), "after")).toBeNull();
  });
});
