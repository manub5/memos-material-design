// Run against a local Vite server. RPCs are intercepted; this is not a backend test.
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const path = require("node:path");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE_PATH || "playwright");

const baseUrl = process.env.MEMOS_TEST_BASE_URL;
assert(baseUrl, "Set MEMOS_TEST_BASE_URL to a local test server");
assert(["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseUrl).hostname), "Local test servers only");
const only = process.env.MEMOS_TEST_SCENARIO || "card";
const user = { name: "users/1", username: "audit", role: "ADMIN", state: "NORMAL", displayName: "Audit" };
const timestamp = "2026-10-01T12:00:00Z";

async function fixture(page, contents = ["first", "second", "third"], options = {}) {
  // Intercept only the test transport's wire format; no source file is changed.
  await page.route("**/src/connect.ts*", async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, body: (await response.text()).replaceAll("useBinaryFormat: true", "useBinaryFormat: false") });
  });
  let memos = contents.map((content, index) => ({
    name: `memos/audit${index}`,
    creator: options.readonly ? "users/2" : user.name,
    content,
    visibility: "PRIVATE",
    state: "NORMAL",
    createTime: timestamp,
    updateTime: timestamp,
    displayTime: timestamp,
  }));
  const moves = [];
  const updates = [];
  await page.addInitScript(
    ({ token, compact }) => {
      localStorage.setItem("memos_access_token", token);
      localStorage.setItem("memos_token_expires_at", new Date(Date.now() + 3_600_000).toISOString());
      localStorage.setItem("memos-locale", "en");
      localStorage.setItem("memos-view-setting", JSON.stringify({ compactMode: compact, maxColumns: 1 }));
    },
    { token: randomUUID(), compact: Boolean(options.compact) },
  );
  await page.route("**/memos.api.*/*", async (route) => {
    const method = new URL(route.request().url()).pathname.split("/").at(-1);
    const request = route.request().postDataJSON() || {};
    let response = {};
    if (method === "GetInstanceProfile") response = { version: "26.10", accessMode: "PUBLIC", admin: user };
    else if (method === "GetCurrentUser") response = { user: options.readonly ? { ...user, role: "USER" } : user };
    else if (method === "GetUser") response = user;
    else if (method === "ListUserSettings") response = { userSettings: [] };
    else if (method === "GetInstanceSetting") response = { name: request.name, accessSetting: { accessMode: "PUBLIC" } };
    else if (method === "ListMemos") response = { memos, nextPageToken: "" };
    else if (method === "GetMemo") response = memos.find((memo) => memo.name === request.name);
    else if (method === "ListMemoComments") response = { comments: [], nextPageToken: "" };
    else if (method === "UpdateMemo") {
      updates.push(request);
      const memo = memos.find((item) => item.name === request.memo.name);
      assert.equal(request.expectedContent, memo.content);
      Object.assign(memo, request.memo);
      response = memo;
    } else if (method === "MoveMemo") {
      moves.push(request);
      const memo = memos.find((item) => item.name === request.name);
      memos = memos.filter((item) => item !== memo);
      const index = request.after
        ? memos.findIndex((item) => item.name === request.after)
        : request.before
          ? memos.findIndex((item) => item.name === request.before) + 1
          : 0;
      memos.splice(index, 0, memo);
      response = { memo };
    }
    await route.fulfill({ contentType: "application/json", body: JSON.stringify(response) });
  });
  await page.goto(`${baseUrl}/?creator=audit`);
  await page.locator('[data-memo-reorder-item="memos/audit0"] article').waitFor();
  if (process.env.MEMOS_TEST_DIRECTION) {
    await page.evaluate((direction) => {
      document.documentElement.dir = direction;
    }, process.env.MEMOS_TEST_DIRECTION);
  }
  if (process.env.MEMOS_TEST_THEME) {
    const expected = process.env.MEMOS_TEST_THEME === "system" ? "default-dark" : process.env.MEMOS_TEST_THEME;
    await page.waitForFunction((theme) => document.documentElement.dataset.theme === theme, expected);
  }
  return { moves, updates };
}

async function frames(page, count = 5) {
  await page.evaluate(async (count) => {
    for (let index = 0; index < count; index++) await new Promise(requestAnimationFrame);
  }, count);
}

async function observeEditor(page) {
  await page.evaluate(async () => {
    const { EditorView } = await import("/node_modules/@codemirror/view/dist/index.js");
    const editor = EditorView.findFromDOM(document.querySelector(".cm-content"));
    if (window.auditEditor !== editor) window.auditOriginalDispatch = editor.dispatch.bind(editor);
    window.auditEditor = editor;
    window.auditChanges = 0;
    const dispatch = window.auditOriginalDispatch;
    window.auditEditor.dispatch = (...args) => {
      const previous = window.auditEditor.state.doc;
      dispatch(...args);
      if (window.auditEditor.state.doc !== previous) window.auditChanges++;
    };
  });
}

async function card(page) {
  const { moves } = await fixture(page);
  const handle = page.locator('[data-memo-reorder-item="memos/audit0"] button[aria-pressed]');
  await handle.waitFor();
  await page.mouse.move(1, 1);
  await frames(page);
  const before = await handle.boundingBox();
  const x = before.x + before.width / 2;
  const y = before.y + before.height / 2;
  await page.mouse.move(x, y);
  await frames(page);
  const after = await handle.boundingBox();
  assert(Math.abs(after.x - before.x) < 1, `Handle moved ${after.x - before.x}px on hover`);
  await page.mouse.down();
  const target = await page.locator('[data-memo-reorder-item="memos/audit2"]').boundingBox();
  await page.mouse.move(target.x + target.width / 2, target.y + target.height - 3, { steps: 12 });
  await frames(page);
  await page.mouse.up();
  await page.waitForFunction(
    () => document.querySelector("[data-memo-reorder-item]")?.getAttribute("data-memo-reorder-item") !== "memos/audit0",
  );
  assert.equal(moves.length, 1);
  assert.deepEqual(moves[0], { name: "memos/audit0", before: "memos/audit2" });
}

