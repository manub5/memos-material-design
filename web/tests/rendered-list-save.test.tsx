import { create } from "@bufbuild/protobuf";
import { Code, ConnectError } from "@connectrpc/connect";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { findMemoInCollectionQueries, memoDetailQueryOptions, memoKeys, useUpdateMemo } from "@/hooks/useMemoQueries";
import { ListMemosResponseSchema, MemoColor, MemoSchema } from "@/types/proto/api/memo_service_pb";

const rpc = vi.hoisted(() => ({ updateMemo: vi.fn(), getMemo: vi.fn() }));
vi.mock("@/connect", () => ({ memoServiceClient: rpc }));
vi.mock("@/hooks/useAttachmentQueries", () => ({ attachmentKeys: { lists: () => ["attachments", "list"] } }));
vi.mock("@/hooks/useUserQueries", () => ({ userKeys: { stats: () => ["users", "stats"] } }));

function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: 1, retryDelay: 0 } } });
  const memo = create(MemoSchema, { name: "memos/a", content: "original" });
  client.setQueryData(memoKeys.detail(memo.name), memo);
  const hook = renderHook(() => useUpdateMemo({ retry: false }), {
    wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
  });
  return { client, memo, ...hook };
}

describe("conditional memo updates from rendered lists", () => {
  it.each([
    { pages: [{ comments: [] }], pageParams: [""] },
    { pages: [], pageParams: [] },
    { pages: [null], pageParams: [""] },
    { pages: [{}], pageParams: [""] },
  ])("updates a memo with heterogeneous cached pages without throwing: %j", async (comments) => {
    rpc.updateMemo.mockReset().mockImplementation(async ({ memo }) => memo);
    const { result, client, memo, unmount } = setup();
    client.setQueryData(memoKeys.comments(memo.name), comments);
    expect(() => findMemoInCollectionQueries(client, "memos/missing")).not.toThrow();
    await act(async () => {
      await result.current.mutateAsync({
        update: { name: memo.name, content: "reordered" },
        updateMask: ["content"],
        expectedContent: memo.content,
      });
    });
    expect(client.getQueryData(memoKeys.detail(memo.name))).toMatchObject({ content: "reordered" });
    expect(client.getQueryData(memoKeys.comments(memo.name))).toEqual(comments);
    unmount();
    client.clear();
  });
  it("keeps the unavailable tombstone after a late save response", async () => {
    let resolve: (memo: unknown) => void = () => {};
    rpc.updateMemo.mockReset().mockImplementation(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    );
    const { result, client, memo, unmount } = setup();
    const key = memoKeys.list({});
    client.setQueryData(key, create(ListMemosResponseSchema, { memos: [memo] }));
    let pending: Promise<unknown>;
    await act(async () => {
      pending = result.current.mutateAsync({
        update: { name: memo.name, content: "reordered" },
        updateMask: ["content"],
        expectedContent: memo.content,
      });
    });
    rpc.getMemo.mockRejectedValue(new ConnectError("access removed", Code.PermissionDenied));
    await act(async () => {
      await client.fetchQuery({ ...memoDetailQueryOptions(memo.name), staleTime: 0 });
    });
    expect(client.getQueryData(memoKeys.detail(memo.name))).toBeNull();
    expect(client.getQueryData(key)).toMatchObject({ memos: [] });
    await act(async () => {
      resolve({ ...memo, content: "reordered" });
      await pending;
    });
    expect(client.getQueryData(memoKeys.detail(memo.name))).toBeNull();
    expect(client.getQueryData(key)).toMatchObject({ memos: [] });
    unmount();
    client.clear();
  });

  it.each([false, true])("does not let an old detail mask newer collection content (infinite: %s)", async (infinite) => {
    let resolve: (memo: unknown) => void = () => {};
    rpc.updateMemo.mockReset().mockImplementation(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    );
    const { result, client, memo, unmount } = setup();
    const key = memoKeys.list({});
    let pending: Promise<unknown>;
    await act(async () => {
      pending = result.current.mutateAsync({
        update: { name: memo.name, content: "reordered" },
        updateMask: ["content"],
        expectedContent: memo.content,
      });
    });
    const response = create(ListMemosResponseSchema, { memos: [{ ...memo, content: "new collection value" }] });
    const collection = infinite ? { pages: [response], pageParams: [""] } : response;
    client.setQueryData(key, collection);
    await act(async () => {
      resolve({ ...memo, content: "reordered" });
      await pending;
    });
    expect(client.getQueryData(key)).toEqual(collection);
    expect(client.getQueryState(key)?.isInvalidated).toBe(true);
    expect(client.getQueryState(memoKeys.detail(memo.name))?.isInvalidated).toBe(true);
    unmount();
    client.clear();
  });
  it("does not replace a newer fetched content with a late success response", async () => {
    let resolve: (memo: unknown) => void = () => {};
    rpc.updateMemo.mockReset().mockImplementation(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    );
    const { result, client, memo, unmount } = setup();
    let pending: Promise<unknown>;
    await act(async () => {
      pending = result.current.mutateAsync({
        update: { name: memo.name, content: "reordered" },
        updateMask: ["content"],
        expectedContent: memo.content,
      });
    });
    client.setQueryData(memoKeys.detail(memo.name), { ...memo, content: "new server value" });
    await act(async () => {
      resolve({ ...memo, content: "reordered" });
      await pending;
    });
    expect(client.getQueryData(memoKeys.detail(memo.name))).toMatchObject({ content: "new server value" });
    expect(client.getQueryState(memoKeys.detail(memo.name))?.isInvalidated).toBe(true);
    unmount();
    client.clear();
  });
  it.each(["detail", "list", "infinite"] as const)("preserves a newer return to the original content in the %s cache", async (location) => {
    let resolve: (memo: unknown) => void = () => {};
    rpc.updateMemo.mockReset().mockImplementation(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    );
    const { result, client, memo, unmount } = setup();
    const key = location === "detail" ? memoKeys.detail(memo.name) : memoKeys.list({});
    const data = (content: string) => {
      const value = create(MemoSchema, { ...memo, content });
      const response = create(ListMemosResponseSchema, { memos: [value] });
      return location === "detail" ? value : location === "list" ? response : { pages: [response], pageParams: [""] };
    };
    client.setQueryData(key, data("original"));
    let pending: Promise<unknown>;
    await act(async () => {
      pending = result.current.mutateAsync({
        update: { name: memo.name, content: "reordered" },
        updateMask: ["content"],
        expectedContent: "original",
      });
    });
    client.setQueryData(key, data("reordered"));
    const newer = data("original");
    client.setQueryData(key, newer);
    await act(async () => {
      resolve({ ...memo, content: "reordered" });
      await pending;
    });
    expect(client.getQueryData(key)).toEqual(newer);
    expect(client.getQueryState(memoKeys.detail(memo.name))?.isInvalidated).toBe(true);
    unmount();
    client.clear();
  });

  it.each([
    "detail",
    "list",
    "infinite",
  ] as const)("preserves newer metadata with the returned content in the %s cache", async (location) => {
    let resolve: (memo: unknown) => void = () => {};
    rpc.updateMemo.mockReset().mockImplementation(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    );
    const { result, client, memo, unmount } = setup();
    const key = location === "detail" ? memoKeys.detail(memo.name) : memoKeys.list({});
    const data = (value: typeof memo) => {
      const response = create(ListMemosResponseSchema, { memos: [value] });
      return location === "detail" ? value : location === "list" ? response : { pages: [response], pageParams: [""] };
    };
    client.setQueryData(key, data(memo));
    let pending: Promise<unknown>;
    await act(async () => {
      pending = result.current.mutateAsync({
        update: { name: memo.name, content: "reordered" },
        updateMask: ["content"],
        expectedContent: "original",
      });
    });
    const newer = data(create(MemoSchema, { ...memo, content: "reordered", color: MemoColor.SKY }));
    client.setQueryData(key, newer);
    await act(async () => {
      resolve({ ...memo, content: "reordered" });
      await pending;
    });
    expect(client.getQueryData(key)).toEqual(newer);
    expect(client.getQueryState(memoKeys.detail(memo.name))?.isInvalidated).toBe(true);
    unmount();
    client.clear();
  });
  it("does not publish an unacknowledged permutation or roll back a newer server value", async () => {
    let reject: (error: Error) => void = () => {};
    rpc.updateMemo.mockReset().mockImplementation(
      () =>
        new Promise((_resolve, fail) => {
          reject = fail;
        }),
    );
    const { result, client, memo, unmount } = setup();
    let pending: Promise<unknown>;
    await act(async () => {
      pending = result.current
        .mutateAsync({ update: { name: memo.name, content: "reordered" }, updateMask: ["content"], expectedContent: memo.content })
        .catch(() => undefined);
    });
    expect(client.getQueryData(memoKeys.detail(memo.name))).toMatchObject({ content: "original" });
    client.setQueryData(memoKeys.detail(memo.name), { ...memo, content: "new server value" });
    await act(async () => {
      reject(new ConnectError("conflict", Code.FailedPrecondition));
      await pending;
    });
    expect(client.getQueryData(memoKeys.detail(memo.name))).toMatchObject({ content: "new server value" });
    unmount();
    client.clear();
  });
  it.each(["original", "", undefined])("transports the exact optional precondition %j", async (expectedContent) => {
    rpc.updateMemo.mockReset().mockImplementation(async ({ memo }) => memo);
    const { result, client, unmount } = setup();
    if (expectedContent !== undefined) {
      client.setQueryData(memoKeys.detail("memos/a"), create(MemoSchema, { name: "memos/a", content: expectedContent }));
    }
    await act(async () => {
      await result.current.mutateAsync({ update: { name: "memos/a", content: "reordered" }, updateMask: ["content"], expectedContent });
    });
    expect(rpc.updateMemo).toHaveBeenCalledTimes(1);
    expect(rpc.updateMemo.mock.calls[0][0].expectedContent).toBe(expectedContent);
    expect(client.getQueryData(memoKeys.detail("memos/a"))).toMatchObject({ content: "reordered" });
    unmount();
    client.clear();
  });

  it.each([Code.FailedPrecondition, Code.Unavailable])("rolls back and refreshes a failed conditional update (%s)", async (code) => {
    rpc.updateMemo.mockReset().mockRejectedValue(new ConnectError("rejected", code));
    const { result, client, memo, unmount } = setup();
    await act(async () => {
      await expect(
        result.current.mutateAsync({
          update: { name: memo.name, content: "reordered" },
          updateMask: ["content"],
          expectedContent: memo.content,
        }),
      ).rejects.toThrow("rejected");
    });
    expect(client.getQueryData(memoKeys.detail(memo.name))).toEqual(memo);
    expect(client.getQueryState(memoKeys.detail(memo.name))?.isInvalidated).toBe(true);
    expect(rpc.updateMemo).toHaveBeenCalledTimes(1);
    unmount();
    client.clear();
  });
});
