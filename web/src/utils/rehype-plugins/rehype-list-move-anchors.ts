import type { Element, Root } from "hast";
import type { ListMoveIndex } from "@/utils/list-move";

/** Attach only root block boundaries derived from trusted source positions, after sanitation. */
export function rehypeListMoveAnchors({ index }: { index: ListMoveIndex }) {
  return (tree: Root) => {
    const slots = index.slots.filter((slot) => slot.kind === "block");
    for (const child of tree.children) {
      if (child.type !== "element" || !child.position) continue;
      const node: Element = child;
      const from = node.position!.start.offset,
        to = node.position!.end.offset;
      if (from === undefined || to === undefined) continue;
      const before = slots.find(
        (slot) => slot.side === "before" && slot.from <= from && /^[ \t]*$/.test(index.source.slice(slot.from, from)),
      );
      const after = slots.find((slot) => slot.side === "after" && slot.to === to);
      if (before) node.properties["data-list-move-block-start"] = String(before.from);
      if (after) node.properties["data-list-move-block-end"] = String(after.to);
    }
  };
}
