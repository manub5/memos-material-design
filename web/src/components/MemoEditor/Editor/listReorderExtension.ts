import { isolateHistory } from "@codemirror/commands";
import { EditorState, type Extension, StateEffect, StateField, Text, Transaction } from "@codemirror/state";
import {
  Decoration,
  type DecorationSet,
  EditorView,
  GutterMarker,
  gutter,
  ViewPlugin,
  type ViewUpdate,
  WidgetType,
} from "@codemirror/view";
import { pickListDropSlot } from "@/utils/list-drop-slots";
import "../../MemoContent/list-move.css";
import {
  createListMoveIndex,
  type ListMoveChange,
  type ListMoveIndex,
  type ListMoveItem,
  type ListMoveSlot,
  moveListItem,
  remapListMoveSelection,
} from "./listReorder";

export interface ListReorderLabels {
  handle: () => string;
  target: () => string;
}

const cache = new WeakMap<Text, ListMoveIndex>();
function index(state: EditorState): ListMoveIndex {
  let value = cache.get(state.doc);
  if (!value) {
    value = createListMoveIndex(state.doc.toString());
    cache.set(state.doc, value);
  }
  return value;
}
function items(state: EditorState): readonly ListMoveItem[] {
  return index(state).items;
}

interface Feedback {
  from: number;
  to: number;
  position?: number;
  side?: "before" | "after";
  height: number;
  label: string;
}
const showFeedback = StateEffect.define<Feedback | null>();
class DropSpace extends WidgetType {
  constructor(
    readonly height: number,
    readonly label: string,
  ) {
    super();
  }
  eq(other: DropSpace) {
    return this.height === other.height && this.label === other.label;
  }
  get estimatedHeight() {
    return this.height;
  }
  toDOM() {
    const element = document.createElement("div");
    element.className = "cm-list-reorder-target";
    element.dataset.listMovePlaceholder = "";
    element.setAttribute("aria-hidden", "true");
    element.style.height = `${this.height}px`;
    element.textContent = this.label;
    return element;
  }
  ignoreEvent() {
    return true;
  }
}
const feedbackField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(value, transaction) {
    if (transaction.docChanged || transaction.state.readOnly || !transaction.state.facet(EditorView.editable)) return Decoration.none;
    for (const effect of transaction.effects)
      if (effect.is(showFeedback)) {
        const feedback = effect.value;
        if (!feedback) return Decoration.none;
        const ranges = [];
        const doc = transaction.state.doc;
        for (let line = doc.lineAt(feedback.from).number; line <= doc.lineAt(Math.max(feedback.from, feedback.to - 1)).number; line++) {
          ranges.push(Decoration.line({ class: "cm-list-move-source" }).range(doc.line(line).from));
        }
        if (feedback.position !== undefined)
          ranges.push(
            Decoration.widget({
              widget: new DropSpace(feedback.height, feedback.label),
              block: true,
              side: feedback.side === "after" ? 1 : -1,
            }).range(feedback.position),
          );
        return Decoration.set(ranges, true);
      }
    return value;
  },
  provide: (field) => EditorView.decorations.from(field),
});
function editable(view: EditorView): boolean {
  return !view.state.readOnly && view.state.facet(EditorView.editable);
}

class Handle extends GutterMarker {
  constructor(
    readonly from: number,
    readonly labels: ListReorderLabels,
  ) {
    super();
  }
  eq(other: Handle) {
    return this.from === other.from && this.labels === other.labels;
  }
  toDOM(view: EditorView) {
    const button = view.dom.ownerDocument.createElement("button");
    button.type = "button";
    button.className = "cm-list-reorder-handle";
    button.dataset.listFrom = String(this.from);
    button.setAttribute("aria-label", this.labels.handle());
    button.setAttribute("aria-pressed", "false");
    button.title = this.labels.handle();
    button.textContent = "⠿";
    button.style.touchAction = "none";
    return button;
  }
}

