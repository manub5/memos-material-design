import { EditorSelection } from "@codemirror/state";
import type { ListMoveChange } from "@/utils/list-move";
import type { ListReorderChange } from "@/utils/list-reorder";

export {
  createListMoveIndex,
  type ListMoveChange,
  type ListMoveIndex,
  type ListMoveItem,
  type ListMoveSlot,
  moveListItem,
} from "@/utils/list-move";

/** Map selections through a move that can add separators or renumber markers. */
export function remapListMoveSelection(selection: EditorSelection, change: ListMoveChange): EditorSelection {
  return EditorSelection.create(
    selection.ranges.map((range) =>
      EditorSelection.range(
        change.mapPosition(range.anchor),
        change.mapPosition(range.head),
        range.goalColumn,
        range.bidiLevel ?? undefined,
        range.assoc,
      ),
    ),
    selection.mainIndex,
  );
}

export {
  createListReorderIndex,
  identifyListItems,
  type ListReorderChange,
  type ListReorderIndex,
  type ListReorderItem,
  reorderListItem,
} from "@/utils/list-reorder";

/**
 * Remap every anchor/head by its original source block, including block endpoints.
 * Separator interiors retain their slot and relative offset; external positions
 * remain unchanged because a permutation keeps the replacement's total length.
 * Independently mapped endpoints retain non-empty selections even across blocks.
 */
export function remapListReorderSelection(selection: EditorSelection, change: ListReorderChange): EditorSelection {
  const mapPosition = (pos: number): number => {
    const entries = change.positionMap ?? [];
    const block = entries.find((entry) => entry.kind === "block" && pos >= entry.from && pos <= entry.to);
    const separator = block ?? entries.find((entry) => entry.kind === "separator" && pos > entry.from && pos < entry.to);
    return separator ? separator.newFrom + pos - separator.from : pos;
  };
  return EditorSelection.create(
    selection.ranges.map((range) =>
      EditorSelection.range(
        mapPosition(range.anchor),
        mapPosition(range.head),
        range.goalColumn,
        range.bidiLevel ?? undefined,
        range.assoc,
      ),
    ),
    selection.mainIndex,
  );
}
