import { type PointerEvent as ReactPointerEvent, useLayoutEffect, useMemo, useRef, useState } from "react";
import { listDragOffset, listDragSlotY, pickListDropSlot } from "@/utils/list-drop-slots";
import { createListMoveIndex, type ListMoveChange, type ListMoveSlot, moveListItem } from "@/utils/list-move";
import type { RenderedListReorderContextValue } from "./ListReorderContext";
import type { MemoContentProps } from "./types";

interface PreviewState {
  activeFrom: number;
  target?: { slotId: string };
}

/** Move the original item and its neighbors visually, keeping canonical task DOM order. */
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
    const sourceParent = source.parentElement!;
    const liftStyles = [
      ...["position", "top", "left", "width"].map((property) => ({ element: source, property })),
      { element: sourceParent, property: "min-height" },
    ].map(({ element, property }) => ({
      element,
      property,
      value: element.style.getPropertyValue(property),
      priority: element.style.getPropertyPriority(property),
    }));
    let lifted = false;
    const focused = source.contains(owner.activeElement) ? (owner.activeElement as HTMLElement) : null;
    const grabOffset = event.clientY - source.getBoundingClientRect().top;
    const originalInert = source.inert;
    const originalSlot = root.getAttribute("data-list-move-slot");
    const id = event.pointerId,
      startX = event.clientX,
      startY = event.clientY;
    let x = startX,
      y = startY,
      active = false,
      frame = 0;
    let destination: ListMoveSlot | undefined;
    let gap: { top: number; bottom: number } | undefined;
    const translations = new Map<HTMLElement, { value: string; priority: string }>();
    const cache = new Map<string, ListMoveChange | null>();
    const current = () => latest.current.content === content && latest.current.options && !latest.current.options.pending;
    const restoreTranslations = () => {
      for (const [element, style] of translations) {
        if (style.value) element.style.setProperty("translate", style.value, style.priority);
        else element.style.removeProperty("translate");
      }
    };
    const restoreLift = () => {
      if (!lifted) return;
      for (const { element, property, value, priority } of liftStyles) {
        if (value) element.style.setProperty(property, value, priority);
        else element.style.removeProperty(property);
      }
      lifted = false;
    };
    const translate = (element: HTMLElement, offset: number) => {
      if (!translations.has(element))
        translations.set(element, {
          value: element.style.getPropertyValue("translate"),
          priority: element.style.getPropertyPriority("translate"),
        });
      element.style.setProperty("translate", `0px ${offset}px`);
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
    const feedback = () => {
      const next: PreviewState = {
        activeFrom: from,
        target: destination ? { slotId: destination.id } : undefined,
      };
      setPreview((previous) => (previous?.activeFrom === from && previous?.target?.slotId === next.target?.slotId ? previous : next));
    };
    const locate = () => {
      if (!current()) return;
      restoreTranslations();
      restoreLift();
      const sourceBounds = source.getBoundingClientRect();
      const parentBounds = sourceParent.getBoundingClientRect();
      const sourceStyle = win.getComputedStyle(source);
      const marginTop = Number.parseFloat(sourceStyle.marginTop) || 0;
      const marginLeft = Number.parseFloat(sourceStyle.marginLeft) || 0;
      const height = sourceBounds.height;
      const rootBounds = root.getBoundingClientRect();
      const units = new Set<HTMLElement>();
      for (const sibling of index.items) {
        if (sibling.from === from || (item.depth ? sibling.listFrom !== item.listFrom : sibling.depth !== 0)) continue;
        const element = root.querySelector<HTMLElement>(`li[data-list-reorder-from="${sibling.from}"]`);
        if (element && !source.contains(element)) units.add(element);
      }
      if (!item.depth)
        for (const block of root.children) {
          if (block instanceof win.HTMLElement && block !== source && !block.querySelector("li[data-list-reorder-from]"))
            units.add(block as HTMLElement);
        }
      const unitBounds = [...units].map((element) => ({ element, bounds: element.getBoundingClientRect() }));
      const entries = index.slots
        .flatMap((slot) => {
          if (item.depth && slot.listFrom !== item.listFrom) return [];
          if (slot.from > item.from && slot.from < item.to) return [];
          const element = anchor(slot);
          if (!element) return [];
          const rect = element.getBoundingClientRect();
          const at = slot.side === "before" ? rect.top : rect.bottom;
          return isVisible(element, at) ? [{ slot, originalAt: at, at: listDragSlotY(at, sourceBounds) }] : [];
        })
        .sort((a, b) => a.at - b.at);
      const groups: (typeof entries)[] = [];
      for (const entry of entries) {
        if (groups.length && Math.abs(groups.at(-1)![0].at - entry.at) < 1) groups.at(-1)!.push(entry);
        else groups.push([entry]);
      }
      const bands = groups.map((group, i) => ({
        id: group[0].slot.id,
        left: rootBounds.left,
        right: rootBounds.right,
        top: i ? (groups[i - 1][0].at + group[0].at) / 2 : group[0].at - height - 24,
        bottom: i < groups.length - 1 ? (group[0].at + groups[i + 1][0].at) / 2 : group[0].at + height + 24,
      }));
      const oldTarget = destination && entries.find((entry) => entry.slot.id === destination!.id);
      gap = oldTarget ? { top: oldTarget.at, bottom: oldTarget.at + height } : sourceBounds;
      const insideGap = oldTarget && x >= rootBounds.left && x <= rootBounds.right && y >= gap.top && y <= gap.bottom;
      const neutralY = y > gap.bottom ? y - height : y;
      const selected = insideGap
        ? destination!.id
        : !destination && y >= sourceBounds.top && y <= sourceBounds.bottom
          ? null
          : pickListDropSlot(bands, x, neutralY);
      const candidates = groups.find((group) => group[0].slot.id === selected);
      const target = insideGap
        ? oldTarget
        : candidates?.find((entry) => {
            if (!cache.has(entry.slot.id)) cache.set(entry.slot.id, index.move(from, entry.slot.id));
            return cache.get(entry.slot.id);
          });
      destination = target?.slot;
      if (destination) root.setAttribute("data-list-move-slot", destination.id);
      else root.removeAttribute("data-list-move-slot");
      // A viewport-fixed original item escapes compact-card clipping and does
      // not enlarge any scrolling overflow area. Keep its parent's layout size.
      sourceParent.style.setProperty("min-height", `${parentBounds.height}px`);
      source.style.position = "fixed";
      source.style.top = `${sourceBounds.top - marginTop}px`;
      source.style.left = `${sourceBounds.left - marginLeft}px`;
      source.style.width = `${sourceBounds.width}px`;
      // The first item's collapsed top margin can stop contributing when it
      // leaves flow. Preserve the parent's bottom edge as well as its height.
      sourceParent.style.setProperty("min-height", `${parentBounds.bottom - sourceParent.getBoundingClientRect().top}px`);
      lifted = true;
      for (const { element, bounds } of unitBounds) {
        const offset = bounds.top + listDragOffset(bounds, sourceBounds, target?.originalAt) - element.getBoundingClientRect().top;
        if (offset) translate(element, offset);
      }
      translate(source, y - grabOffset - sourceBounds.top);
      source.inert = true;
      feedback();
    };
    const finish = () => {
      cleanup.current = null;
      win.cancelAnimationFrame(frame);
      restoreTranslations();
      restoreLift();
      source.inert = originalInert;
      if (focused?.isConnected && owner.activeElement === owner.body) focused.focus({ preventScroll: true });
      if (originalSlot === null) root.removeAttribute("data-list-move-slot");
      else root.setAttribute("data-list-move-slot", originalSlot);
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
  return { value, onPointerDown };
}
