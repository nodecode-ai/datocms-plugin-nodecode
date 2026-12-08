export interface PluginParameters {
  apiKey: string;
  baseUrl: string;
  model: string;
  temperature: number;
  maxTokens: number;
  systemPrompt: string;
  enabledFieldActions: boolean;
  sidebarStartOpen: boolean;
}

export const DEFAULT_BASE_URL = 'https://api.nodecode.ai/v1';
export const DEFAULT_MODEL = 'nodecode-cyber-v1';

export const BUILTIN_MODELS = [
  {
    id: 'nodecode-cyber-v1',
    label: 'Nodecode Cyber v1 (1M context, ZDR)',
  },
] as const;

const NON_CHAT_MODEL_IDS = new Set(['nodecode-decide-v1', 'nodecode-image-v1']);

export function isChatCapableModel(modelId: string): boolean {
  return !NON_CHAT_MODEL_IDS.has(modelId.trim().toLowerCase());
}

export const DEFAULT_CONFIG: PluginParameters = {
  apiKey: '',
  baseUrl: DEFAULT_BASE_URL,
  model: DEFAULT_MODEL,
  temperature: 0.4,
  maxTokens: 1200,
  systemPrompt: '',
  enabledFieldActions: true,
  sidebarStartOpen: false,
};

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

export function normalizeBaseUrl(raw: string | undefined | null): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) {
    return DEFAULT_BASE_URL;
  }
  return trimmed.replace(/\/+$/, '');
}

export function validateBaseUrl(raw: string): { ok: true; url: string } | { ok: false; error: string } {
  const normalized = normalizeBaseUrl(raw);
  let parsed: URL;
  try {
    parsed = new URL(normalized);
  } catch {
    return { ok: false, error: 'Base URL must be a valid URL (for example https://api.nodecode.ai/v1).' };
  }

  if (parsed.username || parsed.password) {
    return { ok: false, error: 'Base URL must not embed credentials.' };
  }

  const host = parsed.hostname.toLowerCase();
  if (parsed.protocol === 'https:') {
    return { ok: true, url: normalized };
  }

  if (parsed.protocol === 'http:' && LOOPBACK_HOSTS.has(host)) {
    return { ok: true, url: normalized };
  }

  return {
    ok: false,
    error: 'Base URL must use https:// (plain http:// is allowed only for localhost/127.0.0.1 testing).',
  };
}

export function clampNumber(value: unknown, fallback: number, min: number, max: number): number {
  const parsed = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN;
  if (!Number.isFinite(parsed)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, parsed));
}

export function parsePluginParameters(raw: Record<string, unknown> | undefined | null): PluginParameters {
  const input = raw ?? {};
  const apiKey = typeof input.apiKey === 'string' ? input.apiKey.trim() : '';
  const baseUrlRaw = typeof input.baseUrl === 'string' ? input.baseUrl : DEFAULT_BASE_URL;
  const baseUrlCheck = validateBaseUrl(baseUrlRaw);
  const baseUrl = baseUrlCheck.ok ? baseUrlCheck.url : DEFAULT_BASE_URL;
  const model = typeof input.model === 'string' && input.model.trim() ? input.model.trim() : DEFAULT_MODEL;
  const temperature = clampNumber(input.temperature, DEFAULT_CONFIG.temperature, 0, 2);
  const maxTokens = Math.round(clampNumber(input.maxTokens, DEFAULT_CONFIG.maxTokens, 64, 16384));
  const systemPrompt = typeof input.systemPrompt === 'string' ? input.systemPrompt.trim() : '';
  const enabledFieldActions = typeof input.enabledFieldActions === 'boolean' ? input.enabledFieldActions : true;
  const sidebarStartOpen = typeof input.sidebarStartOpen === 'boolean' ? input.sidebarStartOpen : false;

  return {
    apiKey,
    baseUrl,
    model,
    temperature,
    maxTokens,
    systemPrompt,
    enabledFieldActions,
    sidebarStartOpen,
  };
}

export function toStoredParameters(params: PluginParameters): Record<string, unknown> {
  return {
    apiKey: params.apiKey.trim(),
    baseUrl: normalizeBaseUrl(params.baseUrl),
    model: params.model.trim() || DEFAULT_MODEL,
    temperature: clampNumber(params.temperature, DEFAULT_CONFIG.temperature, 0, 2),
    maxTokens: Math.round(clampNumber(params.maxTokens, DEFAULT_CONFIG.maxTokens, 64, 16384)),
    systemPrompt: params.systemPrompt.trim(),
    enabledFieldActions: Boolean(params.enabledFieldActions),
    sidebarStartOpen: Boolean(params.sidebarStartOpen),
  };
}
