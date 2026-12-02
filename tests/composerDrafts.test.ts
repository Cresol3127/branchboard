import { describe, expect, it } from 'vitest';
import { carryDraft, draftKey, pruneDrafts } from '../src/composer';
import type { Board } from '../src/types';

const node = (id: string) => ({ id, type: 'chat' as const, position: { x: 0, y: 0 }, data: {} });
const board = (id: string, ...ids: string[]) =>
  ({ id, name: id, updatedAt: 0, nodes: ids.map(node), edges: [] }) as unknown as Board;
const k = (dest: string | null) => draftKey('b', dest);

describe('carryDraft', () => {
  it('moves the text to a destination without a draft', () => {
    const next = carryDraft({ [k('a')]: 'hello' }, 'b', 'a', 'c');
    expect(next).toEqual({ [k('c')]: 'hello' });
  });
  it('never touches a destination that has its own draft', () => {
    const drafts = { [k('a')]: 'mine', [k('c')]: 'theirs' };
    expect(carryDraft(drafts, 'b', 'a', 'c')).toBe(drafts);
  });
  it('leaves everything alone when there is nothing to carry or nowhere to go', () => {
    const drafts = { [k('x')]: 'other' };
    expect(carryDraft(drafts, 'b', 'a', 'c')).toBe(drafts);
    expect(carryDraft({ [k('a')]: 'same' }, 'b', 'a', 'a')).toEqual({ [k('a')]: 'same' });
  });
  it('works for the new-conversation destination and merge pairs', () => {
    expect(carryDraft({ [k(null)]: 'idea' }, 'b', null, 'a')).toEqual({ [k('a')]: 'idea' });
    expect(carryDraft({ [k('a')]: 'idea' }, 'b', 'a', 'merge:a,c')).toEqual({
      [k('merge:a,c')]: 'idea',
    });
  });
  it('keeps canvases separate', () => {
    const drafts = { [draftKey('other', 'a')]: 'x' };
    expect(carryDraft(drafts, 'b', 'a', 'c')).toBe(drafts);
  });
});

describe('pruneDrafts', () => {
  it('drops drafts for deleted cards, merged pairs and unknown canvases', () => {
    const boards = [board('b', 'a', 'c')];
    const drafts = {
      [k(null)]: 'new',
      [k('a')]: 'live',
      [k('gone')]: 'deleted card',
      [k('merge:a,c')]: 'pair',
      [k('merge:a,gone')]: 'broken pair',
      [draftKey('old', null)]: 'old canvas',
    };
    expect(pruneDrafts(drafts, boards)).toEqual({
      [k(null)]: 'new',
      [k('a')]: 'live',
      [k('merge:a,c')]: 'pair',
    });
  });
  it('returns the same object when nothing is stale', () => {
    const drafts = { [k('a')]: 'live' };
    expect(pruneDrafts(drafts, [board('b', 'a')])).toBe(drafts);
  });
});
