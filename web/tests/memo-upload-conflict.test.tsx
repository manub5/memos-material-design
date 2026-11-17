import { create } from "@bufbuild/protobuf";
import { Code, ConnectError } from "@connectrpc/connect";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useAutoSave } from "@/components/MemoEditor/hooks/useAutoSave";
import { useMemoInit } from "@/components/MemoEditor/hooks/useMemoInit";
import { useMemoSave } from "@/components/MemoEditor/hooks/useMemoSave";
import { cacheService } from "@/components/MemoEditor/services/cacheService";
import { uploadService } from "@/components/MemoEditor/services/uploadService";
import { EditorProvider, useEditorContext } from "@/components/MemoEditor/state";
import { AttachmentSchema } from "@/types/proto/api/attachment_service_pb";
import { type Memo, MemoSchema, Visibility } from "@/types/proto/api/memo_service_pb";

const clients = vi.hoisted(() => ({ getMemo: vi.fn(), updateMemo: vi.fn() }));
vi.mock("@/connect", () => ({ memoServiceClient: clients, attachmentServiceClient: {} }));
vi.mock("@/utils/i18n", () => ({ useTranslate: () => (key: string) => key }));
vi.mock("react-hot-toast", () => ({ toast: { error: vi.fn() } }));

let editor: ReturnType<typeof useEditorContext>;
let save: () => Promise<void>;
function Probe({ memo }: { memo: Memo }) {
  editor = useEditorContext();
  const { isInitialized } = useMemoInit({ editorRef: { current: null }, memo, username: "users/1" });
  const { discardDraft } = useAutoSave("users/1", undefined, isInitialized, memo.name);
  save = useMemoSave({ memoName: memo.name, discardDraft });
  return null;
}
afterEach(() => {
  vi.restoreAllMocks();
  cacheService.clearAll();
  localStorage.clear();
});

it("keeps successful uploads in the editing draft when the memo update conflicts, without reuploading on retry", async () => {
  const attachment = create(AttachmentSchema, { name: "attachments/uploaded", filename: "photo.png", type: "image/png" });
  const upload = vi.spyOn(uploadService, "uploadFile").mockResolvedValue(attachment);
  const memo = create(MemoSchema, { name: "memos/a", content: "original", visibility: Visibility.PRIVATE });
  clients.getMemo.mockResolvedValue({ ...memo, content: "remote" });
  clients.updateMemo.mockRejectedValue(new ConnectError("content changed", Code.FailedPrecondition));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const mount = () =>
    render(
      <QueryClientProvider client={client}>
        <EditorProvider>
          <Probe memo={memo} />
        </EditorProvider>
      </QueryClientProvider>,
    );
  const first = mount();
  act(() => {
    editor.dispatch(editor.actions.updateContent("local edit"));
    editor.dispatch(
      editor.actions.addLocalFile({ file: new File(["image"], "photo.png", { type: "image/png" }), previewUrl: "blob:test-photo" }),
    );
  });
  await act(async () => save());
  expect(editor.getState().metadata.attachments).toEqual([attachment]);
  expect(editor.getState().localFiles).toEqual([]);
  await act(async () => save());
  expect(upload).toHaveBeenCalledOnce();
  first.unmount();
  const restored = mount();
  expect(editor.getState()).toMatchObject({ content: "local edit", originalContent: "original" });
  expect(editor.getState().metadata.attachments).toEqual([attachment]);
  await act(async () => save());
  expect(upload).toHaveBeenCalledOnce();
  restored.unmount();
});
