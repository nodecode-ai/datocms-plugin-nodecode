import { useMemo, useState, type FormEvent } from 'react';
import type { RenderConfigScreenCtx } from 'datocms-plugin-sdk';
import {
  Button,
  Canvas,
  FieldGroup,
  Form,
  Section,
  SwitchField,
  TextareaField,
  TextField,
} from 'datocms-react-ui';
import { listModels, NodecodeApiError, type NodecodeModel } from '../lib/client';
import {
  BUILTIN_MODELS,
  DEFAULT_BASE_URL,
  isChatCapableModel,
  parsePluginParameters,
  toStoredParameters,
  validateBaseUrl,
  type PluginParameters,
} from '../lib/config';

interface ConfigScreenProps {
  ctx: RenderConfigScreenCtx;
}

export function ConfigScreen({ ctx }: ConfigScreenProps) {
  const initial = useMemo(
    () => parsePluginParameters(ctx.plugin.attributes.parameters),
    [ctx.plugin.attributes.parameters],
  );

  const [form, setForm] = useState<PluginParameters>(initial);
  const [showKey, setShowKey] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [discoveredModels, setDiscoveredModels] = useState<NodecodeModel[]>([]);
  const [testState, setTestState] = useState<
    | { kind: 'idle' }
    | { kind: 'ok'; message: string }
    | { kind: 'error'; message: string; refillUrl?: string }
  >({ kind: 'idle' });

  const baseUrlValidation = validateBaseUrl(form.baseUrl);

  const modelOptions = useMemo(() => {
    const seen = new Set<string>();
    const options: Array<{ id: string; label: string }> = [];
    for (const m of discoveredModels) {
      if (!isChatCapableModel(m.id)) continue;
      seen.add(m.id);
      const ctxLabel = m.contextLength ? ` (${Math.round(m.contextLength / 1024)}k ctx)` : '';
      options.push({ id: m.id, label: `${m.id}${ctxLabel}` });
    }
    for (const builtin of BUILTIN_MODELS) {
      if (!seen.has(builtin.id)) {
        seen.add(builtin.id);
        options.push({ id: builtin.id, label: builtin.label });
      }
    }
    if (form.model && !seen.has(form.model)) {
      options.push({ id: form.model, label: `${form.model} (custom)` });
    }
    return options;
  }, [discoveredModels, form.model]);

  async function handleTestConnection() {
    if (!baseUrlValidation.ok) {
      setTestState({ kind: 'error', message: baseUrlValidation.error });
      return;
    }
    setTesting(true);
    setTestState({ kind: 'idle' });
    const started = performance.now();
    try {
      const models = await listModels(
        { apiKey: form.apiKey, baseUrl: baseUrlValidation.url },
        { maxRetries: 1, timeoutMs: 20_000 },
      );
      const elapsed = Math.round(performance.now() - started);
      setDiscoveredModels(models);
      const names = models.slice(0, 4).map((m) => m.id).join(', ');
      setTestState({
        kind: 'ok',
        message: `Connected in ${elapsed} ms. Found ${models.length} model${models.length === 1 ? '' : 's'}${names ? `: ${names}` : ''}.`,
      });
    } catch (err) {
      const refillUrl = err instanceof NodecodeApiError ? err.refillUrl : undefined;
      const message = err instanceof Error ? err.message : 'Connection failed.';
      setTestState({ kind: 'error', message, refillUrl });
    } finally {
      setTesting(false);
    }
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!baseUrlValidation.ok) {
      setTestState({ kind: 'error', message: baseUrlValidation.error });
      return;
    }
    setSaving(true);
    try {
      await ctx.updatePluginParameters(toStoredParameters(form));
      ctx.notice('Nodecode AI settings saved.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not save plugin settings.';
      ctx.alert(msg);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Canvas ctx={ctx}>
      <Form onSubmit={handleSubmit}>
        <div className="nc-stack">
          <div className="nc-card nc-stack-sm">
            <div className="nc-row-between">
              <strong>Nodecode AI (Cyber v1)</strong>
              <span className="nc-badge">Zero Data Retention</span>
            </div>
            <p className="nc-hint" style={{ margin: 0 }}>
              Draft, refine, translate, and generate SEO metadata directly inside DatoCMS records using{' '}
              <a className="nc-link" href="https://nodecode.ai/cyber" target="_blank" rel="noreferrer">
                Nodecode Cyber v1
              </a>
              . Requests go directly from your browser to the API endpoint with zero prompt storage. Create an API key
              at{' '}
              <a className="nc-link" href="https://nodecode.ai/account/keys" target="_blank" rel="noreferrer">
                nodecode.ai/account/keys
              </a>
              .
            </p>
          </div>

          <FieldGroup>
            <TextField
              id="nc-api-key"
              name="apiKey"
              label="Nodecode API key"
              placeholder="sk-nc-..."
              value={form.apiKey}
              onChange={(val) => setForm((prev) => ({ ...prev, apiKey: val }))}
              hint="Stored in DatoCMS plugin parameters. Never logged or printed in errors."
              textInputProps={{
                type: showKey ? 'text' : 'password',
                autoComplete: 'off',
              }}
            />

            <div className="nc-row">
              <Button type="button" buttonSize="xs" buttonType="muted" onClick={() => setShowKey((s) => !s)}>
                {showKey ? 'Hide key' : 'Show key'}
              </Button>
              {form.apiKey && (
                <Button
                  type="button"
                  buttonSize="xs"
                  buttonType="muted"
                  onClick={() => setForm((prev) => ({ ...prev, apiKey: '' }))}
                >
                  Clear key
                </Button>
              )}
              <Button
                type="button"
                buttonSize="xs"
                buttonType="muted"
                disabled={testing}
                onClick={handleTestConnection}
              >
                {testing ? 'Testing...' : 'Test connection & fetch models'}
              </Button>
            </div>

            {testState.kind === 'ok' && <div className="nc-alert nc-alert-ok">{testState.message}</div>}
            {testState.kind === 'error' && (
              <div className="nc-alert nc-alert-error">
                {testState.message}{' '}
                {testState.refillUrl && (
                  <a className="nc-link" href={testState.refillUrl} target="_blank" rel="noreferrer">
                    Refill credits
                  </a>
                )}
              </div>
            )}

            <div>
              <label className="nc-label" htmlFor="nc-model">
                Default model
              </label>
              <select
                id="nc-model"
                className="nc-select"
                value={form.model}
                onChange={(e) => setForm((prev) => ({ ...prev, model: e.target.value }))}
              >
                {modelOptions.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
              <div className="nc-hint" style={{ marginTop: 4 }}>
                Defaults to <code>nodecode-cyber-v1</code> (1M context, architectural Zero Data Retention).
              </div>
            </div>

            <TextField
              id="nc-base-url"
              name="baseUrl"
              label="API base URL"
              placeholder={DEFAULT_BASE_URL}
              value={form.baseUrl}
              onChange={(val) => setForm((prev) => ({ ...prev, baseUrl: val }))}
              error={baseUrlValidation.ok ? undefined : baseUrlValidation.error}
              hint="Defaults to https://api.nodecode.ai/v1. HTTPS is enforced for remote endpoints."
            />
          </FieldGroup>

          <Section title="Editorial defaults & UI hooks" collapsible={{ isOpen: advancedOpen, onToggle: () => setAdvancedOpen((v) => !v) }}>
            <FieldGroup>
              <div className="nc-row">
                <div style={{ flex: 1, minWidth: 160 }}>
                  <TextField
                    id="nc-temperature"
                    name="temperature"
                    label="Temperature (0 - 2)"
                    value={String(form.temperature)}
                    onChange={(val) =>
                      setForm((prev) => ({
                        ...prev,
                        temperature: Number.isFinite(Number(val)) ? Number(val) : prev.temperature,
                      }))
                    }
                    textInputProps={{ type: 'number', min: 0, max: 2, step: 0.1 }}
                  />
                </div>
                <div style={{ flex: 1, minWidth: 160 }}>
                  <TextField
                    id="nc-max-tokens"
                    name="maxTokens"
                    label="Max output tokens"
                    value={String(form.maxTokens)}
                    onChange={(val) =>
                      setForm((prev) => ({
                        ...prev,
                        maxTokens: Number.isFinite(Number(val)) ? Math.round(Number(val)) : prev.maxTokens,
                      }))
                    }
                    textInputProps={{ type: 'number', min: 64, max: 16384, step: 64 }}
                  />
                </div>
              </div>

              <TextareaField
                id="nc-system-prompt"
                name="systemPrompt"
                label="Brand / editorial style guide (optional)"
                placeholder="Example: Keep copy direct and technical. Use active voice and plain dashes."
                value={form.systemPrompt}
                onChange={(val) => setForm((prev) => ({ ...prev, systemPrompt: val }))}
                hint="Prepended to every request across sidebar and field dropdown actions."
              />

              <SwitchField
                id="nc-field-actions"
                name="enabledFieldActions"
                label="Enable field dropdown quick actions"
                hint="Adds a Nodecode AI submenu to string, text, markdown, and SEO fields."
                value={form.enabledFieldActions}
                onChange={(val) => setForm((prev) => ({ ...prev, enabledFieldActions: val }))}
              />

              <SwitchField
                id="nc-sidebar-open"
                name="sidebarStartOpen"
                label="Expand Nodecode AI sidebar panel by default"
                hint="When disabled, the panel stays collapsed until an editor opens it."
                value={form.sidebarStartOpen}
                onChange={(val) => setForm((prev) => ({ ...prev, sidebarStartOpen: val }))}
              />
            </FieldGroup>
          </Section>

          <Button type="submit" fullWidth buttonType="primary" disabled={saving || !baseUrlValidation.ok}>
            {saving ? 'Saving...' : 'Save settings'}
          </Button>
        </div>
      </Form>
    </Canvas>
  );
}
