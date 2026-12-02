import { describe, expect, it } from 'vitest';
import { friendlyError } from '../src/errorMessage';

const kind = (raw: string) => friendlyError(raw).kind;

describe('friendlyError', () => {
  it('recognises the usual provider failures from their own words', () => {
    expect(kind('Incorrect API key provided: sk-…abcd.')).toBe('auth');
    expect(kind('invalid x-api-key')).toBe('auth');
    expect(kind('API key not valid. Please pass a valid API key.')).toBe('auth');
    expect(kind('Add API key in settings')).toBe('auth');
    expect(
      kind('You exceeded your current quota, please check your plan and billing details.'),
    ).toBe('quota');
    expect(kind('Provider quota exceeded')).toBe('quota');
    expect(kind('Rate limit reached for requests')).toBe('rate');
    expect(kind('Overloaded')).toBe('rate');
    expect(kind('The model `gpt-9` does not exist or you do not have access to it.')).toBe('model');
    expect(kind('Select a valid model in this node.')).toBe('model');
    expect(kind('Google blocked the prompt: SAFETY.')).toBe('blocked');
  });
  it('recognises connection problems from every browser', () => {
    for (const raw of [
      'Failed to fetch',
      'NetworkError when attempting to fetch resource.',
      'Load failed',
    ])
      expect(kind(raw)).toBe('network');
    expect(kind('The request timed out. Please retry.')).toBe('timeout');
    expect(kind('The provider disconnected before finishing. You can retry this response.')).toBe(
      'interrupted',
    );
    expect(kind('Response interrupted. Retry to generate again.')).toBe('interrupted');
  });
  it('keeps the budget message as it is and falls back calmly for anything else', () => {
    const budget =
      'Estimated input (9 tokens) exceeds the context budget (5). Adjust context or raise the budget. Nothing was sent.';
    expect(friendlyError(budget)).toMatchObject({ kind: 'budget', title: budget, details: false });
    const unknown = friendlyError('Some strange provider text');
    expect(unknown).toMatchObject({ kind: 'unknown', details: true });
    expect(unknown.title).not.toContain('strange');
  });
  it('never makes the raw text the headline', () => {
    const info = friendlyError('Quota exceeded: sk-secret-looking 500 stack trace');
    expect(info.title).not.toMatch(/sk-|stack/);
  });
});
