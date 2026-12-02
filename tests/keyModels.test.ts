import { describe, expect, it } from 'vitest';
import { catalogModelChoices, keyModels, otherKeyModels } from '../src/modelCatalog';
import { isChatModel } from '../src/modelGeneration';
import type { PublicProvider } from '../src/providers';

const provider = { id: 'openai', name: 'OpenAI', configured: true, hasKey: true } as PublicProvider;
const catalog = {
  loading: false,
  providers: {
    openai: { models: ['gpt-new', 'gpt-mini', 'gpt-locked'], source: 'models.dev', updatedAt: 1 },
  },
} as never;

describe('models the saved key can use', () => {
  it('shows the public latest list until the key has been checked', () => {
    expect(catalogModelChoices(provider, catalog)).toEqual(['gpt-locked', 'gpt-mini', 'gpt-new']);
    expect(keyModels(provider, { loading: false, error: 'offline' })).toBeUndefined();
  });
  it('keeps only latest models the key lists, and offers the rest separately', () => {
    const discovery = { loading: false, accessible: ['gpt-new', 'gpt-mini', 'gpt-old'] };
    expect(catalogModelChoices(provider, catalog, discovery)).toEqual(['gpt-mini', 'gpt-new']);
    expect(otherKeyModels(provider, catalog, discovery)).toEqual(['gpt-old']);
  });
  it('falls back to the public list when the check failed', () => {
    const discovery = { loading: false, accessible: ['gpt-new'], error: 'timed out' };
    expect(catalogModelChoices(provider, catalog, discovery)).toHaveLength(3);
    expect(otherKeyModels(provider, catalog, discovery)).toEqual([]);
  });
  it('drops embedding, speech, image and moderation models from provider lists', () => {
    for (const id of [
      'text-embedding-3-small',
      'whisper-1',
      'tts-1-hd',
      'dall-e-3',
      'gpt-image-1',
      'omni-moderation-latest',
      'gpt-4o-realtime-preview',
      'davinci-002',
    ])
      expect(isChatModel('openai', id), id).toBe(false);
    for (const id of ['gpt-4o', 'gpt-5-mini', 'o3'])
      expect(isChatModel('openai', id), id).toBe(true);
    expect(isChatModel('groq', 'whisper-large-v3')).toBe(false);
    expect(isChatModel('groq', 'llama-3.3-70b-versatile')).toBe(true);
    expect(isChatModel('anthropic', 'claude-sonnet-4')).toBe(true);
  });
});
