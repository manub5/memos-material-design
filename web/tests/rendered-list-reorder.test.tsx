import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import MemoContent from "@/components/MemoContent";

vi.mock("@/contexts/MemoFilterContext", () => ({ useContentSearchTerms: () => [] }));
vi.mock("@/components/MemoContent/MentionResolutionContext", () => ({ useResolvedMentionUsernames: () => new Set() }));
vi.mock("@/utils/i18n", () => ({ useTranslate: () => (key: string) => key, getLocaleDisplayName: (locale: string) => locale }));
vi.mock("@/i18n", () => ({ locales: ["en"], default: { language: "en", t: (key: string) => key } }));
vi.mock("@/hooks/useMemoQueries", () => ({ useUpdateMemo: () => ({ mutate: vi.fn() }) }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ userGeneralSetting: { theme: "default" } }) }));
vi.mock("@/components/MemoView/MemoViewContext", () => ({
  useMemoViewContext: () => ({ memo: { name: "memos/a", content: "" } }),
  useMemoViewDerived: () => ({ readonly: true }),
}));

function pointer(target: Element | Document, type: string, y: number, id = 1) {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.assign(event, { clientX: 50, clientY: y, pointerId: id, pointerType: "mouse", button: 0, isPrimary: true });
  fireEvent(target, event);
}

