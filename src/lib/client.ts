import { validateBaseUrl } from './config';

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface NodecodeModel {
  id: string;
  ownedBy?: string;
  contextLength?: number;
}

export interface ChatUsage {
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
  cachedTokens?: number;
}

export interface ChatResult {
  content: string;
  reasoning?: string;
  model: string;
  usage?: ChatUsage;
}

export interface ClientConfig {
  apiKey: string;
  baseUrl: string;
  model?: string;
  temperature?: number;
  maxTokens?: number;
}

export interface RequestOptions {
  signal?: AbortSignal;
  maxRetries?: number;
  baseDelayMs?: number;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

export interface SeoMetadataResult {
  title: string;
  description: string;
}

const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
const RETRYABLE_STATUS = new Set([429, 502, 503, 504]);

export function redactSecrets(input: string): string {
  return input
    .replace(/sk-nc-[A-Za-z0-9_-]+/g, '[redacted-key]')
    .replace(/sk-[A-Za-z0-9_-]{12,}/g, '[redacted-key]')
    .replace(/(Bearer\s+)[A-Za-z0-9._~+/-]+=*/gi, '$1[redacted-token]');
}

export class NodecodeApiError extends Error {
  readonly status: number;
  readonly code?: string;
  readonly refillUrl?: string;
  readonly retryAfterSeconds?: number;

