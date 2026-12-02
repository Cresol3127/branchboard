import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { boardHash, reconcile, syncedBoard, type Known } from '../src/syncCore';
import type { Board } from '../src/types';

const board = (id: string, name = id, extra: Partial<Board> = {}): Board => ({
  id,
  name,
  nodes: [],
  edges: [],
  updatedAt: 1,
  ...extra,
});
const known = (...entries: [Board, number][]): Known =>
  Object.fromEntries(entries.map(([b, revision]) => [b.id, { revision, hash: boardHash(b) }]));
let n = 0;
const makeId = () => `copy-${++n}`;

describe('board sync reconcile', () => {
  it('pushes new local boards and pulls new remote boards', () => {
    const local = board('a');
    const remote = board('b');
    const plan = reconcile(
      [local],
      [{ id: 'b', data: remote, revision: 1, position: 0 }],
      {},
      makeId,
    );
    expect(plan.pushes).toEqual([{ board: local, revision: null }]);
    expect(plan.boards.map((b) => b.id)).toEqual(['a', 'b']);
    expect(plan.known.b.revision).toBe(1);
    expect(plan.changedLocal).toBe(true);
  });

  it('pushes a local edit with the revision it was based on', () => {
    const base = board('a', 'Old');
    const edited = board('a', 'New');
    const plan = reconcile(
      [edited],
      [{ id: 'a', data: base, revision: 4, position: 0 }],
      known([base, 4]),
      makeId,
    );
    expect(plan.pushes).toEqual([{ board: edited, revision: 4 }]);
    expect(plan.changedLocal).toBe(false);
  });

  it('takes a remote edit when this device has no local change', () => {
    const base = board('a', 'Old');
    const remote = board('a', 'Edited elsewhere');
    const plan = reconcile(
      [base],
      [{ id: 'a', data: remote, revision: 5, position: 0 }],
      known([base, 4]),
      makeId,
    );
    expect(plan.boards).toEqual([remote]);
    expect(plan.pushes).toEqual([]);
    expect(plan.known.a).toEqual({ revision: 5, hash: boardHash(remote) });
  });

  it('keeps both sides of a conflict: remote in place, local as a new copy', () => {
    const base = board('a', 'Base');
    const card = { id: 'n', type: 'note' as const, position: { x: 0, y: 0 }, data: {} } as never;
    const mine = board('a', 'Mine', { nodes: [card] });
    const theirs = board('a', 'Theirs');
    const plan = reconcile(
      [mine],
      [{ id: 'a', data: theirs, revision: 9, position: 0 }],
      known([base, 8]),
      makeId,
    );
    expect(plan.conflicts).toBe(1);
    expect(plan.conflictList).toEqual([{ id: 'a', copyId: plan.boards[1].id }]);
    expect(plan.boards[0]).toEqual(theirs);
    expect(plan.boards[1].name).toBe('Mine (conflict copy)');
    expect(plan.boards[1].id).not.toBe('a');
    expect(plan.pushes).toEqual([{ board: plan.boards[1], revision: null }]);
  });

  it('takes the server version of an empty local canvas instead of making a copy', () => {
    const plan = reconcile(
      [board('a', 'Fresh default')],
      [{ id: 'a', data: board('a', 'Real work'), revision: 9, position: 0 }],
      known([board('a', 'Old'), 8]),
      makeId,
    );
    expect(plan.conflicts).toBe(0);
    expect(plan.boards.map((b) => b.name)).toEqual(['Real work']);
    expect(plan.pushes).toEqual([]);
  });

  it('deletes remotely what was deleted here, and locally what was deleted elsewhere', () => {
    const gone = board('gone');
    const removed = board('removed');
    const plan = reconcile(
      [removed],
      [{ id: 'gone', data: gone, revision: 2, position: 0 }],
      known([gone, 2], [removed, 3]),
      makeId,
    );
    expect(plan.deletes).toEqual([{ id: 'gone', revision: 2 }]);
    expect(plan.boards).toEqual([]);
  });

  it('never loses edits to a board deleted on another device, or a deletion racing an edit', () => {
    const base = board('a', 'Base');
    const edited = board('a', 'Edited here');
    const plan = reconcile([edited], [], known([base, 1]), makeId);
    expect(plan.boards).toEqual([edited]);
    expect(plan.pushes).toEqual([{ board: edited, revision: null }]);
    const theirs = board('b', 'Edited there');
    const second = reconcile(
      [],
      [{ id: 'b', data: theirs, revision: 7, position: 0 }],
      known([board('b'), 6]),
      makeId,
    );
    expect(second.deletes).toEqual([]);
    expect(second.boards).toEqual([theirs]);
  });

  it('ignores selection and drag state when deciding what changed', () => {
    const node = {
      id: 'n',
      type: 'chat',
      position: { x: 0, y: 0 },
      data: {},
    } as Board['nodes'][number];
    const plain = board('a', 'A', { nodes: [node] });
    const selected = board('a', 'A', { nodes: [{ ...node, selected: true, dragging: true }] });
    expect(boardHash(selected)).toBe(boardHash(plain));
    expect(syncedBoard(selected).nodes[0]).not.toHaveProperty('selected');
  });
});