async function capture(page) {
  await fixture(page);
  const content = page.locator('.cm-content[contenteditable="true"]').first();
  const source = Array.from({ length: 200 }, (_, index) => `- item ${index}`).join("\n");
  await content.fill(source);
  await content.press("Control+Home");
  await frames(page);
  await observeEditor(page);
  await page.locator('.cm-list-reorder-handle[data-list-from="0"]').first().waitFor();
  await frames(page);
  const scroller = content.locator("..");
  const bounds = await scroller.boundingBox();
  const handle = page.locator('.cm-list-reorder-handle[data-list-from="0"]').first();
  const start = await handle.boundingBox();
  await page.evaluate(() => {
    window.auditCaptureLosses = [];
    document.addEventListener(
      "lostpointercapture",
      (event) => {
        window.auditCaptureLosses.push({ target: event.target.className, scroll: document.querySelector(".cm-scroller").scrollTop });
      },
      true,
    );
  });
  await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
  await page.mouse.down();
  await page.mouse.move(start.x + start.width / 2, bounds.y + bounds.height - 3, { steps: 5 });
  // The regression must cross the virtualization boundary with native capture.
  try {
    await page.waitForFunction(() => document.querySelector(".cm-scroller")?.scrollTop > 2_000, {}, { timeout: 10_000 });
  } catch (error) {
    console.error(
      await page.evaluate(() => ({ scroll: document.querySelector(".cm-scroller").scrollTop, losses: window.auditCaptureLosses })),
    );
    throw error;
  }
  await page.mouse.move(start.x + start.width / 2, bounds.y + bounds.height / 2);
  await frames(page);
  const target = await page.evaluate(() => {
    const scroller = document.querySelector(".cm-scroller").getBoundingClientRect();
    const candidates = [...document.querySelectorAll(".cm-list-reorder-handle")]
      .map((handle) => ({
        rect: handle.getBoundingClientRect(),
        from: Number(handle.dataset.listFrom),
      }))
      .filter(({ rect }) => rect.top > scroller.top + 45 && rect.bottom < scroller.bottom - 45);
    const { rect, from } = candidates[Math.floor(candidates.length / 2)];
    return { x: rect.x + rect.width / 2, y: rect.bottom - 2, line: window.auditEditor.state.doc.lineAt(from).number - 1 };
  });
  await page.mouse.move(target.x, target.y);
  await frames(page);
  assert.equal(await page.evaluate(() => window.auditChanges), 0, "Preview must not edit the document");
  await page.mouse.up();
  await frames(page);
  const expected = source.split("\n");
  expected.splice(target.line, 0, expected.shift());
  assert.equal(await page.evaluate(() => window.auditEditor.state.doc.toString()), expected.join("\n"));
  assert.equal(await page.evaluate(() => window.auditChanges), 1, "Exactly one document update at drop");
  await content.focus();
  await page.keyboard.press("Control+z");
  await frames(page);
  assert.equal(await page.evaluate(() => window.auditEditor.state.doc.toString()), source, "Undo restores every byte");
}

async function emptyList(page) {
  await fixture(page);
  const content = page.locator('.cm-content[contenteditable="true"]').first();
  await content.fill("- red\n- blue\n- ");
  await content.press("Control+Home");
  await frames(page);
  const handles = page.locator(".cm-list-reorder-handle");
  assert.equal(await handles.count(), 3, "Empty item must not disable its siblings");
  await observeEditor(page);
  const from = await handles.nth(0).boundingBox();
  const to = await handles.nth(1).boundingBox();
  if (process.env.MEMOS_TEST_POINTER === "touch") {
    const session = await page.context().newCDPSession(page);
    const x = from.x + from.width / 2;
    await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y: from.y + from.height / 2 }] });
    await session.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: to.y + to.height - 2 }] });
    await frames(page);
    await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await session.detach();
  } else {
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(to.x + to.width / 2, to.y + to.height - 2, { steps: 5 });
    await frames(page);
    await page.mouse.up();
  }
  await frames(page);
  assert.equal(await page.evaluate(() => window.auditEditor.state.doc.toString()), "- blue\n- red\n- ");
  assert.equal(await page.evaluate(() => window.auditChanges), 1);
}

