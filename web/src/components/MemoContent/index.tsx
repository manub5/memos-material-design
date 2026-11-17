import { memo, useRef } from "react";
import { useContentSearchTerms } from "@/contexts/MemoFilterContext";
import { cn } from "@/lib/utils";
import { useTranslate } from "@/utils/i18n";
import { ListMoveFeedback } from "./ListMoveFeedback";
import { ListReorderContext } from "./ListReorderContext";
import { MemoMarkdownRenderer } from "./MemoMarkdownRenderer";
import { useResolvedMentionUsernames } from "./MentionResolutionContext";
import type { MemoContentProps } from "./types";
import { useRenderedListReorder } from "./useRenderedListReorder";
import { useSearchMatchHighlight } from "./useSearchMatchHighlight";
import "./list-move.css";

// Stateless markdown renderer. Truncation is not this component's concern — compact cards
// are bounded by ClampedSection around the whole memo body; `compact` here only informs
// the renderer (e.g. footnote links navigate to the detail page instead of scrolling,
// since a collapsed card may hide the target).
const MemoContent = (props: MemoContentProps) => {
  const t = useTranslate();
  const { className, contentClassName, content, attachments, onClick, onDoubleClick } = props;
  const resolvedMentionUsernames = useResolvedMentionUsernames(content);
  // Whatever the page's search matched is painted here, without altering the rendered tree.
  const contentRef = useRef<HTMLDivElement>(null);
  useSearchMatchHighlight(contentRef, useContentSearchTerms());
  const reorder = useRenderedListReorder(content, props.listReorder);

  return (
    <div className={`w-full flex flex-col justify-start items-start text-foreground ${className || ""}`}>
      <div
        ref={contentRef}
        data-memo-content
        data-memo-name={props.memoName}
        className={cn(
          "relative w-full max-w-full wrap-break-word text-base leading-6",
          "[&>*:first-child]:mt-0 [&>*:last-child]:mb-0",
          "[&_.katex-display]:max-w-full",
          "[&_.katex-display]:overflow-x-auto",
          "[&_.katex-display]:overflow-y-hidden",
          // Footnotes: quiet GitHub-style footer — thin separator, smaller muted text, unobtrusive links.
          "[&_.footnotes]:mt-4 [&_.footnotes]:border-t [&_.footnotes]:border-border [&_.footnotes]:pt-2",
          "[&_.footnotes]:text-sm [&_.footnotes]:text-muted-foreground",
          // GitHub renders footnote ref/backref links without an underline (underline on hover only).
          "[&_[data-footnote-ref]]:no-underline [&_[data-footnote-ref]:hover]:underline",
          "[&_.data-footnote-backref]:no-underline [&_.data-footnote-backref:hover]:underline",
          contentClassName,
        )}
        onMouseUp={onClick}
        onDoubleClick={onDoubleClick}
        onPointerDown={reorder.onPointerDown}
      >
        <ListReorderContext.Provider value={reorder.value}>
          <MemoMarkdownRenderer
            moveIndex={reorder.value?.index}
            content={content}
            attachments={attachments}
            resolvedMentionUsernames={resolvedMentionUsernames}
            memoName={props.memoName}
            parentPage={props.parentPage}
            compact={Boolean(props.compact)}
          />
        </ListReorderContext.Provider>
        <ListMoveFeedback preview={reorder.feedback} label={t("editor.reorder-list-drop-target")} />
      </div>
    </div>
  );
};

export default memo(MemoContent);
