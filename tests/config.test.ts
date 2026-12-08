import { describe, expect, it } from 'vitest';
import {
  DEFAULT_BASE_URL,
  DEFAULT_MODEL,
  isChatCapableModel,
  normalizeBaseUrl,
  parsePluginParameters,
  toStoredParameters,
  validateBaseUrl,
} from '../src/lib/config';

describe('config validation and normalization', () => {
  it('defaults empty base URLs to https://api.nodecode.ai/v1', () => {
    expect(normalizeBaseUrl('')).toBe(DEFAULT_BASE_URL);
    expect(normalizeBaseUrl('  https://api.nodecode.ai/v1///  ')).toBe(DEFAULT_BASE_URL);
  });

  it('enforces https for remote endpoints and allows loopback http only for local testing', () => {
    expect(validateBaseUrl('https://api.nodecode.ai/v1')).toEqual({
      ok: true,
      url: 'https://api.nodecode.ai/v1',
    });
    expect(validateBaseUrl('http://127.0.0.1:8787/v1').ok).toBe(true);
    expect(validateBaseUrl('http://localhost:8787/v1').ok).toBe(true);
    expect(validateBaseUrl('http://api.nodecode.ai/v1').ok).toBe(false);
    expect(validateBaseUrl('https://user:pass@api.nodecode.ai/v1').ok).toBe(false);
    expect(validateBaseUrl('not-a-url').ok).toBe(false);
  });

  it('clamps numeric parameters and sanitizes raw DatoCMS plugin parameters', () => {
    const parsed = parsePluginParameters({
      apiKey: '  sk-nc-demo  ',
      baseUrl: 'http://evil.example.com/v1',
      model: '  ',
      temperature: 9,
      maxTokens: 12,
      systemPrompt: '  Keep it concise.  ',
      enabledFieldActions: false,
      sidebarStartOpen: true,
    });

    expect(parsed).toEqual({
      apiKey: 'sk-nc-demo',
      baseUrl: DEFAULT_BASE_URL,
      model: DEFAULT_MODEL,
      temperature: 2,
      maxTokens: 64,
      systemPrompt: 'Keep it concise.',
      enabledFieldActions: false,
      sidebarStartOpen: true,
    });

    const stored = toStoredParameters(parsed);
    expect(stored.model).toBe(DEFAULT_MODEL);
    expect(stored.maxTokens).toBe(64);
  });

  it('filters non-chat specialized endpoints out of the writing model selector', () => {
    expect(isChatCapableModel('nodecode-cyber-v1')).toBe(true);
    expect(isChatCapableModel('nodecode-decide-v1')).toBe(false);
    expect(isChatCapableModel('nodecode-image-v1')).toBe(false);
  });
});
