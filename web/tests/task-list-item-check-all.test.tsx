import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ListReorderContext } from "@/components/MemoContent/ListReorderContext";
import { TaskListItem } from "@/components/MemoContent/TaskListItem";
import { createListMoveIndex } from "@/utils/list-move";

// Regression test for usememos/memos#6143 ("Check all tasks not working").
//
// remark-gfm passes `checked: undefined` for unchecked task items (`- [ ]`).
// Base UI's Checkbox locks controlled/uncontrolled mode at mount, so a checkbox
// that mounts with `checked === undefined` becomes uncontrolled and silently
// ignores `checked=true` arriving later — exactly what happens after
// "Check all tasks" rewrites the memo content and the markdown re-renders.
// TaskListItem must coerce `checked` to a boolean so the checkbox is always
// controlled.

const mockUpdateMemo = vi.hoisted(() => vi.fn());

vi.mock("@/hooks/useMemoQueries", () => ({
  useUpdateMemo: () => ({ mutate: mockUpdateMemo }),
}));

vi.mock("@/components/MemoView/MemoViewContext", () => ({
  useMemoViewContext: () => ({
    memo: {
      name: "memos/1",
      content: "- [ ] task one",
      relations: [],
      attachments: [],
      reactions: [],
    },
  }),
  useMemoViewDerived: () => ({
    readonly: false,
  }),
}));

describe("<TaskListItem /> check-all regression (#6143)", () => {
  it("disables task writes while the rendered list is being saved", () => {
    render(
      <ListReorderContext.Provider value={{ index: createListMoveIndex("- [ ] task one"), pending: true }}>
        <TaskListItem />
      </ListReorderContext.Provider>,
    );
    expect(screen.getByRole("checkbox")).toHaveAttribute("aria-disabled", "true");
  });

  it("checks a task with the exact content precondition", () => {
    mockUpdateMemo.mockClear();
    render(
      <div data-memo-content>
        <ul>
          <li className="task-list-item">
            <TaskListItem />
          </li>
        </ul>
      </div>,
    );
    fireEvent.click(screen.getByRole("checkbox"));
    expect(mockUpdateMemo.mock.calls[0][0]).toMatchObject({
      expectedContent: "- [ ] task one",
      update: { name: "memos/1", content: "- [x] task one" },
    });
  });
  it("reflects checked=true arriving after mounting unchecked (Check all tasks)", () => {
    // remark-gfm renders `- [ ]` with `checked` undefined.
    const { rerender } = render(<TaskListItem checked={undefined} node={undefined} />);

    const checkbox = screen.getByRole("checkbox");
    expect(checkbox).toHaveAttribute("aria-checked", "false");

    // "Check all tasks" updates memo content; the markdown re-renders with checked=true.
    rerender(<TaskListItem checked={true} node={undefined} />);
    expect(checkbox).toHaveAttribute("aria-checked", "true");
  });

  it("reflects checked reverting to undefined (Uncheck all tasks)", () => {
    const { rerender } = render(<TaskListItem checked={true} node={undefined} />);

    const checkbox = screen.getByRole("checkbox");
    expect(checkbox).toHaveAttribute("aria-checked", "true");

    // remark-gfm passes undefined (not false) for `- [ ]` items.
    rerender(<TaskListItem checked={undefined} node={undefined} />);
    expect(checkbox).toHaveAttribute("aria-checked", "false");
  });
});
