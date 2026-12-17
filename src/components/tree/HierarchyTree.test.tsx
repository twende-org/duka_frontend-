import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { HierarchyTree, type TreeNode } from "./HierarchyTree";

/**
 * A desk tree is read while a typist is mid-row, so the behaviours worth pinning are the ones
 * that decide whether they trust it: a number appears only when someone counted, opening a
 * branch never changes what they were looking at, and the whole thing is walkable from a
 * keyboard because a curator with a Bluetooth scanner has no mouse.
 */
const sections: TreeNode[] = [
  {
    id: "section:food",
    label: "Chakula",
    count: 120,
    pending: 4,
    children: [
      { id: "word:oil", label: "Mafuta", count: 12 },
      { id: "word:rice", label: "Mchele", count: 0 },
    ],
  },
  { id: "section:phones", label: "Simu", count: 30 },
];

const base = {
  nodes: sections,
  selectedId: "section:food",
  onSelect: vi.fn(),
  pendingLabel: "inasubiri",
  ariaLabel: "Catalogue tree",
  emptyLabel: "Nothing here",
  loadingLabel: "Loading",
};

function tree() {
  return screen.getByRole("tree", { name: "Catalogue tree" });
}

function item(name: string) {
  return screen.getByRole("treeitem", { name: new RegExp(`^${name}`) });
}

/**
 * The twisty is deliberately absent from the accessibility tree (aria-hidden, tab-skipped): the
 * branch's state is already announced by aria-expanded and moved by ArrowRight/Left. Mouse users
 * still get it, so the test reaches past the accessible queries for it.
 */
function twisty(name: string) {
  const found = (item(name) as HTMLElement).querySelector("button");
  if (!found) throw new Error(`no twisty rendered for ${name}`);
  return found;
}

