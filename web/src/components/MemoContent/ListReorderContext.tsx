import { createContext } from "react";
import type { ListMoveIndex } from "@/utils/list-move";

export interface RenderedListReorderContextValue {
  index: ListMoveIndex;
  pending: boolean;
  activeFrom?: number;
  target?: { slotId: string };
}

export const ListReorderContext = createContext<RenderedListReorderContextValue | null>(null);
