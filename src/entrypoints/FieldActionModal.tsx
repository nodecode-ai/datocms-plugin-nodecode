import { useEffect, useMemo, useRef, useState } from 'react';
import type { RenderModalCtx } from 'datocms-plugin-sdk';
import { Button, Canvas, Spinner } from 'datocms-react-ui';
import {
  chatCompletion,
  extractSeoMetadata,
  NodecodeApiError,
  type ChatUsage,
  type SeoMetadataResult,
} from '../lib/client';
import { parsePluginParameters } from '../lib/config';
import { buildAssistantMessages, type AssistantAction } from '../lib/prompts';
import type { SupportedFieldType } from '../lib/recordFields';

export interface FieldModalParameters {
  action: AssistantAction;
  fieldLabel: string;
  fieldType: SupportedFieldType;
  editor: string;
  locale: string;
  currentText: string;
  recordContext: string;
}

export type FieldModalResolution =
  | { apply: false }
  | { apply: true; text: string }
  | { apply: true; seo: SeoMetadataResult };

interface FieldActionModalProps {
  ctx: RenderModalCtx;
}

export function FieldActionModal({ ctx }: FieldActionModalProps) {
  const config = useMemo(
    () => parsePluginParameters(ctx.plugin.attributes.parameters),
    [ctx.plugin.attributes.parameters],
  );
  const params = ctx.parameters as unknown as FieldModalParameters;

  const [instruction, setInstruction] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [refillUrl, setRefillUrl] = useState<string | undefined>(undefined);
  const [outputText, setOutputText] = useState('');
  const [outputSeo, setOutputSeo] = useState<SeoMetadataResult | null>(null);
  const [usage, setUsage] = useState<ChatUsage | undefined>(undefined);
  const abortRef = useRef<AbortController | null>(null);

  async function runGeneration(extraInstruction = instruction) {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setLoading(true);
    setErrorMsg('');
    setRefillUrl(undefined);

    try {
      const messages = buildAssistantMessages({
        action: params.action,
        fieldLabel: params.fieldLabel,
        fieldType: params.fieldType,
        editor: params.editor,
        locale: params.locale,
        currentText: params.currentText,
        recordContext: params.recordContext,
        customInstruction: extraInstruction,
        customSystemPrompt: config.systemPrompt,
      });

      const res = await chatCompletion(
        {
          apiKey: config.apiKey,
          baseUrl: config.baseUrl,
          model: config.model,
          temperature: config.temperature,
          maxTokens: config.maxTokens,
        },
        messages,
        { signal: controller.signal },
      );

      setUsage(res.usage);
      if (params.fieldType === 'seo') {
        setOutputSeo(extractSeoMetadata(res.content));
        setOutputText('');
      } else {
        setOutputText(res.content);
        setOutputSeo(null);
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }
      if (err instanceof NodecodeApiError) {
        setErrorMsg(err.message);
        setRefillUrl(err.refillUrl);
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'Generation failed.');
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (params.action !== 'custom' && config.apiKey) {
      void runGeneration('');
    }
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  return (
    <Canvas ctx={ctx}>
      <div className="nc-stack">
        <div className="nc-row-between">
          <strong>
            {params.fieldLabel} ({params.locale})
          </strong>
          <span className="nc-badge">{config.model}</span>
        </div>

        <div>
          <label className="nc-label" htmlFor="nc-modal-inst">
            {params.action === 'custom' ? 'Prompt instruction' : 'Refine instruction (optional)'}
          </label>
          <textarea
            id="nc-modal-inst"
            className="nc-textarea"
            rows={2}
            value={instruction}
            placeholder="Example: Make this tighter and geared toward engineering leads."
            onChange={(e) => setInstruction(e.target.value)}
          />
        </div>

        <div className="nc-row">
          <Button type="button" buttonType="primary" buttonSize="s" disabled={loading} onClick={() => runGeneration()}>
            {loading ? 'Generating...' : outputText || outputSeo ? 'Regenerate' : 'Generate'}
          </Button>
          {loading && (
            <Button type="button" buttonType="muted" buttonSize="s" onClick={() => abortRef.current?.abort()}>
              Cancel
            </Button>
          )}
        </div>

        {loading && (
          <div className="nc-row">
            <Spinner size={20} />
            <span className="nc-meta">Running Zero Data Retention request...</span>
          </div>
        )}

        {errorMsg && (
          <div className="nc-alert nc-alert-error">
            {errorMsg}{' '}
            {refillUrl && (
              <a className="nc-link" href={refillUrl} target="_blank" rel="noreferrer">
                Refill credits
              </a>
            )}
          </div>
        )}

        {outputSeo && (
          <div className="nc-card nc-stack-sm">
            <div className="nc-row-between">
              <span className="nc-label" style={{ marginBottom: 0 }}>
                SEO Title
              </span>
              <span className={outputSeo.title.length <= 60 ? 'nc-badge nc-badge-ok' : 'nc-badge nc-badge-warn'}>
                {outputSeo.title.length}/60
              </span>
            </div>
            <input
              className="nc-input"
              value={outputSeo.title}
              onChange={(e) => setOutputSeo((prev) => (prev ? { ...prev, title: e.target.value } : prev))}
            />
            <div className="nc-row-between">
              <span className="nc-label" style={{ marginBottom: 0 }}>
                Meta description
              </span>
              <span
                className={outputSeo.description.length <= 160 ? 'nc-badge nc-badge-ok' : 'nc-badge nc-badge-warn'}
              >
                {outputSeo.description.length}/160
              </span>
            </div>
            <textarea
              className="nc-textarea"
              value={outputSeo.description}
              onChange={(e) => setOutputSeo((prev) => (prev ? { ...prev, description: e.target.value } : prev))}
            />
          </div>
        )}

        {outputText && (
          <div>
            <label className="nc-label" htmlFor="nc-modal-out">
              Output preview
            </label>
            <textarea
              id="nc-modal-out"
              className="nc-textarea nc-preview-textarea"
              value={outputText}
              onChange={(e) => setOutputText(e.target.value)}
            />
          </div>
        )}

        {usage && (
          <div className="nc-meta">
            Tokens - in: {usage.promptTokens ?? '?'}
            {usage.cachedTokens ? ` (${usage.cachedTokens} cached)` : ''}, out: {usage.completionTokens ?? '?'}
          </div>
        )}

        <hr className="nc-divider" />
        <div className="nc-row-between">
          <Button type="button" buttonType="muted" buttonSize="s" onClick={() => ctx.resolve({ apply: false })}>
            Close
          </Button>
          <Button
            type="button"
            buttonType="primary"
            buttonSize="s"
            disabled={!outputText && !outputSeo}
            onClick={() => {
              if (outputSeo) {
                ctx.resolve({ apply: true, seo: outputSeo } satisfies FieldModalResolution);
              } else {
                ctx.resolve({ apply: true, text: outputText } satisfies FieldModalResolution);
              }
            }}
          >
            Apply to field
          </Button>
        </div>
      </div>
    </Canvas>
  );
}
