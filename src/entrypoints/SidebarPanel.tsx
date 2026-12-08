import { useEffect, useMemo, useRef, useState } from 'react';
import type { RenderItemFormSidebarPanelCtx } from 'datocms-plugin-sdk';
import { Button, Canvas, Spinner } from 'datocms-react-ui';
import {
  chatCompletion,
  extractSeoMetadata,
  NodecodeApiError,
  type ChatUsage,
  type SeoMetadataResult,
} from '../lib/client';
import { parsePluginParameters } from '../lib/config';
import { ASSISTANT_ACTIONS, buildAssistantMessages, type AssistantAction } from '../lib/prompts';
import {
  buildFieldPath,
  buildRecordContext,
  getEditableFieldsForItemType,
  mergeSeoFieldValue,
  readFieldValue,
  stringifyFieldValue,
  type FieldLike,
} from '../lib/recordFields';

interface SidebarPanelProps {
  ctx: RenderItemFormSidebarPanelCtx;
}

export function SidebarPanel({ ctx }: SidebarPanelProps) {
  const config = useMemo(
    () => parsePluginParameters(ctx.plugin.attributes.parameters),
    [ctx.plugin.attributes.parameters],
  );

  const editableFields = useMemo(
    () =>
      getEditableFieldsForItemType(
        ctx.fields as unknown as Record<string, FieldLike | undefined>,
        ctx.itemType.id,
      ),
    [ctx.fields, ctx.itemType.id],
  );

  const [selectedFieldId, setSelectedFieldId] = useState<string>(() => editableFields[0]?.id ?? '');
  const [action, setAction] = useState<AssistantAction>('improve');
  const [targetLanguage, setTargetLanguage] = useState<string>(ctx.locale);
  const [customInstruction, setCustomInstruction] = useState<string>('');
  const [includeContext, setIncludeContext] = useState<boolean>(true);
  const [loading, setLoading] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [refillUrl, setRefillUrl] = useState<string | undefined>(undefined);
  const [generatedText, setGeneratedText] = useState<string>('');
  const [generatedSeo, setGeneratedSeo] = useState<SeoMetadataResult | null>(null);
  const [usage, setUsage] = useState<ChatUsage | undefined>(undefined);
  const [usedModel, setUsedModel] = useState<string>('');
  const abortRef = useRef<AbortController | null>(null);

  const activeField = useMemo(
    () => editableFields.find((f) => f.id === selectedFieldId) ?? editableFields[0],
    [editableFields, selectedFieldId],
  );

  useEffect(() => {
    if (activeField?.fieldType === 'seo' && action !== 'seo' && action !== 'custom') {
      setAction('seo');
    } else if (activeField && activeField.fieldType !== 'seo' && action === 'seo') {
      setAction('improve');
    }
  }, [activeField?.id, activeField?.fieldType]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  if (!config.apiKey) {
    return (
      <Canvas ctx={ctx}>
        <div className="nc-stack">
          <div className="nc-alert">
            Add your Nodecode API key in plugin settings to enable Zero Data Retention drafting and SEO generation.
          </div>
          <Button
            type="button"
            buttonType="primary"
            buttonSize="s"
            fullWidth
            onClick={() => ctx.navigateTo(`/configuration/plugins/${ctx.plugin.id}/edit`)}
          >
            Open plugin settings
          </Button>
        </div>
      </Canvas>
    );
  }

  if (!activeField) {
    return (
      <Canvas ctx={ctx}>
        <div className="nc-alert">
          This model has no editable string, text, markdown, or SEO fields yet.
        </div>
      </Canvas>
    );
  }

  async function handleGenerate() {
    if (!activeField) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setLoading(true);
    setErrorMsg('');
    setRefillUrl(undefined);
    setGeneratedText('');
    setGeneratedSeo(null);
    setUsage(undefined);

    try {
      const rawCurrent = readFieldValue(ctx.formValues, activeField, ctx.locale);
      const currentText = stringifyFieldValue(rawCurrent, activeField.fieldType);
      const recordContext = includeContext
        ? buildRecordContext(
            ctx.formValues,
            ctx.fields as unknown as Record<string, FieldLike | undefined>,
            ctx.itemType.id,
            ctx.locale,
            activeField.apiKey,
          )
        : '';

      const effectiveAction: AssistantAction = activeField.fieldType === 'seo' ? 'seo' : action;

      if (!currentText && !recordContext && effectiveAction !== 'draft' && effectiveAction !== 'custom') {
        throw new Error('The selected field and record context are empty. Enter text or switch to Draft / Custom.');
      }

      const messages = buildAssistantMessages({
        action: effectiveAction,
        fieldLabel: activeField.label,
        fieldType: activeField.fieldType,
        editor: activeField.editor,
        locale: ctx.locale,
        currentText,
        recordContext,
        targetLanguage,
        customInstruction,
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

      setUsedModel(res.model);
      setUsage(res.usage);

      if (activeField.fieldType === 'seo') {
        setGeneratedSeo(extractSeoMetadata(res.content));
      } else {
        setGeneratedText(res.content);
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

  async function handleApply() {
    if (!activeField) return;
    const path = buildFieldPath(activeField, ctx.locale);
    if (activeField.fieldType === 'seo' && generatedSeo) {
      const current = readFieldValue(ctx.formValues, activeField, ctx.locale);
      const merged = mergeSeoFieldValue(current, generatedSeo);
      await ctx.setFieldValue(path, merged);
      ctx.notice(`Updated SEO metadata on "${activeField.label}".`);
      return;
    }
    if (generatedText) {
      await ctx.setFieldValue(path, generatedText);
      ctx.notice(`Applied output to "${activeField.label}".`);
    }
  }

  async function handleCopy() {
    const text = generatedSeo
      ? `Title: ${generatedSeo.title}\nDescription: ${generatedSeo.description}`
      : generatedText;
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      ctx.notice('Copied output to clipboard.');
    } catch {
      ctx.alert('Clipboard write was blocked by the browser.');
    }
  }

  const availableActions =
    activeField.fieldType === 'seo'
      ? ASSISTANT_ACTIONS.filter((a) => a.value === 'seo' || a.value === 'custom')
      : ASSISTANT_ACTIONS.filter((a) => a.value !== 'seo');

  const hasResult = Boolean(generatedText || generatedSeo);

  return (
    <Canvas ctx={ctx}>
      <div className="nc-stack">
        <div className="nc-row-between">
          <span className="nc-badge">{config.model}</span>
          <span className="nc-badge">Locale: {ctx.locale}</span>
        </div>

        <div>
          <label className="nc-label" htmlFor="nc-target-field">
            Target field
          </label>
          <select
            id="nc-target-field"
            className="nc-select"
            value={activeField.id}
            onChange={(e) => {
              setSelectedFieldId(e.target.value);
              setGeneratedText('');
              setGeneratedSeo(null);
              setErrorMsg('');
            }}
          >
            {editableFields.map((f) => (
              <option key={f.id} value={f.id}>
                {f.label} ({f.fieldType}
                {f.localized ? `, ${ctx.locale}` : ''})
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="nc-label" htmlFor="nc-action">
            Action
          </label>
          <select
            id="nc-action"
            className="nc-select"
            value={action}
            onChange={(e) => setAction(e.target.value as AssistantAction)}
          >
            {availableActions.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        {action === 'translate' && (
          <div>
            <label className="nc-label" htmlFor="nc-lang">
              Target language
            </label>
            <input
              id="nc-lang"
              className="nc-input"
              value={targetLanguage}
              placeholder="e.g. Dutch, German, French"
              onChange={(e) => setTargetLanguage(e.target.value)}
            />
          </div>
        )}

        <div>
          <label className="nc-label" htmlFor="nc-instruction">
            {action === 'custom' ? 'Instruction' : 'Extra guidance (optional)'}
          </label>
          <textarea
            id="nc-instruction"
            className="nc-textarea"
            rows={2}
            value={customInstruction}
            placeholder={
              action === 'custom'
                ? 'e.g. Rewrite as 3 bullet takeaways for DevOps engineers.'
                : 'Optional tone, length, or audience constraint.'
            }
            onChange={(e) => setCustomInstruction(e.target.value)}
          />
        </div>

        <label className="nc-checkbox-row">
          <input
            type="checkbox"
            checked={includeContext}
            onChange={(e) => setIncludeContext(e.target.checked)}
          />
          <span>Use other record fields as context</span>
        </label>

        <div className="nc-row">
          <Button
            type="button"
            buttonType="primary"
            buttonSize="s"
            fullWidth={!loading}
            disabled={loading}
            onClick={handleGenerate}
          >
            {loading ? 'Generating...' : 'Generate preview'}
          </Button>
          {loading && (
            <Button
              type="button"
              buttonType="muted"
              buttonSize="s"
              onClick={() => abortRef.current?.abort()}
            >
              Cancel
            </Button>
          )}
        </div>

        {loading && (
          <div className="nc-row" style={{ justifyContent: 'center', padding: '6px 0' }}>
            <Spinner size={20} />
            <span className="nc-meta">Calling {config.model} (ZDR)...</span>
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

        {generatedSeo && (
          <div className="nc-card nc-stack-sm">
            <div className="nc-row-between">
              <strong>SEO preview</strong>
              <span className={generatedSeo.title.length <= 60 ? 'nc-badge nc-badge-ok' : 'nc-badge nc-badge-warn'}>
                Title {generatedSeo.title.length}/60
              </span>
            </div>
            <input
              className="nc-input"
              aria-label="SEO title preview"
              value={generatedSeo.title}
              onChange={(e) => setGeneratedSeo((prev) => (prev ? { ...prev, title: e.target.value } : prev))}
            />
            <div className="nc-row-between">
              <span className="nc-label" style={{ marginBottom: 0 }}>
                Meta description
              </span>
              <span
                className={
                  generatedSeo.description.length <= 160 ? 'nc-badge nc-badge-ok' : 'nc-badge nc-badge-warn'
                }
              >
                Desc {generatedSeo.description.length}/160
              </span>
            </div>
            <textarea
              className="nc-textarea"
              aria-label="SEO description preview"
              value={generatedSeo.description}
              onChange={(e) => setGeneratedSeo((prev) => (prev ? { ...prev, description: e.target.value } : prev))}
            />
          </div>
        )}

        {generatedText && (
          <div className="nc-stack-sm">
            <label className="nc-label" htmlFor="nc-preview-out">
              Preview (editable before applying)
            </label>
            <textarea
              id="nc-preview-out"
              className="nc-textarea nc-preview-textarea"
              value={generatedText}
              onChange={(e) => setGeneratedText(e.target.value)}
            />
          </div>
        )}

        {hasResult && (
          <>
            {usage && (
              <div className="nc-meta">
                {usedModel} - in: {usage.promptTokens ?? '?'}
                {usage.cachedTokens ? ` (${usage.cachedTokens} cached)` : ''}, out: {usage.completionTokens ?? '?'}
              </div>
            )}
            <div className="nc-row">
              <Button type="button" buttonType="primary" buttonSize="s" onClick={handleApply}>
                Apply to field
              </Button>
              <Button type="button" buttonType="muted" buttonSize="s" onClick={handleCopy}>
                Copy
              </Button>
            </div>
          </>
        )}
      </div>
    </Canvas>
  );
}
