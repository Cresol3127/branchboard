import type { Edge } from '@xyflow/react';
import type { BoardNode, Message } from './types';

export function canConnect(source: string, target: string, edges: Edge[]) {
  if (source === target || edges.some((e) => e.source === source && e.target === target))
    return false;
  const visited = new Set<string>();
  const reaches = (id: string): boolean => {
    if (id === source) return true;
    if (visited.has(id)) return false;
    visited.add(id);
    return edges.filter((e) => e.source === id).some((e) => reaches(e.target));
  };
  return !reaches(target);
}

export function nodeMessages(node: BoardNode): Message[] {
  if (node.type === 'note' && node.data.note.trim())
    return [
      {
        id: node.id,
        role: 'user',
        content: `Context note — ${node.data.title}:\n${node.data.note}`,
      },
    ];
  return node.type === 'chat' ? node.data.messages.filter((m) => m.content) : [];
}

/** Request-scoped overrides: exclusions omit content, not traversal through that node. */
export function contextNodesFor(id: string, nodes: BoardNode[], edges: Edge[], includeSelf = true) {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const root = byId.get(id);
  if (!root) return [];
  const excluded = new Set(root.data.contextExclude);
  const parents = new Map<string, Edge[]>();
  edges.forEach((e) => parents.set(e.target, [...(parents.get(e.target) || []), e]));
  const visited = new Set<string>();
  const limits = new Map<string, Set<string> | null>();
  const result: BoardNode[] = [];
  const visit = (key: string, messageIds?: string[]) => {
    if (!limits.has(key)) limits.set(key, messageIds ? new Set(messageIds) : null);
    else if (!messageIds) limits.set(key, null);
    else if (limits.get(key)) messageIds.forEach((messageId) => limits.get(key)!.add(messageId));
    if (visited.has(key)) return;
    visited.add(key);
    (parents.get(key) || []).forEach((edge) =>
      visit(edge.source, edge.data?.historyMessageIds as string[] | undefined),
    );
    const node = byId.get(key);
    if (node && key !== id && node.type !== 'group' && !excluded.has(key)) result.push(node);
  };
  // Mark self first, so a manual source downstream of self cannot duplicate/reorder it.
  visit(id);
  root.data.contextInclude?.forEach((key) => visit(key));
  if (includeSelf && root.type !== 'group') result.push(root);
  return result.map((node) => {
    const limit = limits.get(node.id);
    return limit
      ? {
          ...node,
          data: { ...node.data, messages: node.data.messages.filter((m) => limit.has(m.id)) },
        }
      : node;
  });
}

export function contextFor(id: string, nodes: BoardNode[], edges: Edge[], includeSelf = true) {
  return contextNodesFor(id, nodes, edges, includeSelf).flatMap(nodeMessages);
}

/** Provider-independent heuristic, not billing usage: UTF-8 bytes / 4 + message framing. */
export function estimateTokens(messages: Pick<Message, 'content'>[]) {
  const nonempty = messages.filter((m) => m.content);
  if (!nonempty.length) return 0;
  const encoder = new TextEncoder();
  return (
    3 +
    nonempty.reduce((total, m) => total + Math.ceil(encoder.encode(m.content).length / 4) + 4, 0)
  );
}

/** Count local content once per node (including selected group descendants), never branch totals. */
export function workspaceTokenCounts(nodes: BoardNode[]) {
  const selected = new Set(nodes.filter((n) => n.selected).map((n) => n.id));
  const children = new Map<string, BoardNode[]>();
  nodes.forEach((n) => {
    if (n.parentId) children.set(n.parentId, [...(children.get(n.parentId) || []), n]);
  });
  const visit = (id: string) => {
    for (const child of children.get(id) || []) {
      if (selected.has(child.id)) continue;
      selected.add(child.id);
      visit(child.id);
    }
  };
  [...selected].forEach(visit);
  return nodes.reduce(
    (totals, n) => {
      const count = estimateTokens(nodeMessages(n));
      totals.board += count;
      if (selected.has(n.id)) totals.selected += count;
      return totals;
    },
    { board: 0, selected: 0 },
  );
}

export function absolutePosition(node: BoardNode, nodes: BoardNode[]) {
  const position = { ...node.position };
  const visited = new Set([node.id]);
  let parent = nodes.find((n) => n.id === node.parentId);
  while (parent && !visited.has(parent.id)) {
    visited.add(parent.id);
    position.x += parent.position.x;
    position.y += parent.position.y;
    parent = nodes.find((n) => n.id === parent?.parentId);
  }
  return position;
}

/** Move edited siblings together to the nearest free position, never moving their neighbors.
 * Group descendants travel with their parent; only sibling rectangles are obstacles.
 */