/** Dedicated gutter handles: document mutations only happen once on a valid drop. */
export function listReorderExtension(labels: ListReorderLabels): Extension {
  return [
    feedbackField,
    gutter({
      class: "cm-list-reorder-gutter",
      lineMarker(view, line) {
        if (!editable(view)) return null;
        const item = items(view.state).find((entry) => entry.from === line.from);
        return item ? new Handle(item.from, labels) : null;
      },
      lineMarkerChange: (update) =>
        update.docChanged ||
        update.startState.readOnly !== update.state.readOnly ||
        update.startState.facet(EditorView.editable) !== update.state.facet(EditorView.editable),
    }),
    ViewPlugin.fromClass(
      class {
        drag: {
          handle: HTMLButtonElement;
          id: number;
          from: number;
          x: number;
          y: number;
          active: boolean;
          state: EditorState;
          index: ListMoveIndex;
          validated: Map<string, ListMoveChange | null>;
        } | null = null;
        destination: ListMoveSlot | null = null;
        indicator: HTMLDivElement;
        feedback: Feedback | null = null;
        frame = 0;
        lastY = 0;
        lastX = 0;
        constructor(readonly view: EditorView) {
          this.indicator = view.dom.ownerDocument.createElement("div");
          this.indicator.className = "list-move-ghost";
          this.indicator.dataset.listMoveGhost = "";
          this.indicator.setAttribute("aria-hidden", "true");
          this.indicator.inert = true;
          view.dom.addEventListener("pointerdown", this.down);
        }
        down = (event: PointerEvent) => {
          const handle = (event.target as Element).closest<HTMLButtonElement>(".cm-list-reorder-handle");
          if (!handle || !editable(this.view) || event.button !== 0 || event.isPrimary === false || this.drag) return;
          const from = Number(handle.dataset.listFrom);
          if (!items(this.view.state).some((entry) => entry.from === from)) return;
          event.preventDefault();
          this.drag = {
            handle,
            id: event.pointerId,
            from,
            x: event.clientX,
            y: event.clientY,
            active: false,
            state: this.view.state,
            index: index(this.view.state),
            validated: new Map(),
          };
          try {
            this.view.dom.setPointerCapture(event.pointerId);
          } catch {
            this.cancel();
            return;
          }
          const doc = this.view.dom.ownerDocument;
          doc.addEventListener("pointermove", this.move);
          doc.addEventListener("pointerup", this.up);
          doc.addEventListener("pointercancel", this.pointerCancel);
          doc.addEventListener("keydown", this.key, true);
          this.view.dom.addEventListener("lostpointercapture", this.pointerCancel);
          this.view.dom.ownerDocument.defaultView?.addEventListener("blur", this.blur);
        };
        move = (event: PointerEvent) => {
          const drag = this.drag;
          if (!drag || event.pointerId !== drag.id) return;
          event.preventDefault();
          this.lastY = event.clientY;
          this.lastX = event.clientX;
          if (!drag.active && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 6) return;
          drag.active = true;
          drag.handle.setAttribute("aria-pressed", "true");
          this.indicator.textContent = drag.state.doc.sliceString(drag.from, items(drag.state).find((item) => item.from === drag.from)!.to);
          this.indicator.style.left = `${Math.max(8, Math.min(event.clientX + 18, window.innerWidth - 320))}px`;
          this.indicator.style.top = `${Math.max(8, Math.min(event.clientY + 18, window.innerHeight - 130))}px`;
          if (!this.indicator.isConnected) this.view.dom.ownerDocument.body.append(this.indicator);
          this.measureTarget();
          if (!this.frame) this.frame = requestAnimationFrame(this.scroll);
        };
        measureTarget() {
          const drag = this.drag;
          if (!drag) return;
          const source = items(drag.state).find((entry) => entry.from === drag.from)!;
          const widget = this.view.dom.querySelector<HTMLElement>(".cm-list-reorder-target");
          const widgetRect = widget?.getBoundingClientRect();
          const scroller = this.view.scrollDOM.getBoundingClientRect();
          if (
            this.destination &&
            widgetRect?.height &&
            this.lastY >= widgetRect.top &&
            this.lastY <= widgetRect.bottom &&
            this.lastX >= scroller.left &&
            this.lastX <= scroller.right
          )
            return;
          const height = widgetRect?.height ?? 0;
          const widgetPosition = this.feedback?.position;
          const bounds = (pos: number) => {
            const coords = this.view.coordsAtPos(pos);
            const block = this.view.lineBlockAt(pos);
            const raw = coords ?? { top: this.view.documentTop + block.top, bottom: this.view.documentTop + block.bottom };
            const shift =
              height &&
              widgetPosition !== undefined &&
              (pos > widgetPosition || (pos === widgetPosition && this.feedback?.side === "before"))
                ? height
                : 0;
            return { top: raw.top - shift, bottom: raw.bottom - shift };
          };
          const neutralY = height && widgetRect && this.lastY > widgetRect.bottom ? this.lastY - height : this.lastY;
          const sourceBounds = { top: bounds(source.from).top, bottom: bounds(source.to).bottom };
          const entries = drag.index.slots
            .filter((slot) => (!source.depth || slot.listFrom === source.listFrom) && !(slot.from > source.from && slot.from < source.to))
            .map((slot) => ({ slot, y: slot.side === "before" ? bounds(slot.from).top : bounds(slot.to).bottom }))
            .sort((a, b) => a.y - b.y);
          const groups: (typeof entries)[] = [];
          for (const entry of entries) {
            if (groups.length && Math.abs(groups.at(-1)![0].y - entry.y) < 1) groups.at(-1)!.push(entry);
            else groups.push([entry]);
          }
          const rect = this.view.scrollDOM.getBoundingClientRect();
          const bands = groups.map((group, i) => ({
            id: group[0].slot.id,
            left: rect.left ?? -Infinity,
            right: rect.right ?? Infinity,
            top: i ? (groups[i - 1][0].y + group[0].y) / 2 : group[0].y - 24,
            bottom: i < groups.length - 1 ? (group[0].y + groups[i + 1][0].y) / 2 : group[0].y + 24,
          }));
          const targetId =
            neutralY >= sourceBounds.top && neutralY <= sourceBounds.bottom ? null : pickListDropSlot(bands, this.lastX, neutralY);
          const candidates = groups.find((group) => group[0].slot.id === targetId);
          const target = candidates?.find(({ slot }) => {
            if (!drag.validated.has(slot.id)) drag.validated.set(slot.id, moveListItem(drag.index.source, drag.from, slot.id, drag.index));
            return drag.validated.get(slot.id);
          });
          this.destination = target?.slot ?? null;
          const next: Feedback = {
            from: source.from,
            to: source.to,
            height: Math.min(120, Math.max(40, sourceBounds.bottom - sourceBounds.top)),
            label: labels.target(),
            ...(target ? { position: target.slot.side === "before" ? target.slot.from : target.slot.to, side: target.slot.side } : {}),
          };
          if (!this.feedback || this.feedback.position !== next.position || this.feedback.side !== next.side) {
            this.feedback = next;
            this.view.dispatch({ effects: showFeedback.of(next) });
          }
        }
        scroll = () => {
          this.frame = 0;
          if (!this.drag?.active) return;
          const scroller = this.view.scrollDOM;
          const rect = scroller.getBoundingClientRect();
          const edge = Math.min(40, rect.height / 4);
          const velocity =
            this.lastY < rect.top + edge
              ? -Math.min(16, (rect.top + edge - this.lastY) / 2)
              : this.lastY > rect.bottom - edge
                ? Math.min(16, (this.lastY - rect.bottom + edge) / 2)
                : 0;
          if (velocity) {
            scroller.scrollTop += velocity;
            this.measureTarget();
          }
          this.frame = requestAnimationFrame(this.scroll);
        };
        up = (event: PointerEvent) => {
          const drag = this.drag;
          if (!drag || event.pointerId !== drag.id) return;
          this.lastY = event.clientY;
          this.lastX = event.clientX;
          if (drag.active) this.measureTarget();
          const destination = this.destination;
          const change =
            drag.active && destination && editable(this.view) && this.view.state.doc === drag.state.doc
              ? moveListItem(drag.state.doc.toString(), drag.from, destination.id)
              : null;
          this.cancel();
          if (change)
            this.view.dispatch({
              // The operation uses CM's canonical LF offsets. A Text insertion
              // also works when the state's serialized separator is CRLF.
              changes: { ...change, insert: Text.of(change.insert.split("\n")) },
              selection: remapListMoveSelection(this.view.state.selection, change),
              annotations: [Transaction.userEvent.of("move.list"), isolateHistory.of("full")],
            });
        };
        pointerCancel = (event: PointerEvent) => {
          if (event.pointerId === this.drag?.id) this.cancel();
        };
        key = (event: KeyboardEvent) => {
          if (event.key === "Escape" && this.drag) {
            event.preventDefault();
            event.stopPropagation();
            this.cancel();
          }
        };
        blur = () => this.cancel();
        cancel(clear = true) {
          const drag = this.drag;
          this.drag = null;
          this.destination = null;
          this.indicator.remove();
          if (this.feedback) {
            this.feedback = null;
            if (clear) this.view.dispatch({ effects: showFeedback.of(null) });
          }
          cancelAnimationFrame(this.frame);
          this.frame = 0;
          const doc = this.view.dom.ownerDocument;
          doc.removeEventListener("pointermove", this.move);
          doc.removeEventListener("pointerup", this.up);
          doc.removeEventListener("pointercancel", this.pointerCancel);
          doc.removeEventListener("keydown", this.key, true);
          this.view.dom.ownerDocument.defaultView?.removeEventListener("blur", this.blur);
          if (drag) {
            this.view.dom.removeEventListener("lostpointercapture", this.pointerCancel);
            drag.handle.setAttribute("aria-pressed", "false");
            try {
              this.view.dom.releasePointerCapture(drag.id);
            } catch {
              /* Capture may already have been released by the browser. */
            }
          }
        }
        update(update: ViewUpdate) {
          if (update.docChanged || !editable(this.view)) this.cancel(false);
        }
        destroy() {
          this.cancel(false);
          this.view.dom.querySelector(".cm-list-reorder-target")?.remove();
          this.view.dom.removeEventListener("pointerdown", this.down);
        }
      },
    ),
  ];
}