async function live(page) {
  assert.equal(process.env.MEMOS_TEST_ALLOW_SETUP, "1", "Live mode requires explicit disposable-instance setup permission");
  const rpc = async (service, method, body, token) => {
    const response = await page.request.post(`${baseUrl}/memos.api.${service}/${method}`, {
      headers: { "Connect-Protocol-Version": "1", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      data: body,
    });
    return { status: response.status(), body: await response.json() };
  };
  const profile = await rpc("InstanceService", "GetInstanceProfile", {});
  assert.equal(profile.body.needsSetup, true, "Refusing to modify an instance that already has users");
  const username = `audit-${randomUUID().slice(0, 8)}`;
  const password = randomUUID() + randomUUID();
  const created = await rpc("UserService", "CreateUser", { user: { username, password } });
  assert.equal(created.status, 200);
  const signedIn = await rpc("AuthService", "SignIn", { passwordCredentials: { username, password } });
  assert.equal(signedIn.status, 200);
  const token = signedIn.body.accessToken;
  const initial = "- red\n- blue\n- ";
  const memo = await rpc("MemoService", "CreateMemo", { memo: { content: initial, visibility: "PRIVATE" } }, token);
  assert.equal(memo.status, 200);
  const name = memo.body.name;
  await page.addInitScript(
    ({ token, expires }) => {
      localStorage.setItem("memos_access_token", token);
      localStorage.setItem("memos_token_expires_at", expires);
      localStorage.setItem("memos-locale", "en");
    },
    { token, expires: signedIn.body.accessTokenExpireTime },
  );
  await page.goto(`${baseUrl}/?creator=${username}`);
  const card = page.locator(`[data-memo-reorder-item="${name}"]`);
  await card.getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("menuitem", { name: "Edit", exact: true }).click();
  const editor = card.locator('.cm-content[contenteditable="true"]');
  await editor.fill("- blue\n- red\n- ");
  const savedResponse = page.waitForResponse((response) => response.url().endsWith("/memos.api.MemoService/UpdateMemo"));
  await editor.press("Control+Enter");
  assert.equal((await savedResponse).status(), 200);
  await editor.waitFor({ state: "detached" });
  const stored = await rpc("MemoService", "GetMemo", { name }, token);
  assert.equal(stored.body.content, "- blue\n- red\n- ");
  await card.getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("menuitem", { name: "Edit", exact: true }).click();
  await editor.waitFor();
  await editor.fill("- red\n- blue\n- local draft");
  const remote = "- blue\n- red\n- remote task";
  const updated = await rpc(
    "MemoService",
    "UpdateMemo",
    { memo: { name, content: remote }, updateMask: "content", expectedContent: stored.body.content },
    token,
  );
  assert.equal(updated.status, 200);
  const rejected = page.waitForResponse(
    (response) => response.url().endsWith("/memos.api.MemoService/UpdateMemo") && response.status() !== 200,
  );
  await editor.press("Control+Enter");
  assert.equal((await rejected).status(), 400);
  const after = await rpc("MemoService", "GetMemo", { name }, token);
  assert.equal(after.body.content, remote, "Old editor must not erase the remote task");
  assert((await editor.innerText()).includes("local draft"), "Conflict must retain the open draft");
}

async function gutter(page) {
  await fixture(page);
  const content = page.locator('.cm-content[contenteditable="true"]').first();
  for (const [source, line, remaining] of [
    ["- rouge\n- bleu\n- vert", 0, 2],
    ["- rouge\n- bleu\n- vert", 1, 2],
    ["- rouge\n- bleu", 0, 1],
    ["- [ ] rouge\n- [x] bleu\n- [ ] vert", 1, 2],
  ]) {
    await content.fill(source);
    await content.press("Control+Home");
    for (let i = 0; i < line; i++) await content.press("ArrowDown");
    await frames(page);
    const before = await page.locator(".cm-list-reorder-handle").count();
    await content.press("Delete");
    await frames(page);
    const expected = source.split("\n");
    expected[line] = expected[line].slice(1);
    assert.equal(await content.innerText(), expected.join("\n"));
    assert.equal(await page.locator(".cm-list-reorder-handle").count(), remaining);
    const chrome = await content
      .locator("..")
      .locator(".cm-gutters")
      .evaluate((el) => {
        const css = getComputedStyle(el);
        return {
          background: css.backgroundColor,
          left: css.borderLeftWidth,
          right: css.borderRightWidth,
          checkboxes: el.querySelectorAll('input[type="checkbox"]').length,
          connected: el.isConnected,
        };
      });
    assert.deepEqual(chrome, { background: "rgba(0, 0, 0, 0)", left: "0px", right: "0px", checkboxes: 0, connected: true });
    await content.press("Control+z");
    await frames(page);
    assert.equal(await content.innerText(), source);
    assert.equal(await page.locator(".cm-list-reorder-handle").count(), before);
  }
}

async function rendered(page) {
  const { updates, moves } = await fixture(page, ["- rouge\n- bleu\n- vert"]);
  const card = page.locator('[data-memo-reorder-item="memos/audit0"]');
  const handles = card.locator("[data-list-reorder-handle]");
  assert.equal(await handles.count(), 3, "Reading mode must expose list handles");
  const from = await handles.first().boundingBox();
  const to = await handles.last().boundingBox();
  await listGesture(
    page,
    from,
    to,
    async () => {
      assert.equal(updates.length, 0, "No write during preview");
    },
    handles.last().locator(".."),
  );
  await page.waitForFunction(() => document.querySelector("[data-memo-reorder-item] article li")?.textContent.includes("bleu"));
  assert.equal(updates.length, 1);
  assert.equal(updates[0].memo.content, "- bleu\n- vert\n- rouge");
  assert.equal(moves.length, 0, "List handle must not move its memo card");
}

async function listGesture(page, from, to, preview = async () => {}, target) {
  if (process.env.MEMOS_TEST_POINTER === "touch") {
    const session = await page.context().newCDPSession(page);
    await session.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x: from.x + from.width / 2, y: from.y + from.height / 2 }],
    });
    await session.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ x: to.x + to.width / 2, y: to.y + to.height - 2 }],
    });
    await frames(page);
    if (target) {
      const rect = await target.boundingBox();
      await session.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: [{ x: rect.x + rect.width / 2, y: rect.y + rect.height - 2 }],
      });
      await frames(page);
    }
    await preview();
    await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await session.detach();
  } else {
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(to.x + to.width / 2, to.y + to.height - 2, { steps: 8 });
    await frames(page);
    if (target) {
      const rect = await target.boundingBox();
      await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height - 2, { steps: 4 });
      await frames(page);
    }
    await preview();
    await page.mouse.up();
  }
}

