import { create } from "@bufbuild/protobuf";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { memoService } from "@/components/MemoEditor/services/memoService";
import { createInitialState } from "@/components/MemoEditor/state";
import { editorReducer } from "@/components/MemoEditor/state/reducer";
import { MemoSchema, Visibility } from "@/types/proto/api/memo_service_pb";

const clients = vi.hoisted(() => ({ getMemo: vi.fn(), updateMemo: vi.fn() }));
vi.mock("@/connect", () => ({ memoServiceClient: clients, attachmentServiceClient: { createAttachment: vi.fn() } }));

describe("memo content precondition", () => {
  beforeEach(() => {
    clients.getMemo.mockReset();
    clients.updateMemo.mockReset().mockImplementation(async ({ memo }) => memo);
  });

  it.each(["old", ""])("saves the original content %j rather than the most recent GET", async (original) => {
    const memo = create(MemoSchema, { name: "memos/1", content: original, visibility: Visibility.PRIVATE });
    const state = { ...createInitialState(), ...memoService.fromMemo(memo), content: "local edit" };
    clients.getMemo.mockResolvedValue({ ...memo, content: "remote edit" });
    await memoService.save(state, { memoName: memo.name });
    expect(clients.updateMemo).toHaveBeenCalledWith(expect.objectContaining({ expectedContent: original }));
  });

  it("does not overwrite remote content when only local metadata changed", async () => {
    const memo = create(MemoSchema, { name: "memos/1", content: "original", visibility: Visibility.PRIVATE });
    const initial = { ...createInitialState(), ...memoService.fromMemo(memo) };
    clients.getMemo.mockResolvedValue({ ...memo, content: "remote" });
    await memoService.save({ ...initial, metadata: { ...initial.metadata, visibility: Visibility.PUBLIC } }, { memoName: memo.name });
    const request = clients.updateMemo.mock.calls[0][0];
    expect(request.updateMask.paths).toEqual(["visibility"]);
    expect(request.expectedContent).toBeUndefined();
  });

  it("keeps the baseline unchanged as the editor text changes", () => {
    const memo = create(MemoSchema, { content: "original" });
    const initial = editorReducer(createInitialState(), { type: "INIT_MEMO", payload: memoService.fromMemo(memo) });
    const edited = editorReducer(initial, { type: "UPDATE_CONTENT", payload: { content: "local", source: "editor" } });
    expect(edited).toMatchObject({ content: "local", originalContent: "original" });
  });
});
