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
import { type ListDragBounds, listDragSlotY, pickListDropSlot } from "@/utils/list-drop-slots";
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
  height: number;
  position?: number;
  side?: "before" | "after";
}
const showFeedback = StateEffect.define<Feedback | null>();
class MoveSpace extends WidgetType {
  constructor(readonly height: number) {
    super();
  }
  eq(other: MoveSpace) {
    return this.height === other.height;
  }
  get estimatedHeight() {
    return this.height;
  }
  toDOM(view: EditorView) {
    const element = view.dom.ownerDocument.createElement("div");
    element.className = this.height ? "cm-list-move-space" : "cm-list-move-hidden";
    element.style.height = `${this.height}px`;
    element.style.visibility = "hidden";
    element.setAttribute("aria-hidden", "true");
    return element;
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
        if (feedback.position === undefined) {
          for (let line = doc.lineAt(feedback.from).number; line <= doc.lineAt(Math.max(feedback.from, feedback.to - 1)).number; line++) {
            ranges.push(
              Decoration.line({ class: "cm-list-move-hidden", attributes: { style: "visibility: hidden" } }).range(doc.line(line).from),
            );
          }
        } else {
          // Layout decorations, not paint-only translations: CodeMirror must
          // render neighbors according to their projected viewport positions.
          ranges.push(Decoration.replace({ block: true, widget: new MoveSpace(0) }).range(feedback.from, feedback.to));
          ranges.push(
            Decoration.widget({ block: true, side: feedback.side === "before" ? -1 : 1, widget: new MoveSpace(feedback.height) }).range(
              feedback.position,
            ),
          );
        }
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
          grabOffset: number;
          gutterWidth: number;
          focused: HTMLElement | null;
        } | null = null;
        destination: ListMoveSlot | null = null;
        indicator: HTMLDivElement;
        text: HTMLSpanElement;
        grip: HTMLSpanElement;
        gutterStyles = new Map<HTMLElement, { translate: string; visibility: string }>();
        feedback: Feedback | null = null;
        frame = 0;
        lastY = 0;
        lastX = 0;
        constructor(readonly view: EditorView) {
          this.indicator = view.dom.ownerDocument.createElement("div");
          this.indicator.className = "list-move-item";
          this.indicator.dataset.listMoveItem = "";
          this.indicator.setAttribute("aria-hidden", "true");
          this.indicator.setAttribute("inert", "");
          this.grip = view.dom.ownerDocument.createElement("span");
          this.grip.className = "list-move-grip";
          this.grip.textContent = "⠿";
          this.text = view.dom.ownerDocument.createElement("span");
          this.text.className = "list-move-text";
          this.indicator.append(this.grip, this.text);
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
            grabOffset: event.clientY - this.bounds(from).top,
            gutterWidth: handle.getBoundingClientRect().width || 24,
            focused: this.view.dom.contains(this.view.dom.ownerDocument.activeElement)
              ? (this.view.dom.ownerDocument.activeElement as HTMLElement)
              : null,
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
          this.text.textContent = drag.state.doc.sliceString(drag.from, items(drag.state).find((item) => item.from === drag.from)!.to);
          if (!this.indicator.isConnected) this.view.dom.ownerDocument.body.append(this.indicator);
          this.measureTarget();
          if (!this.frame) this.frame = requestAnimationFrame(this.scroll);
        };
        bounds(pos: number): ListDragBounds {
          // Called only with the temporary layout projection removed.
          const block = this.view.lineBlockAt(pos);
          return { top: this.view.documentTop + block.top, bottom: this.view.documentTop + block.bottom };
        }
        restoreGutters() {
          for (const [element, style] of this.gutterStyles) {
            element.style.translate = style.translate;
            element.style.visibility = style.visibility;
          }
        }
        measureTarget() {
          const drag = this.drag;
          if (!drag) return;
          const scrollTop = this.view.scrollDOM.scrollTop;
          if (this.feedback) {
            this.view.dispatch({ effects: showFeedback.of(null) });
            this.view.scrollDOM.scrollTop = scrollTop;
          }
          const source = items(drag.state).find((entry) => entry.from === drag.from)!;
          const sourceBounds = { top: this.bounds(source.from).top, bottom: this.bounds(source.to).bottom };
          const height = sourceBounds.bottom - sourceBounds.top;
          const scroller = this.view.scrollDOM.getBoundingClientRect();
          const entries = drag.index.slots
            .filter((slot) => (!source.depth || slot.listFrom === source.listFrom) && !(slot.from > source.from && slot.from < source.to))
            .map((slot) => {
              const originalAt = slot.side === "before" ? this.bounds(slot.from).top : this.bounds(slot.to).bottom;
              return { slot, originalAt, y: listDragSlotY(originalAt, sourceBounds) };
            })
            .sort((a, b) => a.y - b.y);
          const groups: (typeof entries)[] = [];
          for (const entry of entries) {
            if (groups.length && Math.abs(groups.at(-1)![0].y - entry.y) < 1) groups.at(-1)!.push(entry);
            else groups.push([entry]);
          }
          const bands = groups.map((group, i) => ({
            id: group[0].slot.id,
            left: scroller.left ?? -Infinity,
            right: scroller.right ?? Infinity,
            top: i ? (groups[i - 1][0].y + group[0].y) / 2 : group[0].y - height - 24,
            bottom: i < groups.length - 1 ? (group[0].y + groups[i + 1][0].y) / 2 : group[0].y + height + 24,
          }));
          const previous = this.destination && entries.find((entry) => entry.slot.id === this.destination!.id);
          const insideGap =
            previous &&
            this.lastY >= previous.y &&
            this.lastY <= previous.y + height &&
            this.lastX >= (scroller.left ?? -Infinity) &&
            this.lastX <= (scroller.right ?? Infinity);
          const gapBottom = previous ? previous.y + height : sourceBounds.bottom;
          const neutralY = this.lastY > gapBottom ? this.lastY - height : this.lastY;
          const targetId =
            !previous && this.lastY >= sourceBounds.top && this.lastY <= sourceBounds.bottom
              ? null
              : pickListDropSlot(bands, this.lastX, neutralY);
          const candidates = groups.find((group) => group[0].slot.id === targetId);
          const target = insideGap
            ? previous
            : candidates?.find(({ slot }) => {
                if (!drag.validated.has(slot.id))
                  drag.validated.set(slot.id, moveListItem(drag.index.source, drag.from, slot.id, drag.index));
                return drag.validated.get(slot.id);
              });
          this.destination = target?.slot ?? null;
          const next: Feedback = {
            from: source.from,
            to: source.to,
            height,
            ...(target ? { position: target.slot.side === "before" ? target.slot.from : target.slot.to, side: target.slot.side } : {}),
          };
          this.feedback = next;
          this.view.dispatch({ effects: showFeedback.of(next) });
          this.view.scrollDOM.scrollTop = scrollTop;
          this.restoreGutters();
          for (const handle of this.view.dom.querySelectorAll<HTMLElement>(".cm-list-reorder-handle")) {
            if (!this.gutterStyles.has(handle))
              this.gutterStyles.set(handle, {
                translate: handle.style.translate,
                visibility: handle.style.visibility,
              });
            const from = Number(handle.dataset.listFrom);
            if (from >= source.from && from < source.to) handle.style.visibility = "hidden";
          }
          const content = this.view.contentDOM.getBoundingClientRect();
          const gutterWidth = drag.gutterWidth;
          const left = Math.max(scroller.left ?? 0, content.left - gutterWidth);
          const style = this.view.dom.ownerDocument.defaultView!.getComputedStyle(this.view.contentDOM);
          this.indicator.style.left = `${left}px`;
          this.indicator.style.width = `${(content.width || scroller.width) + gutterWidth}px`;
          this.indicator.style.top = `${this.lastY - drag.grabOffset}px`;
          this.indicator.style.minHeight = `${height}px`;
          this.indicator.style.fontFamily = style.fontFamily;
          this.indicator.style.fontSize = style.fontSize;
          this.indicator.style.lineHeight = style.lineHeight;
          this.indicator.dir = style.direction;
          this.indicator.setAttribute("aria-label", labels.target());
          this.grip.style.flexBasis = `${gutterWidth}px`;
          if (target) this.indicator.dataset.listMoveSlot = target.slot.id;
          else delete this.indicator.dataset.listMoveSlot;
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
          this.restoreGutters();
          this.gutterStyles.clear();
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
            if (clear && drag.focused && this.view.dom.isConnected && doc.activeElement === doc.body) {
              if (drag.focused.isConnected) drag.focused.focus({ preventScroll: true });
              else {
                const handle = this.view.dom.querySelector<HTMLElement>(`.cm-list-reorder-handle[data-list-from="${drag.from}"]`);
                if (handle) handle.focus({ preventScroll: true });
                else this.view.focus();
              }
            }
          }
        }
        update(update: ViewUpdate) {
          if (update.docChanged || !editable(this.view)) this.cancel(false);
        }
        destroy() {
          this.cancel(false);
          this.view.dom.removeEventListener("pointerdown", this.down);
        }
      },
    ),
  ];
}