describe('Supabase migrations (RLS assumptions)', () => {
  const sql = readdirSync('supabase/migrations')
    .sort()
    .map((file) => readFileSync(`supabase/migrations/${file}`, 'utf8'))
    .join('\n');
  const tables = ['provider_credentials', 'boards', 'workspace_meta', 'stream_leases'];

  it('enables row level security on every table and grants nothing to anon', () => {
    for (const table of tables) {
      expect(sql).toContain(`alter table public.${table} enable row level security;`);
      expect(sql).toMatch(new RegExp(`revoke all on [^;]*public\\.${table}[^;]*from anon;`));
    }
    expect(sql).not.toMatch(/grant [^;]* to anon/i);
  });

  it('scopes every owner policy to the signed-in user with the cached auth.uid() form', () => {
    const policies = sql.match(/create policy [\s\S]*?;/g) ?? [];
    const owner = policies.filter((p) => !p.includes('as restrictive'));
    expect(owner.length).toBeGreaterThanOrEqual(14);
    for (const policy of owner) {
      expect(policy).toContain('to authenticated');
      expect(policy).toContain('(select auth.uid()) = user_id');
      expect(policy).not.toMatch(/using \(true\)|with check \(true\)/);
    }
    for (const table of tables.slice(0, 3))
      for (const action of ['select', 'insert', 'update', 'delete'])
        expect(sql).toMatch(new RegExp(`on public\\.${table}\\s+for ${action} to authenticated`));
  });

  it('keeps guests out of canvas sync with restrictive policies on the cached jwt', () => {
    const latest = sql.slice(sql.lastIndexOf('drop policy "Full accounts only: boards insert"'));
    const restrictive = latest.match(/create policy [\s\S]*?;/g) ?? [];
    expect(restrictive).toHaveLength(4);
    for (const policy of restrictive) {
      expect(policy).toContain('as restrictive');
      expect(policy).toContain("((select auth.jwt()) ->> 'is_anonymous')::boolean) is not true");
    }
    for (const table of ['boards', 'workspace_meta'])
      for (const action of ['insert', 'update'])
        expect(latest).toMatch(new RegExp(`on public\\.${table} as restrictive\\s+for ${action}`));
  });

  it('cleans up idle guests nightly and never exposes the cleanup to clients', () => {
    expect(sql).toContain('create extension if not exists pg_cron;');
    expect(sql).toMatch(/cron\.schedule\('branchboard-delete-idle-guests'/);
    expect(sql).toMatch(/where u\.is_anonymous is true/);
    expect(sql).toContain(
      'revoke all on function public.delete_idle_guests() from public, anon, authenticated;',
    );
  });

  it('keeps only ciphertext for keys and pins function search paths', () => {
    expect(sql).not.toMatch(/api_?key\s+text/i);
    expect(sql).toMatch(/secret text not null/);
    // The abuse limits are triggers, so they also hold for direct REST writes.
    for (const name of ['boards_limit', 'boards_limit_writes', 'stream_leases_limit'])
      expect(sql).toContain(`create trigger ${name}`);
    expect(sql).toContain('create table private.write_counters');
    for (const fn of sql.match(/create function [\s\S]*?\$\$;/g) ?? []) {
      expect(fn).toContain("set search_path = ''");
      // Only the cron-only guest cleanup (it deletes auth users) and the write counter (it
      // updates a table users cannot reach) need definer rights.
      if (fn.includes('security definer'))
        expect(fn).toMatch(/delete_idle_guests|private\.limit_writes/);
    }
  });
});