export function resolveNodeCollisions(nodes: BoardNode[], ids: string[], gap = 24): BoardNode[] {
  const moving = new Set(ids);
  const roots = nodes.filter((node) => {
    if (!moving.has(node.id)) return false;
    let parent = nodes.find((n) => n.id === node.parentId);
    while (parent) {
      if (moving.has(parent.id)) return false;
      parent = nodes.find((n) => n.id === parent!.parentId);
    }
    return true;
  });
  let result = nodes;
  for (const parentId of new Set(roots.map((n) => n.parentId))) {
    const edited = roots.filter((n) => n.parentId === parentId);
    const obstacles = result.filter((n) => n.parentId === parentId && !moving.has(n.id));
    const size = (n: BoardNode) => ({
      width: Number(n.style?.width) || n.measured?.width || 340,
      height: Number(n.style?.height) || n.measured?.height || 300,
    });
    const queue = [{ x: 0, y: 0 }];
    const seen = new Set<string>();
    let offset = queue[0];
    let found = false;
    // Bounded best-first search; deterministic fallback also guarantees a free rectangle.
    for (let attempts = 0; queue.length && attempts < 512; attempts++) {
      queue.sort((a, b) => a.x * a.x + a.y * a.y - b.x * b.x - b.y * b.y);
      offset = queue.shift()!;
      const key = `${offset.x},${offset.y}`;
      if (seen.has(key)) continue;
      seen.add(key);
      let collision: { a: BoardNode; b: BoardNode } | undefined;
      for (const a of edited) {
        const sa = size(a);
        const b = obstacles.find((b) => {
          const sb = size(b);
          return (
            a.position.x + offset.x < b.position.x + sb.width + gap &&
            a.position.x + offset.x + sa.width + gap > b.position.x &&
            a.position.y + offset.y < b.position.y + sb.height + gap &&
            a.position.y + offset.y + sa.height + gap > b.position.y
          );
        });
        if (b) {
          collision = { a, b };
          break;
        }
      }
      if (!collision) {
        found = true;
        break;
      }
      const { a, b } = collision;
      const sa = size(a),
        sb = size(b);
      queue.push(
        { x: b.position.x - a.position.x - sa.width - gap, y: offset.y },
        { x: b.position.x + sb.width + gap - a.position.x, y: offset.y },
        { x: offset.x, y: b.position.y - a.position.y - sa.height - gap },
        { x: offset.x, y: b.position.y + sb.height + gap - a.position.y },
      );
    }
    if (!found)
      offset = {
        x:
          Math.max(...obstacles.map((n) => n.position.x + size(n).width)) +
          gap -
          Math.min(...edited.map((n) => n.position.x)),
        y: 0,
      };
    if (!offset.x && !offset.y) continue;
    const editedIds = new Set(edited.map((n) => n.id));
    result = result.map((n) =>
      editedIds.has(n.id)
        ? {
            ...n,
            position: { x: n.position.x + offset.x, y: n.position.y + offset.y },
          }
        : n,
    );
  }
  return result;
}

export function layoutNodes(nodes: BoardNode[], edges: Edge[]) {
  const roots = nodes.filter((n) => !n.parentId);
  const levels = new Map<string, number>();
  const incoming = new Map(nodes.map((n) => [n.id, 0]));
  const outgoing = new Map<string, string[]>();
  for (const n of nodes) levels.set(n.id, 0);
  for (const e of edges) {
    if (!incoming.has(e.source) || !incoming.has(e.target)) continue;
    incoming.set(e.target, incoming.get(e.target)! + 1);
    const targets = outgoing.get(e.source) || [];
    targets.push(e.target);
    outgoing.set(e.source, targets);
  }
  const queue = nodes.filter((n) => incoming.get(n.id) === 0).map((n) => n.id);
  // Each edge is visited once, including shared ancestors in deeply merged graphs.
  for (let i = 0; i < queue.length; i++) {
    const id = queue[i];
    for (const target of outgoing.get(id) || []) {
      levels.set(target, Math.max(levels.get(target)!, levels.get(id)! + 1));
      incoming.set(target, incoming.get(target)! - 1);
      if (incoming.get(target) === 0) queue.push(target);
    }
  }
  const widths = new Map<number, number>();
  roots.forEach((n) => {
    const level = levels.get(n.id)!;
    widths.set(level, Math.max(widths.get(level) || 0, Number(n.style?.width) || 360));
  });
  const rows = new Map<number, number>();
  const columns = new Map<number, number>();
  const maximum = Math.max(0, ...levels.values());
  let x = 80;
  for (let i = 0; i <= maximum; i++) {
    columns.set(i, x);
    x += (widths.get(i) || 360) + 100;
  }
  return nodes.map((n) => {
    if (n.parentId) return n;
    const level = levels.get(n.id)!;
    const y = rows.get(level) || 80;
    rows.set(level, y + (Number(n.style?.height) || 330) + 70);
    return { ...n, position: { x: columns.get(level)!, y } };
  });
}