async function renderedCases(page) {
  for (const [source, expected] of [
    ["- [ ] red\n- blue\n- [x] green", "- blue\n- [x] green\n- [ ] red"],
    ["1. red\n2. blue\n3. green", "1. blue\n2. green\n3. red"],
    ["- red\n  - child a\n  - child b\n- blue\n- ", "- blue\n- \n- red\n  - child a\n  - child b"],
    ["- [ ] red\n- [x] blue\n- [ ] green", "- [x] blue\n- [ ] green\n- [ ] red"],
    ["- [link](https://example.com)\n- blue\n- green", "- blue\n- green\n- [link](https://example.com)"],
  ]) {
    const { updates, moves } = await fixture(page, [source]);
    const card = page.locator('[data-memo-reorder-item="memos/audit0"]');
    const handles = card.locator("[data-list-reorder-handle]");
    // Select the root list's final item, not its nested children.
    const all = card.locator("li[data-list-reorder-from]");
    const rootItems = await all.evaluateAll((items) =>
      items.filter((item) => !item.parentElement.closest("li[data-list-reorder-from]")).map((item) => item.dataset.listReorderFrom),
    );
    const first = card.locator(`[data-list-reorder-handle="${rootItems[0]}"]`);
    const last = card.locator(`[data-list-reorder-handle="${rootItems.at(-1)}"]`);
    const saved = page.waitForResponse((response) => response.url().endsWith("/memos.api.MemoService/UpdateMemo"));
    await listGesture(
      page,
      await first.boundingBox(),
      await last.boundingBox(),
      async () => assert.equal(updates.length, 0),
      last.locator(".."),
    );
    await saved;
    await frames(page);
    assert.equal(updates.length, 1);
    assert.equal(updates[0].memo.content, expected);
    assert.equal(updates[0].expectedContent, source);
    assert.equal(moves.length, 0);
    if (source.includes("[link]"))
      assert.equal(await card.getByRole("link", { name: "link", exact: true }).getAttribute("href"), "https://example.com");
    if (source.startsWith("- [ ] red\n- [x] blue")) {
      const response = page.waitForResponse((res) => res.url().endsWith("/memos.api.MemoService/UpdateMemo"));
      await card.getByRole("checkbox").last().click();
      await response;
      assert.equal(updates[1].expectedContent, expected);
      assert.equal(updates[1].memo.content, "- [x] blue\n- [ ] green\n- [x] red");
    }
    assert.equal(await handles.count(), rootItems.length + (source.includes("child a") ? 2 : 0));
  }
}

async function liveRendered(page) {
  assert.equal(process.env.MEMOS_TEST_ALLOW_SETUP, "1");
  const rpc = async (method, data, token, service = "MemoService") => {
    const response = await page.request.post(`${baseUrl}/memos.api.${service}/${method}`, {
      headers: { "Connect-Protocol-Version": "1", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      data,
    });
    assert.equal(response.status(), 200, `${method}: ${await response.text()}`);
    return response.json();
  };
  assert.equal((await rpc("GetInstanceProfile", {}, undefined, "InstanceService")).needsSetup, true, "Refusing a nonempty instance");
  const username = `lists-${randomUUID().slice(0, 8)}`;
  const password = randomUUID() + randomUUID();
  await rpc("CreateUser", { user: { username, password } }, undefined, "UserService");
  const session = await rpc("SignIn", { passwordCredentials: { username, password } }, undefined, "AuthService");
  const token = session.accessToken;
  const initial = "- [ ] red\n- blue\n- [x] green";
  const memo = await rpc("CreateMemo", { memo: { content: initial, visibility: "PRIVATE" } }, token);
  await page.addInitScript(
    ({ token, expires }) => {
      localStorage.setItem("memos_access_token", token);
      localStorage.setItem("memos_token_expires_at", expires);
      localStorage.setItem("memos-locale", "en");
    },
    { token, expires: session.accessTokenExpireTime },
  );
  await page.goto(`${baseUrl}/?creator=${username}`);
  const card = page.locator(`[data-memo-reorder-item="${memo.name}"]`);
  let handles = card.locator("[data-list-reorder-handle]");
  await handles.first().waitFor();
  let updates = 0;
  page.on("request", (request) => {
    if (request.url().endsWith("/memos.api.MemoService/UpdateMemo")) updates++;
  });
  await page.evaluate(() => document.fonts.ready);
  const success = page.waitForResponse((res) => res.url().endsWith("/memos.api.MemoService/UpdateMemo")).catch(() => null);
  await listGesture(
    page,
    await handles.first().boundingBox(),
    await handles.last().boundingBox(),
    async () => {
      console.log("Live preview", await page.locator("[data-list-move-placeholder]").count(), await handles.count());
      if (process.env.PW_ARTIFACT_DIR) await page.screenshot({ path: path.join(process.env.PW_ARTIFACT_DIR, "live-preview.png") });
    },
    handles.last().locator(".."),
  );
  assert.equal((await success)?.status(), 200);
  const expected = "- blue\n- [x] green\n- [ ] red";
  assert.equal((await rpc("GetMemo", { name: memo.name }, token)).content, expected);
  assert.equal(updates, 1);
  await page.reload();
  await handles.first().waitFor();
  assert((await card.locator("article li").first().innerText()).includes("blue"));
  const checked = page.waitForResponse((res) => res.url().endsWith("/memos.api.MemoService/UpdateMemo"));
  await card.getByRole("checkbox").last().click();
  assert.equal((await checked).status(), 200);
  const checkedContent = "- blue\n- [x] green\n- [x] red";
  assert.equal((await rpc("GetMemo", { name: memo.name }, token)).content, checkedContent);
  const editor = page.locator('.cm-content[contenteditable="true"]').first();
  const newList = "- nouvelle liste\n- [ ] nouvelle tâche";
  await editor.fill(newList);
  const created = page.waitForResponse((res) => res.url().endsWith("/memos.api.MemoService/CreateMemo"));
  await editor.press("Control+Enter");
  assert.equal((await created).status(), 200);
  const newMemo = (await rpc("ListMemos", {}, token)).memos.find((item) => item.content === newList);
  assert(newMemo, "The list created through the editor must exist in storage");
  assert.equal((await rpc("GetMemo", { name: newMemo.name }, token)).content, newList);
  await rpc("CreateMemoComment", { parent: memo.name, comment: { content: "Commentaire chargé" } }, token);
  const comments = page.waitForResponse((res) => res.url().endsWith("/memos.api.MemoService/ListMemoComments"));
  await page.goto(`${baseUrl}/${memo.name}`);
  assert.equal((await comments).status(), 200);
  assert.equal((await rpc("ListMemoComments", { parent: memo.name }, token)).comments.length, 1);
  handles = page.locator("article").first().locator("[data-list-reorder-handle]");
  await handles.first().waitFor();
  const detailSaved = page.waitForResponse((res) => res.url().endsWith("/memos.api.MemoService/UpdateMemo"));
  await listGesture(page, await handles.first().boundingBox(), await handles.last().boundingBox(), undefined, handles.last().locator(".."));
  assert.equal((await detailSaved).status(), 200);
  const detailContent = "- [x] green\n- [x] red\n- blue";
  assert.equal((await rpc("GetMemo", { name: memo.name }, token)).content, detailContent);
  await page.reload();
  await handles.first().waitFor();
  updates = 0;
  const remote = "- remote\n- blue\n- [ ] new task";
  const conflict = page.waitForResponse((res) => res.url().endsWith("/memos.api.MemoService/UpdateMemo") && res.status() !== 200);
  await listGesture(
    page,
    await handles.first().boundingBox(),
    await handles.last().boundingBox(),
    async () => {
      await rpc("UpdateMemo", { memo: { name: memo.name, content: remote }, updateMask: "content", expectedContent: detailContent }, token);
    },
    handles.last().locator(".."),
  );
  const rejectedResponse = await conflict;
  assert.equal(rejectedResponse.status(), 400);
  assert.equal((await rejectedResponse.json()).code, "failed_precondition");
  await page
    .getByText(/memo state changed/)
    .first()
    .waitFor();
  assert.equal((await rpc("GetMemo", { name: memo.name }, token)).content, remote);
  await page.waitForFunction(() => document.querySelector("article li")?.textContent.includes("remote"));
  await frames(page, 20);
  // APIRequestContext's direct concurrent RPC is not a page request.
  assert.equal(updates, 1, "One rejected UI write, no automatic conflict replay");
  await page.route("**/memos.api.MemoService/UpdateMemo", (route) => route.abort("failed"));
  await listGesture(page, await handles.first().boundingBox(), await handles.last().boundingBox(), undefined, handles.last().locator(".."));
  await frames(page, 90);
  assert.equal(updates, 2, "Network failure must not replay a write");
  assert.equal((await rpc("GetMemo", { name: memo.name }, token)).content, remote);
}

async function renderedScroll(page) {
  const source = Array.from({ length: 150 }, (_, i) => `- line ${i}`).join("\n");
  const { updates, moves } = await fixture(page, [source]);
  const card = page.locator('[data-memo-reorder-item="memos/audit0"]');
  const more = card.getByRole("button", { name: /Show more/ });
  if (await more.count()) await more.click();
  const first = card.locator("[data-list-reorder-handle]").first();
  await first.scrollIntoViewIfNeeded();
  const from = await first.boundingBox();
  const height = page.viewportSize().height;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2, height - 8, { steps: 8 });
  await frames(page, 90);
  console.log(
    "Scroll diagnostic",
    await page.evaluate(() => ({
      y: scrollY,
      active: document.querySelectorAll('[data-list-move-source="true"]').length,
      scrollers: [...document.querySelectorAll("*")]
        .filter((el) => /auto|scroll/.test(getComputedStyle(el).overflowY) && el.scrollHeight > el.clientHeight)
        .map((el) => ({ tag: el.tagName, class: el.className, scroll: el.scrollTop })),
    })),
  );
  await page.waitForFunction(() => window.scrollY > 600);
  assert.equal(updates.length, 0);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await frames(page);
  assert.equal(updates.length, 0, "Escape after auto-scroll must cancel the write");
  assert.equal(moves.length, 0);
  assert.equal(await card.locator('[aria-pressed="true"][data-list-reorder-handle]').count(), 0);
}

