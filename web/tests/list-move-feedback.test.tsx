import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ListMoveFeedback } from "@/components/MemoContent/ListMoveFeedback";

describe("list move feedback", () => {
  it("shows a visible insertion space and an inert textual preview outside the memo", () => {
    const { unmount } = render(
      <ListMoveFeedback
        preview={{ text: "Tâche avec enfant", x: 20, y: 30, left: 10, top: 90, width: 240, height: 64 }}
        label="Déposer ici"
      />,
    );
    const slot = document.querySelector<HTMLElement>("[data-list-move-placeholder]")!;
    expect(slot.style.height).toBe("64px");
    expect(screen.getByText("Déposer ici")).toBeInTheDocument();
    const ghost = document.querySelector("[data-list-move-ghost]")!;
    expect(ghost).toHaveAttribute("aria-hidden", "true");
    expect(ghost).toHaveAttribute("inert");
    expect(ghost).toHaveTextContent("Tâche avec enfant");
    expect(ghost.querySelector("button,input,a,[id]")).toBeNull();
    unmount();
    expect(document.querySelector("[data-list-move-placeholder]")).toBeNull();
  });
});
