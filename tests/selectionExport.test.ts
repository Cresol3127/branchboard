import { describe, expect, it } from 'vitest';
import { selectionBoard, treeNodeIds } from '../src/graph';
import type { Board, BoardNode } from '../src/types';

const node = (id: string, extra: Partial<BoardNode> = {}): BoardNode =>
  ({
    id,
    type: 'chat',
    position: { x: 0, y: 0 },
    data: { title: id, note: '', color: 'sage', messages: [] },
    ...extra,
  }) as BoardNode;
const edge = (source: string, target: string) => ({ id: `${source}-${target}`, source, target });
const board = (nodes: BoardNode[], edges: ReturnType<typeof edge>[]): Board =>
  ({ id: 'b', name: 'Work', updatedAt: 0, nodes, edges }) as unknown as Board;

describe('treeNodeIds', () => {
  it('finds a whole connected tree in both directions and leaves other trees out', () => {
    const edges = [edge('r', 'a'), edge('r', 'b'), edge('a', 'm'), edge('b', 'm'), edge('x', 'y')];
    const nodes = ['r', 'a', 'b', 'm', 'x', 'y', 'solo'].map((id) => node(id));
    expect([...treeNodeIds(nodes, edges, 'm')].sort()).toEqual(['a', 'b', 'm', 'r']);
    expect([...treeNodeIds(nodes, edges, 'solo')]).toEqual(['solo']);
    expect(treeNodeIds(nodes, edges, 'missing').size).toBe(0);
  });
});

describe('selectionBoard', () => {
  it('keeps only chosen cards and the connections between them', () => {
    const b = board(
      [node('a', { selected: true }), node('b'), node('c')],
      [edge('a', 'b'), edge('b', 'c')],
    );
    const part = selectionBoard(b, new Set(['a', 'b']));
    expect(part.nodes.map((n) => n.id)).toEqual(['a', 'b']);
    expect(part.edges.map((e) => e.id)).toEqual(['a-b']);
    expect(part.name).toBe('Work (selection)');
    expect(part.nodes.some((n) => 'selected' in n)).toBe(false);
  });
  it('drops context choices that point at cards left out, and detaches orphaned group children', () => {
    const group = node('g', { type: 'group', position: { x: 100, y: 50 } });
    const child = node('k', {
      parentId: 'g',
      position: { x: 10, y: 20 },
      data: { title: 'k', note: '', color: 'sage', messages: [], contextInclude: ['k', 'gone'] },
    });
    const part = selectionBoard(board([group, child], []), new Set(['k']));
    expect(part.nodes[0].parentId).toBeUndefined();
    expect(part.nodes[0].position).toEqual({ x: 110, y: 70 });
    expect(part.nodes[0].data.contextInclude).toEqual(['k']);
  });
});