async function renderedPermissions(page) {
  await fixture(page, ["- visible\n- not writable"], { readonly: true });
  const card = page.locator('[data-memo-reorder-item="memos/audit0"]');
  assert.equal(await card.locator("article li").count(), 2);
  assert.equal(await card.locator("[data-list-reorder-handle]").count(), 0);
}

async function slotGesture(page, handle, target, side, preview = async () => {}) {
  const start = await handle.boundingBox();
  const position = async () => {
    const rect = await target.boundingBox();
    return { x: rect.x + rect.width / 2, y: side === "before" ? rect.y + 1 : rect.y + rect.height + (side === "gap" ? 1 : -1) };
  };
  const touch = process.env.MEMOS_TEST_POINTER === "touch";
  const session = touch ? await page.context().newCDPSession(page) : null;
  if (session)
    await session.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x: start.x + start.width / 2, y: start.y + start.height / 2 }],
    });
  else {
    await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
    await page.mouse.down();
  }
  // Follow the visible destination after the previous space opened; a fixed
  // pre-drag coordinate can now intentionally be an earlier insertion space.
  for (let i = 0; i < 2; i++) {
    const point = await position();
    if (session) await session.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [point] });
    else await page.mouse.move(point.x, point.y, { steps: 6 });
    await frames(page);
  }
  await preview();
  if (session) {
    await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await session.detach();
  } else await page.mouse.up();
}

