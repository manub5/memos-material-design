import { createPortal } from "react-dom";

export interface ListMovePreview {
  text: string;
  x: number;
  y: number;
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Text-only previews cannot clone task controls, focusable links or document IDs. */
export function ListMoveFeedback({ preview, label }: { preview: ListMovePreview | null; label: string }) {
  if (!preview) return null;
  return createPortal(
    <>
      {preview.width > 0 && (
        <div
          data-list-move-placeholder
          aria-hidden="true"
          className="list-move-placeholder"
          style={{ left: preview.left, top: preview.top, width: preview.width, height: preview.height }}
        >
          {label}
        </div>
      )}
      <div data-list-move-ghost aria-hidden="true" inert className="list-move-ghost" style={{ left: preview.x, top: preview.y }}>
        {preview.text}
      </div>
    </>,
    document.body,
  );
}
