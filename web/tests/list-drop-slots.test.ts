import { describe, expect, it } from "vitest";
import { pickListDropSlot } from "@/utils/list-drop-slots";

describe("list insertion bands", () => {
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
