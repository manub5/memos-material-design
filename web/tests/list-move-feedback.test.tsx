import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import MemoContent from "@/components/MemoContent";

vi.mock("@/contexts/MemoFilterContext", () => ({ useContentSearchTerms: () => [] }));
vi.mock("@/components/MemoContent/MentionResolutionContext", () => ({ useResolvedMentionUsernames: () => new Set() }));
vi.mock("@/utils/i18n", () => ({ useTranslate: () => (key: string) => key, getLocaleDisplayName: (locale: string) => locale }));
vi.mock("@/i18n", () => ({ locales: ["en"], default: { language: "en", t: (key: string) => key } }));
afterEach(() => vi.restoreAllMocks());

describe("list move feedback", () => {
  it("moves the whole naturally tall source without a clone, clipping its text or resizing the document", () => {
    HTMLElement.prototype.setPointerCapture = vi.fn();
    HTMLElement.prototype.releasePointerCapture = vi.fn();
    HTMLElement.prototype.hasPointerCapture = () => true;
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      const source = this.closest("li")?.getAttribute("data-list-reorder-from") === "0";
      const top = source ? 100 : 300;
      const height = source ? 168 : 32;
      return { top, bottom: top + height, left: 0, right: 300, width: 300, height, x: 0, y: top } as DOMRect;
    });
    const content = "- Texte très long qui reste intégralement visible pendant le déplacement\n  - enfant attaché\n- autre";
    const { container, unmount } = render(<MemoContent content={content} listReorder={{ pending: false, onCommit: vi.fn() }} />);
    const items = [...container.querySelectorAll("li[data-list-reorder-from]")];
    const source = items[0] as HTMLElement;
    const handle = screen.getAllByRole("button", { name: "editor.reorder-list-item" })[0];
    const pointer = (target: EventTarget, type: string, y: number) => {
      const event = new Event(type, { bubbles: true, cancelable: true });
      Object.assign(event, { clientX: 20, clientY: y, pointerId: 1, button: 0, isPrimary: true });
      target.dispatchEvent(event);
    };
    fireEvent(handle, new Event("focus"));
    pointer(handle, "pointerdown", 110);
    pointer(document, "pointermove", 122);
    expect(source.style.translate).toBe("0px 12px");
    expect(source.getBoundingClientRect().height).toBe(168);
    expect(source.textContent).toContain("Texte très long qui reste intégralement visible pendant le déplacement");
    expect(source.textContent).toContain("enfant attaché");
    expect([...container.querySelectorAll("li[data-list-reorder-from]")]).toEqual(items);
    expect(document.querySelector("[data-list-move-ghost],[data-list-move-placeholder]")).toBeNull();
    unmount();
    expect(source.style.translate).toBe("");
  });
});
