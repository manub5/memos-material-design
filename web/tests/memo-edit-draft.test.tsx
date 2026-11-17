import { create } from "@bufbuild/protobuf";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it } from "vitest";
import { useAutoSave } from "@/components/MemoEditor/hooks/useAutoSave";
import { useMemoInit } from "@/components/MemoEditor/hooks/useMemoInit";
import { cacheService } from "@/components/MemoEditor/services/cacheService";
import { EditorProvider, useEditorContext, useEditorSelector } from "@/components/MemoEditor/state";
import { type Memo, MemoSchema, Visibility } from "@/types/proto/api/memo_service_pb";

function Edit({ memo, username }: { memo: Memo; username: string }) {
  const { actions, dispatch } = useEditorContext();
  const { isInitialized } = useMemoInit({ editorRef: { current: null }, memo, username });
  const { discardDraft } = useAutoSave(username, undefined, isInitialized, memo.name);
  const content = useEditorSelector((state) => state.content);
  const original = useEditorSelector((state) => state.originalContent);
  return (
    <>
      <input aria-label="draft" value={content} onChange={(event) => dispatch(actions.updateContent(event.target.value))} />
      <output>{original}</output>
      <button type="button" onClick={discardDraft}>
        discard
      </button>
    </>
  );
}

beforeEach(() => {
  cacheService.clearAll();
  localStorage.clear();
});

it("recovers an unmounted edit without rebasing it, while keeping other users and memos isolated", () => {
  const memo = create(MemoSchema, { name: "memos/a", content: "original", visibility: Visibility.PRIVATE });
  const first = render(
    <EditorProvider>
      <Edit memo={memo} username="users/1" />
    </EditorProvider>,
  );
  fireEvent.change(screen.getByLabelText("draft"), { target: { value: "unsaved" } });
  first.unmount();
  const remote = { ...memo, content: "remote update" };
  const next = render(
    <EditorProvider>
      <Edit memo={remote} username="users/1" />
    </EditorProvider>,
  );
  expect(screen.getByLabelText("draft")).toHaveValue("unsaved");
  expect(screen.getByRole("status")).toHaveTextContent("original");
  next.unmount();
  const other = render(
    <EditorProvider>
      <Edit memo={remote} username="users/2" />
    </EditorProvider>,
  );
  expect(screen.getByLabelText("draft")).toHaveValue("remote update");
  other.unmount();
  const separate = render(
    <EditorProvider>
      <Edit memo={{ ...remote, name: "memos/b" }} username="users/1" />
    </EditorProvider>,
  );
  expect(screen.getByLabelText("draft")).toHaveValue("remote update");
  separate.unmount();
  expect(cacheService.loadDraft(cacheService.editKey("users/1", "memos/a"))).toMatchObject({
    content: "unsaved",
    originalContent: "original",
  });
  expect(cacheService.load(cacheService.key("users/1"))).toBe("");
});

it("does not recreate a discarded editing draft on unmount", () => {
  const memo = create(MemoSchema, { name: "memos/a", content: "original" });
  const rendered = render(
    <EditorProvider>
      <Edit memo={memo} username="users/1" />
    </EditorProvider>,
  );
  fireEvent.change(screen.getByLabelText("draft"), { target: { value: "" } });
  fireEvent.click(screen.getByRole("button", { name: "discard" }));
  rendered.unmount();
  expect(localStorage.getItem(cacheService.editKey("users/1", "memos/a"))).toBeNull();
});
