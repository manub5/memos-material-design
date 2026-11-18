import { describe, expect, it } from "vitest";
import { listDragOffset, listDragSlotY, pickListDropSlot } from "@/utils/list-drop-slots";

describe("list insertion bands", () => {
  it("removes only the source footprint from neutral slot coordinates", () => {
    const source = { top: 100, bottom: 172 };
    expect(listDragSlotY(80, source)).toBe(80);
    expect(listDragSlotY(220, source)).toBe(148);
  });
  it("moves only neighbors crossed by the original item, without changing layout height", () => {
    const source = { top: 100, bottom: 172 };
    expect(listDragOffset({ top: 180, bottom: 210 }, source, 260)).toBe(-72);
    expect(listDragOffset({ top: 270, bottom: 300 }, source, 260)).toBe(0);
    expect(listDragOffset({ top: 50, bottom: 90 }, source, 40)).toBe(72);
    expect(listDragOffset(source, source, 260)).toBe(0);
    expect(listDragOffset({ top: 180, bottom: 210 }, source)).toBe(0);
  });
  const bands = [
    { id: "first", left: 10, right: 300, top: 80, bottom: 130 },
    { id: "middle", left: 10, right: 300, top: 130, bottom: 170 },
    { id: "last", left: 10, right: 300, top: 170, bottom: 220 },
  ];
  it.each([
    [11, 80, "first"],
    [280, 145, "middle"],
    [120, 219, "last"],
    [50, 221, null],
    [2, 150, null],
  ])("chooses (%s,%s)", (x, y, expected) => {
    expect(pickListDropSlot(bands, x as number, y as number)).toBe(expected);
  });
  it("keeps the current slot at a shared boundary", () => {
    expect(pickListDropSlot(bands, 100, 170, "middle")).toBe("middle");
  });
});
