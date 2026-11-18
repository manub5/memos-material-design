export interface ListDropSlotBand {
  id: string;
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export interface ListDragBounds {
  top: number;
  bottom: number;
}

/** Measure destinations in the neutral list with the lifted source removed. */
export function listDragSlotY(at: number, source: ListDragBounds): number {
  return at >= source.bottom ? at - (source.bottom - source.top) : at;
}

/** Paint crossed neighbors into the source's old place without reordering DOM. */
export function listDragOffset(bounds: ListDragBounds, source: ListDragBounds, targetAt?: number): number {
  if (targetAt === undefined) return 0;
  const height = source.bottom - source.top;
  if (targetAt >= source.bottom && bounds.top >= source.bottom && bounds.bottom <= targetAt) return -height;
  if (targetAt <= source.top && bounds.top >= targetAt && bounds.bottom <= source.top) return height;
  return 0;
}

/** Continuous insertion bands include gaps, not just text rectangles. */
export function pickListDropSlot(bands: readonly ListDropSlotBand[], x: number, y: number, activeSlotId?: string): string | null {
  const contains = (band: ListDropSlotBand) => x >= band.left && x <= band.right && y >= band.top && y <= band.bottom;
  return bands.find((band) => band.id === activeSlotId && contains(band))?.id ?? bands.find(contains)?.id ?? null;
}