describe("rendered list reorder", () => {
  it("shows an isolated item handle and source block anchors", () => {
    const { container } = render(<MemoContent content={"Avant\n\n- seul\n\nAprès"} listReorder={{ pending: false, onCommit: vi.fn() }} />);
    expect(screen.getByRole("button", { name: "editor.reorder-list-item" })).toBeInTheDocument();
    expect(container.querySelector('[data-list-move-block-start="0"]')).toHaveTextContent("Avant");
    expect(container.querySelector('[data-list-move-block-end="20"]')).toHaveTextContent("Après");
  });
  it("anchors code only at its outer boundary and updates write capability without content changes", () => {
    const content = "- seul\n\n```text\nopaque\n```";
    const { container, rerender } = render(<MemoContent content={content} />);
    expect(container.querySelector("[data-list-move-block-start]")).toBeNull();
    rerender(<MemoContent content={content} listReorder={{ pending: false, onCommit: vi.fn() }} />);
    expect(container.querySelector("pre[data-list-move-block-start]")).not.toBeNull();
    expect(container.querySelector("code[data-list-move-block-start]")).toBeNull();
    rerender(<MemoContent content={content} />);
    expect(container.querySelector("[data-list-move-block-start]")).toBeNull();
  });
  beforeEach(() => {
    HTMLElement.prototype.setPointerCapture = vi.fn();
    HTMLElement.prototype.releasePointerCapture = vi.fn();
    HTMLElement.prototype.hasPointerCapture = () => true;
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      const items = [...document.querySelectorAll("li[data-list-reorder-from]")];
      const y = Math.max(0, items.indexOf(this.closest("li") ?? this)) * 40 + 100;
      return { top: y, bottom: y + 32, left: 0, right: 300, width: 300, height: 32, x: 0, y } as DOMRect;
    });
  });
  afterEach(() => vi.restoreAllMocks());

  it("matches split mixed lists and nested items to source offsets", () => {
    const { container } = render(
      <MemoContent
        content={"- [ ] red\n- blue\n  - child a\n  - child b\n- [x] green"}
        listReorder={{ pending: false, onCommit: vi.fn() }}
      />,
    );
    expect(screen.getAllByRole("button", { name: "editor.reorder-list-item" })).toHaveLength(5);
    expect(
      [...container.querySelectorAll("li[data-list-reorder-from]")].map((el) => Number(el.getAttribute("data-list-reorder-from"))),
    ).toEqual([0, 10, 17, 29, 41]);
  });

  it("does not expose handles without write options or for raw HTML", () => {
    const { rerender } = render(<MemoContent content={"- red\n- blue"} />);
    expect(screen.queryByRole("button")).toBeNull();
    rerender(<MemoContent content={"<ul><li>raw</li><li>HTML</li></ul>"} listReorder={{ pending: false, onCommit: vi.fn() }} />);
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("keeps the preview unchanged and commits once with the original source", () => {
    const onCommit = vi.fn();
    const onClick = vi.fn();
    render(<MemoContent content={"- red\n- blue\n- green"} onClick={onClick} listReorder={{ pending: false, onCommit }} />);
    const handles = screen.getAllByRole("button", { name: "editor.reorder-list-item" });
    pointer(handles[0], "pointerdown", 110);
    pointer(document, "pointermove", 208);
    expect(onCommit).not.toHaveBeenCalled();
    expect(handles[0].closest("li")).toHaveAttribute("data-list-move-source", "true");
    expect(document.querySelector("[data-list-move-placeholder],[data-list-move-ghost]")).toBeNull();
    expect(handles[0].closest("li")).toHaveAttribute("data-list-reorder-from", "0");
    pointer(document, "pointerup", 208);
    expect(onCommit).toHaveBeenCalledExactlyOnceWith("- blue\n- green\n- red", "- red\n- blue\n- green");
    fireEvent.mouseUp(handles[0]);
    expect(onClick).not.toHaveBeenCalled();
  });
  it("moves the original item with the pointer from its grab point and restores every presentation change", () => {
    const onCommit = vi.fn();
    const { container } = render(<MemoContent content={"- red\n- blue\n- green"} listReorder={{ pending: false, onCommit }} />);
    const items = [...container.querySelectorAll<HTMLElement>("li[data-list-reorder-from]")];
    const handle = items[0].querySelector("button")!;
    items[0].style.setProperty("width", "90%", "important");
    items[0].parentElement!.style.minHeight = "12px";
    pointer(handle, "pointerdown", 110);
    pointer(document, "pointermove", 118);
    expect(items[0].style.translate).toBe("0px 8px");
    expect(items[0].style.position).toBe("fixed");
    pointer(document, "pointermove", 208);
    expect(items[0].style.translate).toBe("0px 98px");
    expect(items[1].style.translate).toBe("0px -32px");
    expect(items[2].style.translate).toBe("0px -32px");
    expect([...container.querySelectorAll("li[data-list-reorder-from]")]).toEqual(items);
    expect(document.querySelector("[data-list-move-placeholder],[data-list-move-ghost]")).toBeNull();
    expect(onCommit).not.toHaveBeenCalled();
    fireEvent.keyDown(document, { key: "Escape" });
    for (const item of items) expect(item.style.translate).toBe("");
    expect(items[0].style.position).toBe("");
    expect(items[0].style.top).toBe("");
    expect(items[0].style.left).toBe("");
    expect(items[0].style.width).toBe("90%");
    expect(items[0].style.getPropertyPriority("width")).toBe("important");
    expect(items[0].parentElement!.style.minHeight).toBe("12px");
    expect(items[0].inert).not.toBe(true);
    expect(onCommit).not.toHaveBeenCalled();
  });
  it("can cross an already opened gap to reach the following visible item", () => {
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      const all = [...document.querySelectorAll<HTMLElement>("li[data-list-reorder-from]")];
      const own = this.closest<HTMLElement>("li[data-list-reorder-from]");
      const i = own ? all.indexOf(own) : 0;
      const padding = (el: HTMLElement) => (parseFloat(el.style.paddingBlockStart) || 0) + (parseFloat(el.style.paddingBlockEnd) || 0);
      const top = 100 + i * 40 + all.slice(0, i).reduce((sum, el) => sum + padding(el), 0);
      const height = own ? 32 + padding(own) : 120 + all.reduce((sum, el) => sum + padding(el), 0);
      return { top, bottom: top + height, left: 0, right: 300, width: 300, height, x: 0, y: top } as DOMRect;
    });
    const onCommit = vi.fn();
    render(<MemoContent content={"- red\n- blue\n- green"} listReorder={{ pending: false, onCommit }} />);
    pointer(screen.getAllByRole("button", { name: "editor.reorder-list-item" })[0], "pointerdown", 110);
    pointer(document, "pointermove", 168);
    pointer(document, "pointermove", 210);
    pointer(document, "pointerup", 210);
    expect(onCommit).toHaveBeenCalledExactlyOnceWith("- blue\n- green\n- red", "- red\n- blue\n- green");
  });

  it.each([
    "click",
    "escape",
    "cancel",
    "source",
    "pending",
    "readonly",
    "unmount",
    "outside",
    "other-pointer",
  ])("does not commit after %s", (reason) => {
    const onCommit = vi.fn();
    const options = { pending: false, onCommit };
    const { rerender, unmount } = render(<MemoContent content={"- red\n- blue\n- green"} listReorder={options} />);
    const handle = screen.getAllByRole("button", { name: "editor.reorder-list-item" })[0];
    pointer(handle, "pointerdown", 110);
    if (reason !== "click") pointer(document, "pointermove", 208);
    if (reason === "escape") fireEvent.keyDown(document, { key: "Escape" });
    if (reason === "cancel") pointer(document, "pointercancel", 208);
    if (reason === "source") rerender(<MemoContent content={"- remote\n- blue\n- green"} listReorder={options} />);
    if (reason === "pending") rerender(<MemoContent content={"- red\n- blue\n- green"} listReorder={{ ...options, pending: true }} />);
    if (reason === "readonly") rerender(<MemoContent content={"- red\n- blue\n- green"} />);
    if (reason === "unmount") unmount();
    pointer(document, "pointerup", reason === "outside" ? 500 : 208, reason === "other-pointer" ? 2 : 1);
    expect(onCommit).not.toHaveBeenCalled();
  });

  it("disables a second gesture while a write is pending", () => {
    const onCommit = vi.fn();
    render(<MemoContent content={"- red\n- blue"} listReorder={{ pending: true, onCommit }} />);
    const handles = screen.getAllByRole("button", { name: "editor.reorder-list-item" });
    expect(handles[0]).toBeDisabled();
    act(() => {
      pointer(handles[0], "pointerdown", 110);
      pointer(document, "pointermove", 168);
      pointer(document, "pointerup", 168);
    });
    expect(onCommit).not.toHaveBeenCalled();
  });
});
