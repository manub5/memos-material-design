import { GripVerticalIcon } from "lucide-react";
import { Children, cloneElement, isValidElement, type ReactElement, type ReactNode, useContext } from "react";
import { markdownStyles } from "@/lib/markdownStyles";
import { cn } from "@/lib/utils";
import { useTranslate } from "@/utils/i18n";
import { TASK_LIST_CLASS, TASK_LIST_ITEM_CLASS } from "../constants";
import { ListReorderContext } from "../ListReorderContext";
import { NestedMarkdownRenderContext } from "../MarkdownRenderContext";
import type { ReactMarkdownProps } from "./types";

interface TaskListChildProps {
  children?: ReactNode;
  node?: {
    tagName?: string;
    properties?: {
      type?: unknown;
    };
  };
  type?: string;
}

const isCheckboxInput = (child: ReactNode): child is ReactElement<TaskListChildProps> => {
  return (
    isValidElement<TaskListChildProps>(child) && (child.props.type === "checkbox" || child.props.node?.properties?.type === "checkbox")
  );
};

const isParagraphElement = (child: ReactNode): child is ReactElement<TaskListChildProps> => {
  return isValidElement<TaskListChildProps>(child) && (child.type === "p" || child.props.node?.tagName === "p");
};

const splitTaskListItemChildren = (children: ReactNode) => {
  let checkbox: ReactNode;
  const content: ReactNode[] = [];

  Children.toArray(children).forEach((child) => {
    if (!checkbox && isCheckboxInput(child)) {
      checkbox = child;
      return;
    }

    if (!checkbox && isParagraphElement(child)) {
      const paragraphChildren: ReactNode[] = [];

      Children.toArray(child.props.children).forEach((paragraphChild) => {
        if (!checkbox && isCheckboxInput(paragraphChild)) {
          checkbox = paragraphChild;
          return;
        }
        paragraphChildren.push(paragraphChild);
      });

      if (checkbox) {
        if (paragraphChildren.length > 0) {
          content.push(cloneElement(child, undefined, ...paragraphChildren));
        }
        return;
      }
    }

    content.push(child);
  });

  return { checkbox, content };
};

interface ListProps extends React.HTMLAttributes<HTMLUListElement | HTMLOListElement>, ReactMarkdownProps {
  ordered?: boolean;
  children: React.ReactNode;
}

/**
 * List component for both regular and task lists (GFM)
 * Detects task lists via the "contains-task-list" class added by remark-gfm
 */
export const List = ({ ordered, children, className, node: _node, ...domProps }: ListProps) => {
  const Component = ordered ? "ol" : "ul";
  const isTaskList = className?.includes(TASK_LIST_CLASS);
  const listClass = isTaskList ? markdownStyles.taskList : ordered ? markdownStyles.orderedList : markdownStyles.bulletList;

  return (
    <Component className={cn(listClass, className)} {...domProps}>
      {children}
    </Component>
  );
};

interface ListItemProps extends React.LiHTMLAttributes<HTMLLIElement>, ReactMarkdownProps {
  children: React.ReactNode;
}

/**
 * List item component for both regular and task list items
 * Detects task items via the "task-list-item" class added by remark-gfm
 */
export const ListItem = ({ children, className, node, ...domProps }: ListItemProps) => {
  const reorder = useContext(ListReorderContext);
  const t = useTranslate();
  const start = node?.position?.start.offset;
  const end = node?.position?.end.offset;
  // Require exact AST boundaries, including indentation for nested source items.
  const item =
    start === undefined
      ? undefined
      : reorder?.index.items.find(
          (entry) => entry.to === end && entry.from <= start && /^[ \t]*$/.test(reorder.index.source.slice(entry.from, start)),
        );
  const control = item && reorder && (
    <>
      <button
        type="button"
        data-list-reorder-handle={item.from}
        aria-label={t("editor.reorder-list-item")}
        aria-pressed={reorder.activeFrom === item.from}
        disabled={reorder.pending}
        className="absolute start-0 top-0 flex h-6 w-6 touch-none select-none items-center justify-center rounded-sm text-muted-foreground hover:bg-accent hover:text-accent-foreground focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-40 cursor-grab aria-pressed:cursor-grabbing aria-pressed:bg-accent"
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
        }}
        onMouseUp={(event) => event.stopPropagation()}
        onDoubleClick={(event) => event.stopPropagation()}
      >
        <GripVerticalIcon className="size-4 pointer-events-none" />
      </button>
    </>
  );
  const reorderClass = item && "relative min-h-6 ps-7";
  const isTaskListItem = className?.includes(TASK_LIST_ITEM_CLASS);

  if (isTaskListItem) {
    const { checkbox, content } = splitTaskListItemChildren(children);

    return (
      <li
        className={cn(markdownStyles.taskListItem, className, reorderClass)}
        {...domProps}
        data-list-reorder-from={item?.from}
        data-list-move-source={item && reorder?.activeFrom === item.from ? "true" : undefined}
      >
        {control}
        <NestedMarkdownRenderContext>
          {checkbox}
          <div className={markdownStyles.taskItemContent}>{content}</div>
        </NestedMarkdownRenderContext>
      </li>
    );
  }

  return (
    <li
      className={cn(markdownStyles.listItem, className, reorderClass)}
      {...domProps}
      data-list-reorder-from={item?.from}
      data-list-move-source={item && reorder?.activeFrom === item.from ? "true" : undefined}
    >
      {control}
      <NestedMarkdownRenderContext>{children}</NestedMarkdownRenderContext>
    </li>
  );
};