/**
 * A connection decides what context a card sees when it is asked, regenerated or branched.
 * Once a card holds an answer, that answer was built from the context it had, so removing
 * the connection would change nothing it shows: edges into answered cards are locked.
 * Empty cards and cards whose question has no answer yet can still be disconnected.
 */
export function isEdgeLocked(edge: Pick<Edge, 'target'>, nodes: BoardNode[]) {
  const target = nodes.find((n) => n.id === edge.target);
  return Boolean(
    target?.type === 'chat' &&
    target.data.messages.some((m) => m.role === 'assistant' && m.content.trim()),
  );
}

export type CardPosition = {
  /** Question steps above this card: 0 for a root. Notes feed context and do not count. */
  depth: number;
  /** Conversation cards that feed this one directly (2 or more means a merge). */
  parents: number;
};

/** Where a card sits in its conversation tree, for its "Root" / "Depth N" label. */
export function cardPosition(id: string, nodes: BoardNode[], edges: Edge[]): CardPosition {
  const type = new Map(nodes.map((n) => [n.id, n.type]));
  const parentsOf = (target: string) =>
    edges.filter((e) => e.target === target && type.has(e.source)).map((e) => e.source);
  const memo = new Map<string, number>();
  const depth = (card: string, seen: Set<string>): number => {
    const known = memo.get(card);
    if (known !== undefined) return known;
    if (seen.has(card)) return 0; // Connections are acyclic; guard against bad data anyway.
    seen.add(card);
    let best = 0;
    for (const parent of parentsOf(card))
      best = Math.max(best, depth(parent, seen) + (type.get(parent) === 'chat' ? 1 : 0));
    seen.delete(card);
    memo.set(card, best);
    return best;
  };
  return {
    depth: depth(id, new Set()),
    parents: parentsOf(id).filter((p) => type.get(p) === 'chat').length,
  };
}

/**
 * How many cards with content (messages or note text) a question sent from these cards would
 * see: the cards themselves and everything that feeds them, however far away on the canvas.
 */
export function contextCardCount(from: string[], nodes: BoardNode[], edges: Edge[]): number {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const seen = new Set<string>();
  const queue = [...from];
  while (queue.length) {
    const id = queue.pop()!;
    if (seen.has(id) || !byId.has(id)) continue;
    seen.add(id);
    for (const edge of edges) if (edge.target === id) queue.push(edge.source);
  }
  let count = 0;
  for (const id of seen) {
    const node = byId.get(id)!;
    if (node.type === 'chat' ? node.data.messages.length > 0 : node.data.note.trim()) count++;
  }
  return count;
}

/** Every card connected to `startId` through connections in either direction: its whole tree. */
export function treeNodeIds(nodes: BoardNode[], edges: Edge[], startId: string): Set<string> {
  const known = new Set(nodes.map((n) => n.id));
  const seen = new Set<string>();
  if (!known.has(startId)) return seen;
  const queue = [startId];
  while (queue.length) {
    const id = queue.pop()!;
    if (seen.has(id)) continue;
    seen.add(id);
    for (const e of edges) {
      if (e.source === id && known.has(e.target)) queue.push(e.target);
      if (e.target === id && known.has(e.source)) queue.push(e.source);
    }
  }
  return seen;
}

/**
 * A standalone board holding only `ids`: the connections between them, groups whose parent is
 * not included stand on their own at their world position, and context choices pointing at
 * cards that were left out are dropped. Selection and drag state is not exported.
 */
export function selectionBoard<B extends { name: string; nodes: BoardNode[]; edges: Edge[] }>(
  board: B,
  ids: Set<string>,
): B {
  const chosen = board.nodes.filter((n) => ids.has(n.id));
  const keep = (list?: string[]) => list?.filter((id) => ids.has(id));
  const { annotations: _annotations, ...rest } = board as B & { annotations?: unknown };
  return {
    ...(rest as unknown as B),
    name: `${board.name} (selection)`.slice(0, 200),
    nodes: chosen.map((n) => {
      const { selected: _selected, dragging: _dragging, ...node } = n;
      const orphan = node.parentId && !ids.has(node.parentId);
      const data = { ...node.data };
      if (data.contextInclude) data.contextInclude = keep(data.contextInclude);
      if (data.contextExclude) data.contextExclude = keep(data.contextExclude);
      return {
        ...node,
        ...(orphan ? { parentId: undefined, position: absolutePosition(n, board.nodes) } : {}),
        data,
      } as BoardNode;
    }),
    edges: board.edges
      .filter((e) => ids.has(e.source) && ids.has(e.target))
      .map(({ selected: _selected, ...edge }) => edge as Edge),
  };
}
