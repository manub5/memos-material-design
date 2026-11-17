import copy from "copy-to-clipboard";
import type { Root, RootContent } from "hast";
import { CheckIcon, CopyIcon } from "lucide-react";
import { isValidElement, type ReactElement, type ReactNode, useEffect, useState } from "react";
import rehypeRaw from "rehype-raw";
import { unified } from "unified";
import { useAuth } from "@/contexts/AuthContext";
import { cn } from "@/lib/utils";
import { getThemeWithFallback, resolveTheme } from "@/utils/theme";
import { ensureHighlightTheme, highlightCode, isPlainTextLanguage } from "./highlight";
import { MermaidBlock } from "./MermaidBlock";
import type { ReactMarkdownProps } from "./markdown/types";
import { extractCodeContent, extractLanguage } from "./utils";

interface CodeBlockProps extends ReactMarkdownProps {
  children?: ReactNode;
  className?: string;
}

export const CodeBlock = ({ children, className, node: _node, ...props }: CodeBlockProps) => {
  const moveAnchors = Object.fromEntries(
    Object.entries(props).filter(([name, value]) => /^data-list-move-block-(start|end)$/.test(name) && typeof value === "string"),
  );
  const codeElement = isValidElement(children) ? (children as ReactElement<{ className?: string }>) : null;
  const codeClassName = codeElement?.props.className || "";
  const codeContent = extractCodeContent(children);
  const language = extractLanguage(codeClassName);

  // If it's a mermaid block, render with MermaidBlock component
  if (language === "mermaid") {
    return (
      <pre className="relative" {...moveAnchors}>
        <MermaidBlock className={cn(className)} {...props}>
          {children}
        </MermaidBlock>
      </pre>
    );
  }

  // Keying on the inputs remounts the block when they change, so highlight state
  // can never be shown against a different code content.
  return (
    <HighlightedCodeBlock key={`${language}\u0000${codeContent}`} codeContent={codeContent} language={language} moveAnchors={moveAnchors} />
  );
};

interface HighlightedCodeBlockProps {
  codeContent: string;
  language: string;
  moveAnchors?: Record<string, unknown>;
}

const highlightParser = unified().use(rehypeRaw).freeze();

/** Highlight output is data: only text and inert syntax spans become React nodes. */
function renderHighlight(html: string, source: string): ReactNode {
  const tree = highlightParser.runSync({ type: "root", children: [{ type: "raw", value: html }] } satisfies Root);
  const isHighlightNode = (node: RootContent): boolean =>
    node.type === "text" || (node.type === "element" && node.tagName === "span" && node.children.every(isHighlightNode));
  if (!tree.children.every(isHighlightNode)) return source;
  const renderNode = (node: RootContent): ReactNode => {
    if (node.type === "text") return node.value;
    if (node.type !== "element") return null;
    const classes = Array.isArray(node.properties.className) ? node.properties.className : [];
    const className = classes.filter((value) => typeof value === "string" && /^(?:hljs-[\w-]+|[a-z][\w-]*_+)$/.test(value)).join(" ");
    return (
      <span key={node.position?.start.offset} className={className || undefined}>
        {node.children.map(renderNode)}
      </span>
    );
  };
  return tree.children.map(renderNode);
}

const HighlightedCodeBlock = ({ codeContent, language, moveAnchors }: HighlightedCodeBlockProps) => {
  const { userGeneralSetting } = useAuth();
  const [copied, setCopied] = useState(false);
  const [highlightedCode, setHighlightedCode] = useState<ReactNode>();
  const renderedCode = highlightedCode ?? codeContent;

  const theme = getThemeWithFallback(userGeneralSetting?.theme);
  const resolvedTheme = resolveTheme(theme);
  const isDarkTheme = resolvedTheme.includes("dark");

  useEffect(() => {
    if (isPlainTextLanguage(language)) {
      return;
    }

    void ensureHighlightTheme(isDarkTheme);
  }, [isDarkTheme, language]);

  useEffect(() => {
    if (isPlainTextLanguage(language)) {
      // React renders the plain source as text; skip the async round-trip.
      return;
    }

    let cancelled = false;

    void highlightCode(codeContent, language)
      .then((value) => {
        if (!cancelled) {
          setHighlightedCode(renderHighlight(value, codeContent));
        }
      })
      .catch(() => {
        // Keep the plain-text fallback when a language chunk cannot load.
      });

    return () => {
      cancelled = true;
    };
  }, [codeContent, language]);

  const handleCopy = async () => {
    try {
      // Try native clipboard API first (requires HTTPS or localhost)
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(codeContent);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      } else {
        // Fallback to copy-to-clipboard library for non-secure contexts
        const success = await copy(codeContent);
        if (success) {
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        } else {
          console.error("Failed to copy code");
        }
      }
    } catch (err) {
      // If native API fails, try fallback
      console.warn("Native clipboard failed, using fallback:", err);
      const success = await copy(codeContent);
      if (success) {
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      } else {
        console.error("Failed to copy code:", err);
      }
    }
  };

  return (
    <pre className="relative my-0 mb-2 rounded-lg border border-border bg-muted/20 overflow-hidden" {...moveAnchors}>
      {/* Header with language label and copy button */}
      <div className="flex items-center justify-between px-2 py-1 border-b border-border bg-muted/30">
        <span className="text-xs text-foreground select-none">{language || "text"}</span>
        <button
          onClick={handleCopy}
          className={cn(
            "inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-xs",
            "transition-colors duration-200",
            "hover:bg-accent active:scale-95",
            copied ? "text-primary" : "text-muted-foreground hover:text-foreground",
          )}
          aria-label={copied ? "Copied" : "Copy code"}
          title={copied ? "Copied!" : "Copy code"}
        >
          {copied ? (
            <>
              <CheckIcon className="w-3.5 h-3.5" />
              <span>Copied</span>
            </>
          ) : (
            <>
              <CopyIcon className="w-3.5 h-3.5" />
              <span>Copy</span>
            </>
          )}
        </button>
      </div>

      {/* Code content */}
      <div className="overflow-x-auto">
        <code className={cn("block px-3 py-2 text-sm leading-relaxed", `language-${language}`)}>{renderedCode}</code>
      </div>
    </pre>
  );
};
