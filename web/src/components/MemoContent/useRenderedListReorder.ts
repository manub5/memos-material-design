import { type PointerEvent as ReactPointerEvent, useLayoutEffect, useMemo, useRef, useState } from "react";
import { pickListDropSlot } from "@/utils/list-drop-slots";
import { createListMoveIndex, type ListMoveChange, type ListMoveSlot, moveListItem } from "@/utils/list-move";
import type { ListMovePreview } from "./ListMoveFeedback";
import type { RenderedListReorderContextValue } from "./ListReorderContext";
import type { MemoContentProps } from "./types";

interface PreviewState {
  activeFrom: number;
  target?: { slotId: string };
  feedback: ListMovePreview;
}

/** The task DOM stays in source order; only presentation opens an insertion space. */
export function useRenderedListReorder(content: string, options?: MemoContentProps["listReorder"]) {
  const enabled = Boolean(options);
  const index = useMemo(() => (enabled ? createListMoveIndex(content) : null), [content, enabled]);
  const latest = useRef({ content, options });
  latest.current = { content, options };
  const cleanup = useRef<(() => void) | null>(null);
  const [preview, setPreview] = useState<PreviewState | null>(null);
  useLayoutEffect(() => () => cleanup.current?.(), [content, enabled, options?.pending]);

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    const handle = (event.target as Element).closest<HTMLElement>("[data-list-reorder-handle]");
    if (!handle || !index || !options || options.pending || event.isPrimary === false || event.button !== 0) return;
    const from = Number(handle.dataset.listReorderHandle);
    const item = index.items.find((item) => item.from === from);
    if (!item) return;
    event.preventDefault();
    event.stopPropagation();
    cleanup.current?.();
    const root = event.currentTarget,
      owner = root.ownerDocument,
      win = owner.defaultView!;
    const source = handle.closest<HTMLElement>("li")!;
    const text = source.textContent?.trim() ?? "";
    const id = event.pointerId,
      startX = event.clientX,
      startY = event.clientY;
    let x = startX,
      y = startY,
      active = false,
      frame = 0;
    let destination: ListMoveSlot | undefined;
    let gap:
      | { element: HTMLElement; property: string; value: string; priority: string; rect: DOMRect; height: number; beforeValue: string }
      | undefined;
    const cache = new Map<string, ListMoveChange | null>();
    const current = () => latest.current.content === content && latest.current.options && !latest.current.options.pending;
    const restoreGap = () => {
      if (!gap) return;
      if (gap.value) gap.element.style.setProperty(gap.property, gap.value, gap.priority);
      else gap.element.style.removeProperty(gap.property);
      if (gap.beforeValue) gap.element.style.setProperty("--list-move-before-space", gap.beforeValue);
      else gap.element.style.removeProperty("--list-move-before-space");
      gap = undefined;
    };
    const anchor = (slot: ListMoveSlot) => {
      let element =
        slot.kind === "item"
          ? root.querySelector<HTMLElement>(`li[data-list-reorder-from="${slot.from}"]`)
          : root.querySelector<HTMLElement>(
              slot.side === "before" ? `[data-list-move-block-start="${slot.from}"]` : `[data-list-move-block-end="${slot.to}"]`,
            );
      // Tables/code may have a presentation wrapper. Space belongs outside that
      // wrapper, not inside an opaque table cell or horizontal scroller.
      if (slot.kind === "block") while (element?.parentElement && element.parentElement !== root) element = element.parentElement;
      return element;
    };
    const isVisible = (element: HTMLElement, at: number) => {
      if (!element.getBoundingClientRect().height) return false;
      for (let parent = element.parentElement; parent; parent = parent.parentElement) {
        if (/(hidden|clip|auto|scroll)/.test(win.getComputedStyle(parent).overflowY)) {
          const bounds = parent.getBoundingClientRect();
          if (at < bounds.top - 1 || at > bounds.bottom + 1) return false;
        }
      }
      return at >= 0 && at <= win.innerHeight;
    };
    const feedback = (rect?: DOMRect, height = 0) => {
      const next: PreviewState = {
        activeFrom: from,
        target: destination ? { slotId: destination.id } : undefined,
        feedback: {
          text,
          x: Math.max(8, Math.min(x + 18, win.innerWidth - Math.min(360, win.innerWidth - 32) - 8)),
          y: Math.max(8, Math.min(y + 18, win.innerHeight - 130)),
          left: rect?.left ?? 0,
          top: rect?.top ?? 0,
          width: rect?.width ?? 0,
          height,
        },
      };
      setPreview((previous) =>
        previous?.target?.slotId === next.target?.slotId &&
        previous?.feedback.x === next.feedback.x &&
        previous?.feedback.y === next.feedback.y &&
        previous?.feedback.top === next.feedback.top &&
        previous?.feedback.left === next.feedback.left &&
        previous?.feedback.width === next.feedback.width &&
        previous?.feedback.height === next.feedback.height
          ? previous
          : next,
      );
    };
    const locate = () => {
      if (!current()) return;
      let neutralY = y;
      // The open space owns its target until the pointer leaves it; its own
      // layout shift must never send the pointer back to another destination.
      if (gap) {
        const bounds = gap.element.getBoundingClientRect();
        const top = destination?.side === "before" ? bounds.top : bounds.bottom - gap.height;
        const rect = new DOMRect(gap.rect.left, top, gap.rect.width, gap.height);
        if (x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom) {
          feedback(rect, gap.height);
          return;
        }
        if (y > rect.bottom) neutralY -= gap.height;
      }
      restoreGap();
      destination = undefined;
      const rootBounds = root.getBoundingClientRect();
      const entries = index.slots
        .flatMap((slot) => {
          if (item.depth && slot.listFrom !== item.listFrom) return [];
          if (slot.from > item.from && slot.from < item.to) return [];
          const element = anchor(slot);
          if (!element) return [];
          const rect = element.getBoundingClientRect();
          const at = slot.side === "before" ? rect.top : rect.bottom;
          return isVisible(element, at) ? [{ slot, element, rect, at }] : [];
        })
        .sort((a, b) => a.at - b.at);
      if (!entries.length) {
        feedback();
        return;
      }
      const groups: (typeof entries)[] = [];
      for (const entry of entries) {
        if (groups.length && Math.abs(groups.at(-1)![0].at - entry.at) < 1) groups.at(-1)!.push(entry);
        else groups.push([entry]);
      }
      const bands = groups.map((group, i) => ({
        id: group[0].slot.id,
        left: rootBounds.left,
        right: rootBounds.right,
        top: i ? (groups[i - 1][0].at + group[0].at) / 2 : group[0].at - 24,
        bottom: i < groups.length - 1 ? (group[0].at + groups[i + 1][0].at) / 2 : group[0].at + 24,
      }));
      const selected = pickListDropSlot(bands, x, neutralY);
      const candidates = groups.find((group) => group[0].slot.id === selected);
      const target = candidates?.find((entry) => {
        if (!cache.has(entry.slot.id)) cache.set(entry.slot.id, index.move(from, entry.slot.id));
        return cache.get(entry.slot.id);
      });
      if (!target) {
        feedback();
        return;
      }
      destination = target.slot;
      const height = Math.min(120, Math.max(40, source.getBoundingClientRect().height));
      const property = destination.side === "before" ? "padding-block-start" : "padding-block-end";
      const element = target.element;
      const value = element.style.getPropertyValue(property),
        priority = element.style.getPropertyPriority(property);
      const padding = Number.parseFloat(win.getComputedStyle(element).getPropertyValue(property)) || 0;
      const beforeValue = element.style.getPropertyValue("--list-move-before-space");
      if (destination.side === "before") element.style.setProperty("--list-move-before-space", `${height}px`);
      element.style.setProperty(property, `${padding + height}px`, "important");
      const bounds = element.getBoundingClientRect();
      const rect = new DOMRect(
        rootBounds.left,
        destination.side === "before" ? bounds.top : bounds.bottom - height,
        rootBounds.width,
        height,
      );
      gap = { element, property, value, priority, rect, height, beforeValue };
      feedback(rect, height);
    };
    const finish = () => {
      cleanup.current = null;
      win.cancelAnimationFrame(frame);
      restoreGap();
      owner.removeEventListener("pointermove", move, true);
      owner.removeEventListener("pointerup", up, true);
      owner.removeEventListener("pointercancel", cancel, true);
      owner.removeEventListener("keydown", key, true);
      root.removeEventListener("lostpointercapture", cancel);
      win.removeEventListener("blur", finish);
      if (root.hasPointerCapture?.(id)) root.releasePointerCapture(id);
      setPreview(null);
    };
    const scroll = () => {
      if (!current()) return finish();
      let parent: HTMLElement | null = root;
      while (parent) {
        if (/(auto|scroll)/.test(win.getComputedStyle(parent).overflowY) && parent.scrollHeight > parent.clientHeight) break;
        parent = parent.parentElement;
      }
      const bounds = parent?.getBoundingClientRect();
      const top = Math.max(0, bounds?.top ?? 0),
        bottom = Math.min(win.innerHeight, bounds?.bottom ?? win.innerHeight);
      const speed = y < top + 48 ? -12 : y > bottom - 48 ? 12 : 0;
      if (speed && x >= 0 && x <= win.innerWidth) {
        if (parent) parent.scrollTop += speed;
        else win.scrollBy(0, speed);
        locate();
      }
      frame = win.requestAnimationFrame(scroll);
    };
    const move = (e: PointerEvent) => {
      if (e.pointerId !== id) return;
      x = e.clientX;
      y = e.clientY;
      if (!current()) return finish();
      if (!active && Math.hypot(x - startX, y - startY) < 5) return;
      e.preventDefault();
      if (!active) {
        active = true;
        frame = win.requestAnimationFrame(scroll);
      }
      locate();
    };
    const up = (e: PointerEvent) => {
      if (e.pointerId !== id) return;
      x = e.clientX;
      y = e.clientY;
      if (active) locate();
      const target = active && current() && destination;
      finish();
      if (!target) return;
      const change = moveListItem(content, from, target.id);
      if (change) latest.current.options?.onCommit(content.slice(0, change.from) + change.insert + content.slice(change.to), content);
    };
    const cancel = (e: PointerEvent) => {
      if (e.pointerId === id) finish();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        finish();
      }
    };
    cleanup.current = finish;
    try {
      root.setPointerCapture(id);
    } catch {
      finish();
      return;
    }
    owner.addEventListener("pointermove", move, { capture: true, passive: false });
    owner.addEventListener("pointerup", up, true);
    owner.addEventListener("pointercancel", cancel, true);
    owner.addEventListener("keydown", key, true);
    root.addEventListener("lostpointercapture", cancel);
    win.addEventListener("blur", finish);
  };
  const value = useMemo<RenderedListReorderContextValue | null>(
    () => (index && options ? { index, pending: options.pending, activeFrom: preview?.activeFrom, target: preview?.target } : null),
    [index, options?.pending, preview?.activeFrom, preview?.target?.slotId],
  );
  return { value, onPointerDown, feedback: preview?.feedback ?? null };
}