async function slots(page) {
  for (const [label, source, expected, anchor, side] of [
    ["singleton-after", "- seul\n\nTexte", "Texte\n\n- seul", "p", "after"],
    ["singleton-before", "Texte\n\n- seul", "- seul\n\nTexte", "p", "before"],
    ["gap", "- A\n- B\n- C", "- B\n- A\n- C", "li:nth-child(2)", "gap"],
    ["numbered", "paragraphe\n1. A\n2. B\n3. C", "paragraphe\n1. B\n2. C\n3. A", "li:last-child", "after"],
    ["join", "- [x] A\n\nTexte\n\n- B", "Texte\n\n- B\n- [x] A", "li:last-child", "after"],
    ["subtree", "- A\n  - enfant\n\nTexte", "Texte\n\n- A\n  - enfant", "p:last-child", "after"],
    ["incompatible", "- A\n\nTexte\n\n1. B", "Texte\n\n1. B\n\n- A", "ol", "after"],
  ]) {
    const { updates, moves } = await fixture(page, [source]);
    await page.evaluate(() => document.fonts.ready);
    const card = page.locator('[data-memo-reorder-item="memos/audit0"]');
    const handle = card.locator("[data-list-reorder-handle]").first();
    const target = card.locator("article").locator(anchor).last();
    const originalItem = await handle.locator("..").boundingBox();
    const originalHeight = (await card.locator("[data-memo-content]").boundingBox()).height;
    console.log(`Checking slot ${label}`);
    const response = page.waitForResponse((res) => res.url().endsWith("/memos.api.MemoService/UpdateMemo")).catch(() => null);
    await slotGesture(page, handle, target, side, async () => {
      assert.equal(updates.length, 0);
      const slot = card.locator('[data-list-move-source="true"]');
      await slot.waitFor();
      const before = await slot.boundingBox();
      assert(Math.abs(before.height - originalItem.height) < 1, "Keep the original item's natural height");
      assert(
        Math.abs((await card.locator("[data-memo-content]").boundingBox()).height - originalHeight) < 1,
        "Preview must not enlarge the document",
      );
      assert.equal(await card.locator('[data-list-move-source="true"]').count(), 1);
      assert.equal(await page.locator("[data-list-move-ghost],[data-list-move-placeholder]").count(), 0);
      await frames(page, 15);
      const after = await slot.boundingBox();
      assert(Math.abs(before.y - after.y) < 1, "Stationary pointer must keep the original item stable");
      if (process.env.PW_ARTIFACT_DIR && label === "singleton-after")
        await page.screenshot({
          path: path.join(
            process.env.PW_ARTIFACT_DIR,
            `slots-${process.env.MEMOS_TEST_THEME || "default"}-${process.env.MEMOS_TEST_POINTER || "mouse"}-${process.env.MEMOS_TEST_DIRECTION || "ltr"}.png`,
          ),
        });
    });
    assert.equal((await response)?.status(), 200, label);
    await frames(page);
    assert.equal(updates.length, 1, label);
    assert.equal(updates[0].memo.content, expected, label);
    assert.equal(updates[0].expectedContent, source);
    assert.equal(moves.length, 0);
    assert.equal(await page.locator("[data-list-move-placeholder],[data-list-move-ghost]").count(), 0);
  }
}

async function editorSlots(page) {
  await fixture(page);
  const editor = page.locator('.cm-content[contenteditable="true"]').first();
  for (const [source, expected, side] of [
    ["- seul\n\nTexte", "Texte\n\n- seul", "after"],
    ["Texte\n\n- seul", "- seul\n\nTexte", "before"],
  ]) {
    await editor.fill(source);
    await editor.press("Control+Home");
    await frames(page);
    await observeEditor(page);
    const handle = page.locator(".cm-list-reorder-handle").first();
    assert.equal(await page.locator(".cm-list-reorder-handle").count(), 1);
    await slotGesture(page, handle, page.locator(".cm-line").filter({ hasText: /^Texte$/ }), side, async () => {
      assert.equal(await page.evaluate(() => window.auditChanges), 0);
      assert(await page.locator(".cm-list-move-hidden").count());
      const slot = await page.locator("[data-list-move-item]").boundingBox();
      assert(slot.height > 0);
      assert.equal(await page.locator(".cm-list-reorder-target,[data-list-move-ghost]").count(), 0);
      if (process.env.PW_ARTIFACT_DIR)
        await page.screenshot({
          path: path.join(
            process.env.PW_ARTIFACT_DIR,
            `editor-slots-${process.env.MEMOS_TEST_THEME || "default"}-${process.env.MEMOS_TEST_POINTER || "mouse"}-${process.env.MEMOS_TEST_DIRECTION || "ltr"}-${side}.png`,
          ),
        });
    });
    await frames(page);
    assert.equal(await page.evaluate(() => window.auditEditor.state.doc.toString()), expected);
    assert.equal(await page.evaluate(() => window.auditChanges), 1);
    await editor.focus();
    await page.keyboard.press("Control+z");
    await frames(page);
    assert.equal(await page.evaluate(() => window.auditEditor.state.doc.toString()), source);
  }
  await editor.fill("- premier\nnormal");
  await frames(page);
  assert.equal(await page.locator(".cm-list-reorder-handle").count(), 1);
  await editor.fill("- premier\n- deuxième");
  await frames(page);
  assert.equal(await page.locator(".cm-list-reorder-handle").count(), 2);
}