  constructor(
    message: string,
    opts: {
      status: number;
      code?: string;
      refillUrl?: string;
      retryAfterSeconds?: number;
    },
  ) {
    super(redactSecrets(message));
    this.name = 'NodecodeApiError';
    this.status = opts.status;
    this.code = opts.code;
    this.refillUrl = opts.refillUrl;
    this.retryAfterSeconds = opts.retryAfterSeconds;
  }
}

export function parseRetryAfter(headerValue: string | null): number | undefined {
  if (!headerValue) {
    return undefined;
  }
  const trimmed = headerValue.trim();
  if (/^\d+(\.\d+)?$/.test(trimmed)) {
    const secs = Number(trimmed);
    return Number.isFinite(secs) && secs >= 0 ? Math.min(secs, 60) : undefined;
  }
  const ts = Date.parse(trimmed);
  if (Number.isFinite(ts)) {
    const delta = Math.ceil((ts - Date.now()) / 1000);
    return delta > 0 ? Math.min(delta, 60) : 0;
  }
  return undefined;
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason instanceof Error ? signal.reason : new DOMException('Aborted', 'AbortError'));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal?.reason instanceof Error ? signal.reason : new DOMException('Aborted', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

async function readBoundedText(response: Response): Promise<string> {
  const raw = await response.text();
  if (raw.length > MAX_RESPONSE_BYTES) {
    throw new NodecodeApiError('API response exceeded 2 MiB safety limit.', { status: response.status });
  }
  return raw;
}

function extractSafeRefillUrl(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  try {
    const parsed = new URL(value);
    if (parsed.protocol === 'https:') {
      return parsed.toString();
    }
  } catch {
    return undefined;
  }
  return undefined;
}

function buildErrorFromPayload(status: number, bodyText: string, retryAfterSeconds?: number): NodecodeApiError {
  let detail = '';
  let code: string | undefined;
  let refillUrl: string | undefined;

  try {
    const parsed = JSON.parse(bodyText) as Record<string, unknown>;
    const errObj = (typeof parsed.error === 'object' && parsed.error !== null
      ? parsed.error
      : parsed) as Record<string, unknown>;
    if (typeof errObj.message === 'string') {
      detail = errObj.message;
    } else if (typeof parsed.message === 'string') {
      detail = parsed.message;
    }
    if (typeof errObj.code === 'string') {
      code = errObj.code;
    }
    refillUrl =
      extractSafeRefillUrl(errObj.refill_url) ??
      extractSafeRefillUrl(parsed.refill_url) ??
      extractSafeRefillUrl(errObj.billing_url);
  } catch {
    detail = bodyText.slice(0, 240).trim();
  }

  if (status === 401) {
    return new NodecodeApiError(
      detail ? `Authentication failed (401): ${detail}` : 'Authentication failed (401). Check your Nodecode API key.',
      { status, code },
    );
  }
  if (status === 402) {
    return new NodecodeApiError(
      detail ? `Insufficient credits (402): ${detail}` : 'Insufficient Nodecode credits (402). Top up your account to continue.',
      { status, code, refillUrl: refillUrl ?? 'https://nodecode.ai/account/keys' },
    );
  }
  if (status === 429) {
    const waitHint = retryAfterSeconds !== undefined ? ` Retry after ${retryAfterSeconds}s.` : '';
    return new NodecodeApiError(
      detail ? `Rate limited (429): ${detail}${waitHint}` : `Rate limited (429).${waitHint}`,
      { status, code, retryAfterSeconds },
    );
  }

  return new NodecodeApiError(
    detail ? `Nodecode API error (${status}): ${detail}` : `Nodecode API request failed with HTTP ${status}.`,
    { status, code, refillUrl, retryAfterSeconds },
  );
}

async function fetchJsonWithRetry(
  url: string,
  init: RequestInit,
  options: RequestOptions = {},
): Promise<unknown> {
  const fetchFn = options.fetchImpl ?? fetch;
  const maxRetries = options.maxRetries ?? 2;
  const baseDelayMs = options.baseDelayMs ?? 350;
  const timeoutMs = options.timeoutMs ?? 60_000;

  let attempt = 0;
  while (true) {
    if (options.signal?.aborted) {
      throw options.signal.reason instanceof Error
        ? options.signal.reason
        : new DOMException('Request cancelled.', 'AbortError');
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(new Error('Request timed out.')), timeoutMs);
    const onOuterAbort = () => controller.abort(options.signal?.reason ?? new DOMException('Aborted', 'AbortError'));
    options.signal?.addEventListener('abort', onOuterAbort, { once: true });

    try {
      const response = await fetchFn(url, {
        ...init,
        redirect: 'error',
        signal: controller.signal,
      });

      if (response.status >= 300 && response.status < 400) {
        throw new NodecodeApiError(
          `Refused HTTP ${response.status} redirect to protect API credentials.`,
          { status: response.status },
        );
      }

      const bodyText = await readBoundedText(response);

      if (!response.ok) {
        const retryAfterSeconds = parseRetryAfter(response.headers.get('retry-after'));
        const err = buildErrorFromPayload(response.status, bodyText, retryAfterSeconds);
        if (RETRYABLE_STATUS.has(response.status) && attempt < maxRetries) {
          const waitMs =
            retryAfterSeconds !== undefined && retryAfterSeconds > 0
              ? Math.min(retryAfterSeconds * 1000, 10_000)
              : baseDelayMs * 2 ** attempt;
          attempt += 1;
          await sleep(waitMs, options.signal);
          continue;
        }
        throw err;
      }

      try {
        return JSON.parse(bodyText);
      } catch {
        throw new NodecodeApiError('Nodecode API returned invalid JSON.', { status: response.status });
      }
    } catch (error) {
      if (error instanceof NodecodeApiError) {
        throw error;
      }
      if (options.signal?.aborted) {
        throw error;
      }
      const message = error instanceof Error ? error.message : String(error);
      const causeMsg =
        error instanceof Error && 'cause' in error && error.cause
          ? error.cause instanceof Error
            ? error.cause.message
            : String(error.cause)
          : '';
      if (/redirect/i.test(message) || /redirect/i.test(causeMsg)) {
        throw new NodecodeApiError('Refused HTTP redirect to protect API credentials.', { status: 0 });
      }
      if (attempt < maxRetries && !controller.signal.aborted) {
        attempt += 1;
        await sleep(baseDelayMs * 2 ** (attempt - 1), options.signal);
        continue;
      }
      throw new NodecodeApiError(`Network error contacting Nodecode API: ${message}`, { status: 0 });
    } finally {
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', onOuterAbort);
    }
  }
}

function buildHeaders(apiKey: string, includeJsonBody: boolean): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  if (includeJsonBody) {
    headers['Content-Type'] = 'application/json';
  }
  const trimmedKey = apiKey.trim();
  if (trimmedKey) {
    headers.Authorization = `Bearer ${trimmedKey}`;
  }
  return headers;
}

export async function listModels(
  config: Pick<ClientConfig, 'apiKey' | 'baseUrl'>,
  options: RequestOptions = {},
): Promise<NodecodeModel[]> {
  const checked = validateBaseUrl(config.baseUrl);
  if (!checked.ok) {
    throw new NodecodeApiError(checked.error, { status: 0 });
  }

  let data: { data?: Array<Record<string, unknown>> };
  try {
    data = (await fetchJsonWithRetry(
      `${checked.url}/models`,
      {
        method: 'GET',
        headers: buildHeaders(config.apiKey, false),
      },
      options,
    )) as { data?: Array<Record<string, unknown>> };
  } catch (err) {
    if (err instanceof NodecodeApiError && err.status === 0 && config.apiKey.trim()) {
      try {
        await fetchJsonWithRetry(
          `${checked.url}/models`,
          {
            method: 'GET',
            headers: buildHeaders('', false),
          },
          { ...options, maxRetries: 0 },
        );
        throw new NodecodeApiError(
          'Endpoint is reachable, but authentication was rejected (401). Check your Nodecode API key.',
          { status: 401 },
        );
      } catch (probeErr) {
        if (probeErr instanceof NodecodeApiError && probeErr.status === 401) {
          throw probeErr;
        }
      }
    }
    throw err;
  }

  const rawList = Array.isArray(data?.data) ? data.data : [];
  return rawList
    .filter((entry): entry is Record<string, unknown> => typeof entry === 'object' && entry !== null && typeof entry.id === 'string')
    .map((entry) => ({
      id: entry.id as string,
      ownedBy: typeof entry.owned_by === 'string' ? entry.owned_by : undefined,
      contextLength:
        typeof entry.context_length === 'number'
          ? entry.context_length
          : typeof entry.max_context_length === 'number'
            ? entry.max_context_length
            : undefined,
    }))
    .sort((a, b) => a.id.localeCompare(b.id));
}

export async function chatCompletion(
  config: ClientConfig,
  messages: ChatMessage[],
  options: RequestOptions = {},
): Promise<ChatResult> {
  const checked = validateBaseUrl(config.baseUrl);
  if (!checked.ok) {
    throw new NodecodeApiError(checked.error, { status: 0 });
  }
  if (!config.apiKey.trim()) {
    throw new NodecodeApiError('API key is not configured. Open Settings -> Plugins -> Nodecode AI to add your key.', {
      status: 401,
    });
  }

  const payload = {
    model: config.model?.trim() || 'nodecode-cyber-v1',
    messages,
    temperature: config.temperature ?? 0.4,
    max_tokens: config.maxTokens ?? 1200,
    stream: false,
  };

  const data = (await fetchJsonWithRetry(
    `${checked.url}/chat/completions`,
    {
      method: 'POST',
      headers: buildHeaders(config.apiKey, true),
      body: JSON.stringify(payload),
    },
    options,
  )) as Record<string, unknown>;

  const choices = Array.isArray(data.choices) ? data.choices : [];
  const first = choices[0] as Record<string, unknown> | undefined;
  const message = (first?.message as Record<string, unknown> | undefined) ?? {};
  const rawContent = message.content;

  let content = '';
  if (typeof rawContent === 'string') {
    content = rawContent.trim();
  } else if (Array.isArray(rawContent)) {
    content = rawContent
      .map((part) => (typeof part === 'object' && part !== null && typeof (part as Record<string, unknown>).text === 'string' ? (part as Record<string, unknown>).text : ''))
      .join('')
      .trim();
  }

  if (!content) {
    throw new NodecodeApiError('Model returned an empty response.', { status: 200 });
  }

  const reasoning =
    typeof message.reasoning_content === 'string'
      ? message.reasoning_content.trim()
      : typeof message.reasoning === 'string'
        ? message.reasoning.trim()
        : undefined;

  const usageRaw = data.usage as Record<string, unknown> | undefined;
  const promptDetails = usageRaw?.prompt_tokens_details as Record<string, unknown> | undefined;
  const usage: ChatUsage | undefined = usageRaw
    ? {
        promptTokens: typeof usageRaw.prompt_tokens === 'number' ? usageRaw.prompt_tokens : undefined,
        completionTokens: typeof usageRaw.completion_tokens === 'number' ? usageRaw.completion_tokens : undefined,
        totalTokens: typeof usageRaw.total_tokens === 'number' ? usageRaw.total_tokens : undefined,
        cachedTokens:
          typeof promptDetails?.cached_tokens === 'number'
            ? promptDetails.cached_tokens
            : typeof usageRaw.prompt_cache_hit_tokens === 'number'
              ? usageRaw.prompt_cache_hit_tokens
              : undefined,
      }
    : undefined;

  return {
    content,
    reasoning: reasoning || undefined,
    model: typeof data.model === 'string' ? data.model : payload.model,
    usage,
  };
}

export function extractSeoMetadata(rawText: string): SeoMetadataResult {
  const cleaned = rawText.trim();
  const fenced = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : cleaned;

  const firstBrace = candidate.indexOf('{');
  const lastBrace = candidate.lastIndexOf('}');
  const jsonSlice = firstBrace !== -1 && lastBrace > firstBrace ? candidate.slice(firstBrace, lastBrace + 1) : candidate;

  try {
    const parsed = JSON.parse(jsonSlice) as Record<string, unknown>;
    const title = typeof parsed.title === 'string' ? parsed.title.replace(/\s+/g, ' ').trim() : '';
    const description =
      typeof parsed.description === 'string' ? parsed.description.replace(/\s+/g, ' ').trim() : '';
    if (title || description) {
      return { title, description };
    }
  } catch {
    // Fallback to labeled lines below.
  }

  const titleMatch = cleaned.match(/^(?:seo\s+)?title\s*:\s*(.+)$/im);
  const descMatch = cleaned.match(/^(?:meta\s+)?description\s*:\s*(.+)$/im);
  if (titleMatch || descMatch) {
    return {
      title: (titleMatch?.[1] ?? '').trim().replace(/^["']|["']$/g, ''),
      description: (descMatch?.[1] ?? '').trim().replace(/^["']|["']$/g, ''),
    };
  }

  throw new Error('Could not parse SEO JSON (expected {"title": "...", "description": "..."}).');
}
