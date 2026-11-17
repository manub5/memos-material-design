export interface ListDropSlotBand {
  id: string;
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** Continuous insertion bands include gaps, not just text rectangles. */
export function pickListDropSlot(bands: readonly ListDropSlotBand[], x: number, y: number, activeSlotId?: string): string | null {
  const contains = (band: ListDropSlotBand) => x >= band.left && x <= band.right && y >= band.top && y <= band.bottom;
  return bands.find((band) => band.id === activeSlotId && contains(band))?.id ?? bands.find(contains)?.id ?? null;
}