async function movingItem(page) {
  const source =
    "- [x] Une tâche assez longue pour vérifier que tout le texte reste visible quand on la déplace dans la note\n  - enfant attaché\n- voisin\n\nTexte final";
  const { updates } = await fixture(page, [source]);
  await page.evaluate(() => document.fonts.ready);
  const card = page.locator('[data-memo-reorder-item="memos/audit0"]');
  await card.locator("[data-list-reorder-handle]").first().waitFor();
  await page.evaluate(() => {
    window.auditDragTrace = [];
    for (const type of ["pointerdown", "pointercancel", "lostpointercapture", "blur"])
      window.addEventListener(
        type,
        (event) =>
          window.auditDragTrace.push({ type, target: event.target instanceof Element ? event.target.outerHTML.slice(0, 300) : "window" }),
        true,
      );
  });
  const session = process.env.MEMOS_TEST_POINTER === "touch" ? await page.context().newCDPSession(page) : null;
  const down = async (rect) => {
    const point = { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
    if (session) await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });
    else {
      await page.mouse.move(point.x, point.y);
      await page.mouse.down();
    }
    return point;
  };
  const move = async (point) => {
    if (session) await session.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [point] });
    else await page.mouse.move(point.x, point.y, { steps: 8 });
    await frames(page);
  };
  const cancel = async () => {
    await page.keyboard.press("Escape");
    if (session) await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    else await page.mouse.up();
    await frames(page);
  };
  const handle = card.locator("[data-list-reorder-handle]").first();
  const original = await handle.locator("..").boundingBox();
  await handle.focus();
  await page.evaluate(() => {
    window.auditTaskDOM = [...document.querySelectorAll("[data-memo-content] li")];
  });
  const point = await down(await handle.boundingBox());
  const distance = original.height + 40;
  await move({ x: point.x, y: point.y + distance });
  if (!(await card.locator('[data-list-move-source="true"]').count())) {
    console.log("Missing drag source", await page.evaluate(() => window.auditDragTrace));
    if (process.env.PW_ARTIFACT_DIR) await page.screenshot({ path: path.join(process.env.PW_ARTIFACT_DIR, "missing-drag-source.png") });
    assert.fail("The pointer gesture did not activate the reading source");
  }
  const lifted = await card.locator('[data-list-move-source="true"]').boundingBox();
  assert(Math.abs(lifted.y - original.y - distance) < 1, "The item itself must follow the grabbed point");
  assert(Math.abs(lifted.width - original.width) < 1);
  assert(Math.abs(lifted.height - original.height) < 1);
  assert(
    await page.evaluate(() => window.auditTaskDOM.every((node, i) => document.querySelectorAll("[data-memo-content] li")[i] === node)),
  );
  assert.equal(await page.locator("[data-list-move-placeholder],[data-list-move-ghost],[data-list-move-item]").count(), 0);
  if (process.env.PW_ARTIFACT_DIR)
    await page.screenshot({
      path: path.join(
        process.env.PW_ARTIFACT_DIR,
        `moving-item-reading-${process.env.MEMOS_TEST_THEME}-${process.env.MEMOS_TEST_POINTER}-${process.env.MEMOS_TEST_DIRECTION}.png`,
      ),
    });
  await cancel();
  assert.equal(updates.length, 0);
  assert(await handle.evaluate((element) => element === document.activeElement), "Escape restores focus to the original handle");
  assert.equal(await card.getByRole("checkbox").first().isChecked(), true);

  const editor = page.locator('.cm-content[contenteditable="true"]').first();
  await editor.fill(source);
  await editor.press("Control+Home");
  await frames(page);
  await observeEditor(page);
  const from = await page.evaluate(() => {
    const view = window.auditEditor,
      itemEnd = view.state.doc.toString().indexOf("\n- voisin");
    return {
      top: view.documentTop + view.lineBlockAt(0).top,
      height: view.lineBlockAt(itemEnd).bottom - view.lineBlockAt(0).top,
      documentHeight: view.contentHeight,
    };
  });
  const editorHandle = page.locator(".cm-list-reorder-handle").first();
  await editorHandle.focus();
  const editorPoint = await down(await editorHandle.boundingBox());
  await move({ x: editorPoint.x, y: editorPoint.y + from.height + 40 });
  const preview = page.locator("[data-list-move-item]");
  const bounds = await preview.boundingBox();
  assert(Math.abs(bounds.y - from.top - from.height - 40) < 1);
  assert(Math.abs(bounds.height - from.height) < 2, "Preview must keep natural wrapping and height");
  assert((await preview.innerText()).includes("enfant attaché"));
  assert.equal(await page.locator(".cm-list-reorder-target,[data-list-move-placeholder],[data-list-move-ghost]").count(), 0);
  assert.equal(await page.evaluate(() => window.auditEditor.state.doc.toString()), source);
  assert.equal(await page.evaluate(() => window.auditChanges), 0);
  assert(Math.abs((await page.evaluate(() => window.auditEditor.contentHeight)) - from.documentHeight) < 1);
  if (process.env.PW_ARTIFACT_DIR)
    await page.screenshot({
      path: path.join(
        process.env.PW_ARTIFACT_DIR,
        `moving-item-editor-${process.env.MEMOS_TEST_THEME}-${process.env.MEMOS_TEST_POINTER}-${process.env.MEMOS_TEST_DIRECTION}.png`,
      ),
    });
  await cancel();
  assert.equal(await page.locator("[data-list-move-item],.cm-list-move-hidden").count(), 0);
  assert(await editorHandle.evaluate((element) => element === document.activeElement), "Escape restores the editor handle focus");
  assert.equal(await page.evaluate(() => window.auditChanges), 0);
  if (session) await session.detach();
}

