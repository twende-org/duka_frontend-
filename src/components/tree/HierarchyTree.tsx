/**
 * The catalogue's own shape, drawn as a tree instead of flattened into a strip of pills.
 *
 * Three rules decide every detail here. A number is printed only when someone upstream really
 * counted it — a tree showing a wrong count is worse than one showing none, because a curator
 * triages from those figures. Opening a branch must not change what the person is looking at by
 * accident, so the row selects and opens, while the twisty alone collapses. And the whole tree is
 * one tab stop: arrows move through it the way they move through a file list.
 */
import { useEffect, useRef, useState } from "react";
import { ChevronDown, ChevronRight, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";

export interface TreeNode {
  id: string;
  label: string;
  /** A quieter spelling to confirm against (an English key, a code). */
  hint?: string;
  /** Only a real count belongs here. Leave it undefined when nobody counted. */
  count?: number;
  /** Waiting on a lead's decision. Text plus colour, never colour alone: read in daylight. */
  pending?: number;
  disabled?: boolean;
  /** Undefined means "not loaded yet", which is what `onLoadChildren` is for. */
  children?: TreeNode[];
  /**
   * The end of the path — a shelf, a row. Without this an empty `children` list cannot be told apart
   * from a branch nobody has filled yet, and the tree would offer a twisty into "nothing here".
   */
  leaf?: boolean;
}

interface HierarchyTreeProps {
  nodes: TreeNode[];
  selectedId: string;
  onSelect: (id: string) => void;
  /** Fires once per branch when it opens with no children yet. */
  onLoadChildren?: (id: string) => void;
  loadingIds?: string[];
  ariaLabel: string;
  pendingLabel?: string;
  emptyLabel?: string;
  loadingLabel?: string;
  /** Opens the branches above this id without selecting it, for a selection made elsewhere. */
  revealId?: string;
  className?: string;
}

/** Flattened for arrow traversal: the keyboard walks what the eye can actually see. */
interface FlatNode {
  node: TreeNode;
  depth: number;
  parentId: string;
}

function flatten(nodes: TreeNode[], expanded: Set<string>, depth = 0, parentId = ""): FlatNode[] {
  const out: FlatNode[] = [];
  for (const node of nodes) {
    out.push({ node, depth, parentId });
    if (node.children?.length && expanded.has(node.id)) {
      out.push(...flatten(node.children, expanded, depth + 1, node.id));
    }
  }
  return out;
}

/** Keys the tree owns. Anything else — a letter, Tab — must reach the page untouched. */
const NAV_KEYS = ["ArrowDown", "ArrowUp", "ArrowRight", "ArrowLeft", "Home", "End", "Enter", " "];

function ancestorsOf(nodes: TreeNode[], id: string, trail: string[] = []): string[] | null {
  for (const node of nodes) {
    if (node.id === id) return trail;
    const found = node.children?.length ? ancestorsOf(node.children, id, [...trail, node.id]) : null;
    if (found) return found;
  }
  return null;
}

function findNode(nodes: TreeNode[], id: string): TreeNode | null {
  for (const node of nodes) {
    if (node.id === id) return node;
    const found = node.children?.length ? findNode(node.children, id) : null;
    if (found) return found;
  }
  return null;
}

/**
 * Anything that is not declared an end of the path can be opened — including a branch that turned
 * out to have nothing in it, because "this vertical has no shelf yet" is an answer the person
 * needs, not a dead end.
 */
function canOpen(node: TreeNode): boolean {
  return !node.leaf;
}

export function HierarchyTree({
  nodes, selectedId, onSelect, onLoadChildren, loadingIds = [], ariaLabel, pendingLabel,
  emptyLabel, loadingLabel, revealId, className,
}: HierarchyTreeProps) {
  // A tree that opens collapsed on the selection hides the very place the person is working, so
  // the branch above it starts open. Anything they close by hand stays closed.
  const [expanded, setExpanded] = useState<string[]>(() => {
    const trail = ancestorsOf(nodes, selectedId);
    if (!trail) return [];
    const self = findNode(nodes, selectedId);
    // The trail above a selection opens so the person can see where they are; the selected leaf does
    // not, or tapping a shelf would unfold an empty group that reads as "this shelf has nothing".
    return self && canOpen(self) ? [...trail, selectedId] : trail;
  });
  const [focusId, setFocusId] = useState("");
  const refs = useRef<Record<string, HTMLElement | null>>({});
  const requested = useRef(new Set<string>());
  const open = new Set(expanded);

  function ensureLoaded(node: TreeNode) {
    if (node.children !== undefined || requested.current.has(node.id)) return;
    requested.current.add(node.id);
    onLoadChildren?.(node.id);
  }

  // A selection made outside the tree — a row opened from a duplicate warning, say — still has to
  // be visible inside it, so its branches open themselves and ask for whatever they are missing.
  useEffect(() => {
    if (!revealId) return;
    const trail = ancestorsOf(nodes, revealId);
    if (!trail?.length) return;
    setExpanded((prev) => [...new Set([...prev, ...trail])]);
    const all = flatten(nodes, new Set([...expanded, ...trail]));
    for (const id of trail) {
      const found = all.find((item) => item.node.id === id);
      if (found) ensureLoaded(found.node);
    }
    // Children arrive through `nodes`; walking them again on every fetch would re-open what the
    // person just closed by hand.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revealId, nodes]);

  // A branch that is open and still has no children has to be asked for them — including the one
  // this component opened by itself for the current selection, which no click ever touches. Only
  // open ones: a closed branch keeps its lazy load until someone actually opens it.
  useEffect(() => {
    for (const item of flatten(nodes, open)) {
      if (open.has(item.node.id)) ensureLoaded(item.node);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nodes, expanded]);

  const visible = flatten(nodes, open);
  const tabStopId = focusId || selectedId || nodes[0]?.id || "";

  function toggle(node: TreeNode) {
    setExpanded((prev) => (prev.includes(node.id)
      ? prev.filter((id) => id !== node.id)
      : [...prev, node.id]));
    ensureLoaded(node);
  }

  function moveTo(index: number) {
    const target = visible[Math.max(0, Math.min(index, visible.length - 1))];
    if (!target) return;
    setFocusId(target.node.id);
    refs.current[target.node.id]?.focus();
  }

  function onKeyDown(event: React.KeyboardEvent, node: TreeNode, depth: number, parentId: string) {
    if (node.disabled || !NAV_KEYS.includes(event.key)) return;
    // A row sits inside its branch's own row in the DOM, so a key press on a shelf would otherwise
    // reach the branch above it too and collapse the row the person just left.
    event.stopPropagation();
    const index = visible.findIndex((item) => item.node.id === node.id);
    const branch = canOpen(node);
    event.preventDefault();
    if (event.key === "ArrowDown") {
      event.preventDefault();
      moveTo(index + 1);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      moveTo(index - 1);
    } else if (event.key === "ArrowRight" && branch && !open.has(node.id)) {
      event.preventDefault();
      toggle(node);
    } else if (event.key === "ArrowLeft" && open.has(node.id)) {
      event.preventDefault();
      toggle(node);
    } else if (event.key === "ArrowLeft" && depth > 0) {
      event.preventDefault();
      setFocusId(parentId);
      refs.current[parentId]?.focus();
    } else if (event.key === "Home") {
      event.preventDefault();
      moveTo(0);
    } else if (event.key === "End") {
      event.preventDefault();
      moveTo(visible.length - 1);
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onSelect(node.id);
      if (branch && !open.has(node.id)) toggle(node);
    }
  }

  if (!nodes.length) {
    return emptyLabel
      ? <p className="px-2 py-3 text-xs text-muted-foreground" role="status">{emptyLabel}</p>
      : null;
  }

  function renderNode(node: TreeNode, depth: number, parentId: string) {
    const kids = node.children?.length ?? 0;
    const branch = canOpen(node);
    const isOpen = open.has(node.id);
    const selected = node.id === selectedId;
    const loading = loadingIds.includes(node.id);
    return (
      <li
        key={node.id}
        role="treeitem"
        ref={(el) => { refs.current[node.id] = el; }}
        aria-selected={selected}
        aria-expanded={branch ? isOpen : undefined}
        aria-disabled={node.disabled || undefined}
        tabIndex={node.id === tabStopId ? 0 : -1}
        onFocus={() => setFocusId(node.id)}
        onClick={(event) => {
          if (node.disabled) return;
          // Same nesting hazard as the keyboard: a shelf's tap must not also select its section.
          event.stopPropagation();
          onSelect(node.id);
          if (branch && !isOpen) toggle(node);
        }}
        onKeyDown={(event) => onKeyDown(event, node, depth, parentId)}
        className={cn(
          "cursor-pointer text-left",
          node.disabled && "cursor-not-allowed opacity-50",
        )}
      >
        {/* The selection paint sits on the row, never on the <li>: the <li> also holds this
            branch's children, so painting it would make every shelf look selected too. */}
        <div className={cn(
          "flex min-h-11 items-center gap-0.5 rounded-md pr-1.5 transition-colors lg:min-h-9",
          selected ? "bg-primary/10 text-primary" : "hover:bg-muted/60",
          node.disabled && "hover:bg-transparent",
          depth ? "ml-2.5 border-l border-border/60 pl-1" : "pl-1",
        )}>
          {branch ? (
            /* Decorative twisty: the same state is carried by aria-expanded and by ArrowRight/Left,
               so it stays out of the tab order and out of the accessibility tree. */
            <button
              type="button"
              tabIndex={-1}
              aria-hidden="true"
              onClick={(event) => { event.stopPropagation(); toggle(node); }}
              className="flex h-6 w-5 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:text-foreground"
            >
              {isOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
            </button>
          ) : (
            <span className="w-5 shrink-0" aria-hidden="true" />
          )}
          <span className="min-w-0 flex-1 truncate text-sm font-bold">
            {node.label}
            {node.hint && <span className="ml-1 text-xs font-medium text-muted-foreground">{node.hint}</span>}
          </span>
          {loading && <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-muted-foreground" />}
          {typeof node.count === "number" && (
            <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{node.count}</span>
          )}
          {Boolean(node.pending) && pendingLabel && (
            <span className="shrink-0 rounded-md bg-warning/10 px-1.5 py-0.5 text-[11px] font-bold text-warning">
              {node.pending} {pendingLabel}
            </span>
          )}
        </div>
        {isOpen && (kids ? (
          <ul role="group">{node.children?.map((child) => renderNode(child, depth + 1, node.id))}</ul>
        ) : loading && loadingLabel ? (
          <p className="py-1 pl-7 text-xs text-muted-foreground" role="status">{loadingLabel}</p>
        ) : emptyLabel ? (
          <p className="py-1 pl-7 text-xs text-muted-foreground">{emptyLabel}</p>
        ) : null)}
      </li>
    );
  }

  return (
    <ul role="tree" aria-label={ariaLabel} className={cn("space-y-0.5", className)}>
      {nodes.map((node) => renderNode(node, 0, ""))}
    </ul>
  );
}

export default HierarchyTree;
