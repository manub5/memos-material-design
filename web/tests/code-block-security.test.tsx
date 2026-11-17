import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CodeBlock } from "@/components/MemoContent/CodeBlock";

const highlighter = vi.hoisted(() => ({ highlightCode: vi.fn(), ensureHighlightTheme: vi.fn() }));
const clipboard = vi.hoisted(() => ({ copy: vi.fn(() => true) }));
vi.mock("copy-to-clipboard", () => ({ default: clipboard.copy }));
vi.mock("@/components/MemoContent/highlight", () => ({
  ...highlighter,
  isPlainTextLanguage: (language: string) => language === "text",
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ userGeneralSetting: { theme: "default" } }) }));
beforeEach(() => vi.clearAllMocks());

function renderCode(source: string, language = "js") {
  return render(
    <CodeBlock>
      <code className={`language-${language}`}>{source}</code>
    </CodeBlock>,
  );
}

describe("code block rendering security", () => {
  it.each([
    '<img src="https://example.invalid/pixel" onerror="alert(1)">',
    '<svg onload="alert(1)"><script>alert(1)</script></svg>',
    '<a href="javascript:alert(1)">unsafe</a>',
  ])("falls back to literal source for unexpected highlighter elements: %s", async (html) => {
    highlighter.highlightCode.mockResolvedValue(html);
    const { container } = renderCode("const safe = 1;");
    await waitFor(() => expect(highlighter.highlightCode).toHaveBeenCalled());
    await waitFor(() => {
      expect(container.querySelector("code")?.textContent).toBe("const safe = 1;");
      expect(container.querySelector("code img, code svg, code script, code a")).toBeNull();
    });
  });

  it("keeps highlighting spans but drops handlers, IDs, styles and unrelated classes", async () => {
    highlighter.highlightCode.mockResolvedValue(
      '<span class="hljs-title function_ fixed" id="injected" onclick="alert(1)" style="position:fixed">name</span>',
    );
    const { container } = renderCode("name");
    await waitFor(() => expect(container.querySelector("code span")).not.toBeNull());
    const span = container.querySelector("code span")!;
    expect(span.getAttributeNames()).toEqual(["class"]);
    expect(span.getAttribute("class")).toBe("hljs-title function_");
    expect(span.textContent).toBe("name");
  });

  it("preserves entities, nested scopes, whitespace and the original clipboard payload", async () => {
    const source = '  "<tag>&"\nnext';
    highlighter.highlightCode.mockResolvedValue(
      '  <span class="hljs-string">&quot;<span class="hljs-subst">&lt;tag&gt;&amp;</span>&quot;</span>\nnext',
    );
    const { container } = renderCode(source);
    await waitFor(() => expect(container.querySelector(".hljs-subst")).not.toBeNull());
    expect(container.querySelector("code")?.textContent).toBe(source);
    fireEvent.click(screen.getByRole("button", { name: "Copy code" }));
    await waitFor(() => expect(clipboard.copy).toHaveBeenCalledExactlyOnceWith(source));
  });

  it("renders plain source as text rather than HTML or Markdown", () => {
    const source = '# Heading\n<img src=x onerror="alert(1)"> & <span>literal</span>';
    const { container } = renderCode(source, "text");
    expect(container.querySelector("code")?.textContent).toBe(source);
    expect(container.querySelector("code img, code span, code h1")).toBeNull();
  });
});