async function dragBoundaries(page) {
  const selected = process.env.MEMOS_BOUNDARY_CASE;
  const begin = async (handle) => {
    const rect = await handle.boundingBox();
    const point = { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
    const session = process.env.MEMOS_TEST_POINTER === "touch" ? await page.context().newCDPSession(page) : null;
    if (session) await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });
    else {
      await page.mouse.move(point.x, point.y);
      await page.mouse.down();
    }
    return {
      point,
      async move(y) {
        if (session) await session.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: point.x, y }] });
        else await page.mouse.move(point.x, y, { steps: 8 });
        await frames(page);
      },
      async cancel() {
        await page.keyboard.press("Escape");
        if (session) {
          await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
          await session.detach();
        } else await page.mouse.up();
        await frames(page);
      },
    };
  };
  if (!selected || selected === "clip") {
    await fixture(page, [Array.from({ length: 80 }, (_, i) => `- ligne ${i}`).join("\n")], { compact: true });
    const card = page.locator('[data-memo-reorder-item="memos/audit0"]');
    await card.getByRole("button", { name: /Show more/ }).waitFor();
    const handle = card.locator("[data-list-reorder-handle]").first();
    const edge = await handle.evaluate((element) => {
      for (let parent = element.parentElement; parent; parent = parent.parentElement) {
        if (getComputedStyle(parent).overflowY === "hidden" && parent.scrollHeight > parent.clientHeight)
          return parent.getBoundingClientRect().bottom;
      }
      throw new Error("Expected a collapsed memo");
    });
    const gesture = await begin(handle);
    await gesture.move(edge - 4);
    const ratio = await card.locator('[data-list-move-source="true"]').evaluate(
      (element) =>
        new Promise((resolve) => {
          const observer = new IntersectionObserver((entries) => {
            resolve(entries[0].intersectionRatio);
            observer.disconnect();
          });
          observer.observe(element);
        }),
    );
    console.log("Collapsed source intersection", ratio);
    await gesture.cancel();
    assert(ratio > 0.99, "The original item must not be clipped by the collapsed card");
  }
  if (!selected || selected === "scroll") {
    const source =
      Array.from({ length: 25 }, (_, i) => `- ligne ${i}`).join("\n") +
      "\n- grand item\n" +
      Array.from({ length: 10 }, () => "  continuation de l’élément").join("\n");
    await fixture(page, [source]);
    const card = page.locator('[data-memo-reorder-item="memos/audit0"]');
    const more = card.getByRole("button", { name: /Show more/ });
    if (await more.count()) await more.click();
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await frames(page);
    const initial = await page.evaluate(() => ({ height: document.documentElement.scrollHeight, scroll: window.scrollY }));
    const gesture = await begin(card.locator("[data-list-reorder-handle]").last());
    await gesture.move(page.viewportSize().height - 8);
    await frames(page, 40);
    const during = await page.evaluate(() => ({ height: document.documentElement.scrollHeight, scroll: window.scrollY }));
    console.log("End-of-document scroll", { initial, during });
    await gesture.cancel();
    assert(during.height <= initial.height + 1, "Moving the source must not inflate scrollHeight");
    assert(during.scroll <= initial.scroll + 1, "Auto-scroll must stop at the neutral document end");
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollHeight),
      initial.height,
      "Cancel restores the neutral scrolling extent",
    );
  }
  if (!selected || selected === "virtual") {
    await fixture(page);
    const source =
      "- parent\n" +
      Array.from({ length: 85 }, (_, i) => `  - enfant ${i}`).join("\n") +
      "\n" +
      Array.from({ length: 80 }, (_, i) => `- après ${i}`).join("\n");
    const editor = page.locator('.cm-content[contenteditable="true"]').first();
    await editor.fill(source);
    await editor.press("Control+Home");
    await frames(page);
    await observeEditor(page);
    const origin = await page.evaluate(() => {
      const view = window.auditEditor,
        text = view.state.doc.toString();
      window.auditNeutralDragLines = new Map(
        Array.from({ length: view.state.doc.lines }, (_, i) => {
          const line = view.state.doc.line(i + 1),
            block = view.lineBlockAt(line.from);
          return [line.from, { top: block.top, bottom: block.bottom }];
        }),
      );
      return {
        height: view.lineBlockAt(text.indexOf("\n- après 0")).bottom - view.lineBlockAt(0).top,
        target: text.indexOf("- après 45"),
        documentHeight: view.contentHeight,
      };
    });
    assert(origin.height > 1200, "Exercise a source taller than CodeMirror's virtualization margin");
    const gesture = await begin(page.locator(".cm-list-reorder-handle").first());
    await page.evaluate(({ target }) => {
      const view = window.auditEditor;
      view.scrollDOM.scrollTop = view.documentTop + view.scrollDOM.scrollTop + view.lineBlockAt(target).top - 360;
    }, origin);
    await frames(page);
    await gesture.move(360);
    await page.locator("[data-list-move-item][data-list-move-slot]").waitFor();
    const target = await page.locator("[data-list-move-item]").getAttribute("data-list-move-slot");
    const projection = await page.evaluate(
      ({ height, slot }) => {
        const view = window.auditEditor,
          match = /:(\d+):(before|after)$/.exec(slot),
          position = Number(match[1]);
        const at = window.auditNeutralDragLines.get(position)[match[2] === "before" ? "top" : "bottom"];
        const line = view.state.doc.lineAt(position);
        const expected = view.state.doc.line(Math.max(1, line.number - 1)).text;
        view.scrollDOM.scrollTop = view.documentTop + view.scrollDOM.scrollTop + at - height - 100;
        return { expected, slot };
      },
      { height: origin.height, slot: target },
    );
    await frames(page);
    await gesture.move(150);
    await frames(page, 10);
    const visible = await page
      .locator(".cm-content .cm-line")
      .evaluateAll(
        (lines, expected) =>
          lines
            .filter((line) => line.textContent === expected)
            .map((line) => ({ text: line.textContent, top: line.getBoundingClientRect().top })),
        projection.expected,
      );
    console.log("Projected neighbor", { projection, visible });
    const scroller = await page.locator(".cm-scroller").first().boundingBox();
    assert(
      visible.some((line) => line.top >= scroller.y && line.top < scroller.y + scroller.height),
      "Projected neighbor must actually occupy the visible viewport",
    );
    assert(
      Math.abs((await page.evaluate(() => window.auditEditor.contentHeight)) - origin.documentHeight) < 1,
      "Layout projection conserves document height",
    );
    await gesture.cancel();
    assert(visible.length, "A neighbor painted inside the viewport must not be missing due to canonical virtualization");
    assert.equal(await page.evaluate(() => window.auditEditor.state.doc.toString()), source);
    assert.equal(await page.evaluate(() => window.auditChanges), 0);
    assert.equal(await page.locator(".cm-list-move-space,.cm-list-move-hidden,[data-list-move-item]").count(), 0);
  }
}

(async () => {
  const browser = await chromium.launch({ headless: !process.env.DISPLAY });
  try {
    const width = Number(process.env.MEMOS_TEST_WIDTH || 1440);
    const page = await browser.newPage({ viewport: { width, height: 900 }, hasTouch: process.env.MEMOS_TEST_POINTER === "touch" });
    if (process.env.MEMOS_TEST_THEME === "system") await page.emulateMedia({ colorScheme: "dark" });
    await page.addInitScript(
      ({ theme }) => {
        if (theme) localStorage.setItem("memos-theme", theme);
      },
      { theme: process.env.MEMOS_TEST_THEME },
    );
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => {
      if (message.type() === "error" && /TypeError|Reading the editor layout|RangeError/.test(message.text())) errors.push(message.text());
    });
    const scenarios = {
      card,
      capture,
      empty: emptyList,
      live,
      gutter,
      rendered,
      "rendered-cases": renderedCases,
      "live-rendered": liveRendered,
      "rendered-scroll": renderedScroll,
      "rendered-permissions": renderedPermissions,
      slots,
      "editor-slots": editorSlots,
      "moving-item": movingItem,
      "drag-boundaries": dragBoundaries,
    };
    assert(only in scenarios, "Unknown scenario");
    await scenarios[only](page);
    if (process.env.MEMOS_TEST_THEME === "system") {
      await page.emulateMedia({ colorScheme: "light" });
      await page.waitForFunction(() => document.documentElement.dataset.theme === "default");
    }
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "Horizontal overflow");
    assert.deepEqual(errors, [], "Browser JavaScript errors");
    console.log(`PASS ${only} (${only.startsWith("live") ? "real local backend" : "mocked RPCs, native pointer"})`);
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