describe("HierarchyTree", () => {
  beforeEach(() => vi.clearAllMocks());

  it("does not unfold an empty group under the shelf it opened the branch for", () => {
    const nodes: TreeNode[] = [{
      id: "section:food",
      label: "Chakula",
      children: [{ id: "word:oil", label: "Mafuta", children: [], leaf: true }],
    }];
    render(<HierarchyTree {...base} nodes={nodes} selectedId="word:oil" />);
    // The trail above a selection opens; the shelf itself has nowhere to open to, and an empty
    // group under it would read as "this shelf holds nothing" when it is really the end of the path.
    expect(item("Chakula")).toHaveAttribute("aria-expanded", "true");
    expect(item("Mafuta")).not.toHaveAttribute("aria-expanded");
    expect(screen.queryByText("Nothing here")).not.toBeInTheDocument();
  });

  it("still says so when a branch opens onto nothing", () => {
    const nodes: TreeNode[] = [{ id: "lane:kilimo", label: "Kilimo", children: [] }];
    render(<HierarchyTree {...base} nodes={nodes} selectedId="" />);
    fireEvent.click(twisty("Kilimo"));
    expect(item("Kilimo")).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("Nothing here")).toBeInTheDocument();
  });

  it("shows one counted figure per branch and names what is waiting", () => {
    render(<HierarchyTree {...base} />);
    expect(within(item("Chakula")).getByText("120")).toBeTruthy();
    expect(within(item("Chakula")).getByText("4 inasubiri")).toBeTruthy();
    // A branch nobody counted stays blank rather than borrowing a zero.
    expect(within(item("Simu")).queryByText("inasubiri")).toBeNull();
  });

  it("keeps the selected node marked for a screen reader", () => {
    render(<HierarchyTree {...base} />);
    expect(item("Chakula").getAttribute("aria-selected")).toBe("true");
    expect(item("Simu").getAttribute("aria-selected")).toBe("false");
  });

  it("selects and opens a branch on one tap, without collapsing it again", () => {
    const onSelect = vi.fn();
    render(<HierarchyTree {...base} selectedId="section:phones" onSelect={onSelect} />);
    fireEvent.click(item("Chakula"));
    expect(onSelect).toHaveBeenCalledWith("section:food");
    expect(item("Chakula").getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(item("Chakula"));
    expect(item("Chakula").getAttribute("aria-expanded")).toBe("true");
  });

  it("collapses through the twisty alone, leaving the selection where it was", () => {
    const onSelect = vi.fn();
    render(<HierarchyTree {...base} onSelect={onSelect} />);
    const collapse = twisty("Chakula");
    fireEvent.click(collapse);
    expect(item("Chakula").getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("treeitem", { name: /^Mafuta/ })).toBeNull();
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("asks for a branch's children the first time it opens, and only once", () => {
    const onLoadChildren = vi.fn();
    const lazy: TreeNode[] = [{ id: "section:food", label: "Chakula", count: 5 }];
    const { rerender } = render(
      <HierarchyTree {...base} nodes={lazy} onLoadChildren={onLoadChildren} />,
    );
    fireEvent.click(item("Chakula"));
    expect(onLoadChildren).toHaveBeenCalledTimes(1);
    fireEvent.click(twisty("Chakula"));
    fireEvent.click(item("Chakula"));
    expect(onLoadChildren).toHaveBeenCalledTimes(1);
    // Children arriving re-renders them under the branch that asked.
    rerender(
      <HierarchyTree {...base} nodes={[{ ...lazy[0], children: [{ id: "word:oil", label: "Mafuta" }] }]}
        onLoadChildren={onLoadChildren} />,
    );
    expect(screen.getByRole("treeitem", { name: /^Mafuta/ })).toBeTruthy();
  });

  it("walks with arrows and keeps one tab stop", () => {
    render(<HierarchyTree {...base} />);
    const food = item("Chakula");
    expect(food.getAttribute("tabindex")).toBe("0");
    fireEvent.focus(food);
    fireEvent.keyDown(food, { key: "ArrowDown" });
    expect(document.activeElement).toBe(screen.getByRole("treeitem", { name: /^Mafuta/ }));
    // Left from a child steps to its branch and leaves it open; only a second Left closes it.
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: "ArrowLeft" });
    expect(document.activeElement).toBe(food);
    expect(food.getAttribute("aria-expanded")).toBe("true");
    fireEvent.keyDown(food, { key: "ArrowLeft" });
    expect(food.getAttribute("aria-expanded")).toBe("false");
    fireEvent.keyDown(food, { key: "End" });
    expect(document.activeElement).toBe(item("Simu"));
    fireEvent.keyDown(item("Simu"), { key: "Enter" });
    expect(base.onSelect).toHaveBeenCalledWith("section:phones");
  });

  it("selects only the shelf tapped, never the section it sits inside", () => {
    const onSelect = vi.fn();
    render(<HierarchyTree {...base} onSelect={onSelect} />);
    fireEvent.click(screen.getByRole("treeitem", { name: /^Mafuta/ }));
    // A child row lives inside its branch's row, so a tap that bubbles would filter the desk twice.
    expect(onSelect.mock.calls).toEqual([["word:oil"]]);
  });

  it("fetches the shelves of the branch it opened for the selection on its own", () => {
    const onLoadChildren = vi.fn();
    render(
      <HierarchyTree
        {...base}
        nodes={[{ id: "section:food", label: "Chakula", count: 12 }]}
        onLoadChildren={onLoadChildren}
      />,
    );
    expect(onLoadChildren).toHaveBeenCalledWith("section:food");
  });

  it("fetches the open branch but leaves a closed one alone", () => {
    const onLoadChildren = vi.fn();
    render(
      <HierarchyTree
        {...base}
        selectedId="section:phones"
        nodes={[{ id: "section:food", label: "Chakula" }, { id: "section:phones", label: "Simu" }]}
        onLoadChildren={onLoadChildren}
      />,
    );
    expect(onLoadChildren).toHaveBeenCalledWith("section:phones");
    expect(onLoadChildren).not.toHaveBeenCalledWith("section:food");
  });

  it("consumes only the keys it moves with, leaving typing and tabbing to the page", () => {
    render(<HierarchyTree {...base} />);
    const food = item("Chakula");
    expect(fireEvent.keyDown(food, { key: "m" })).toBe(true);
    expect(fireEvent.keyDown(food, { key: "Tab" })).toBe(true);
    expect(fireEvent.keyDown(food, { key: "ArrowDown" })).toBe(false);
  });

  it("reveals a selection made elsewhere by opening its branch", () => {
    render(<HierarchyTree {...base} selectedId="" revealId="word:rice" />);
    expect(item("Chakula").getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByRole("treeitem", { name: /^Mchele/ })).toBeTruthy();
  });

  it("refuses a disabled node instead of filtering the desk to nothing", () => {
    const onSelect = vi.fn();
    render(
      <HierarchyTree
        {...base}
        nodes={[{ id: "section:x", label: "Zima", disabled: true }, ...sections]}
        onSelect={onSelect}
      />,
    );
    fireEvent.click(item("Zima"));
    expect(onSelect).not.toHaveBeenCalled();
    expect(item("Zima").getAttribute("aria-disabled")).toBe("true");
  });

  it("paints the selected row only, not every shelf hanging under it", () => {
    render(<HierarchyTree {...base} />);
    const branchRow = (item("Chakula") as HTMLElement).querySelector(":scope > div");
    const shelfRow = (item("Mafuta") as HTMLElement).querySelector(":scope > div");
    expect(branchRow?.className).toContain("bg-primary/10");
    expect(shelfRow?.className).not.toContain("bg-primary/10");
  });

  it("says so when there is nothing to open", () => {
    render(<HierarchyTree {...base} nodes={[]} />);
    expect(screen.getByRole("status").textContent).toBe("Nothing here");
    expect(screen.queryByRole("tree")).toBeNull();
  });
});
