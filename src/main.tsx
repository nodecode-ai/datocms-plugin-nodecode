import { StrictMode, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import {
  connect,
  type ExecuteFieldDropdownActionCtx,
  type RenderConfigScreenCtx,
  type RenderItemFormSidebarPanelCtx,
  type RenderModalCtx,
} from 'datocms-plugin-sdk';
import 'datocms-react-ui/styles.css';
import './styles/app.css';
import { ConfigScreen } from './entrypoints/ConfigScreen';
import {
  FieldActionModal,
  type FieldModalParameters,
  type FieldModalResolution,
} from './entrypoints/FieldActionModal';
import { SidebarPanel } from './entrypoints/SidebarPanel';
import { parsePluginParameters } from './lib/config';
import {
  buildFieldDropdownActions,
  buildSidebarPanels,
  FIELD_ACTION_IDS,
  FIELD_MODAL_ID,
  SIDEBAR_PANEL_ID,
} from './lib/hooks';
import type { AssistantAction } from './lib/prompts';
import {
  buildRecordContext,
  mergeSeoFieldValue,
  readValueAtPath,
  stringifyFieldValue,
  type FieldLike,
  type SupportedFieldType,
} from './lib/recordFields';

let root: Root | null = null;

function render(node: ReactNode) {
  const container = document.getElementById('root');
  if (!container) {
    return;
  }
  if (!root) {
    root = createRoot(container);
  }
  root.render(<StrictMode>{node}</StrictMode>);
}

function actionIdToAssistantAction(actionId: string): AssistantAction | null {
  if (actionId === FIELD_ACTION_IDS.improve) return 'improve';
  if (actionId === FIELD_ACTION_IDS.summarize) return 'summarize';
  if (actionId === FIELD_ACTION_IDS.seo) return 'seo';
  if (actionId === FIELD_ACTION_IDS.custom) return 'custom';
  return null;
}

async function handleFieldDropdownAction(actionId: string, ctx: ExecuteFieldDropdownActionCtx) {
  const action = actionIdToAssistantAction(actionId);
  if (!action) {
    return;
  }

  const config = parsePluginParameters(ctx.plugin.attributes.parameters);
  if (!config.apiKey) {
    ctx.alert('Add your Nodecode API key in Settings -> Plugins -> Nodecode AI first.');
    return;
  }

  const fieldType = ctx.field.attributes.field_type as SupportedFieldType;
  const rawCurrent = readValueAtPath(ctx.formValues, ctx.fieldPath);
  const currentText = stringifyFieldValue(rawCurrent, fieldType);
  const recordContext = buildRecordContext(
    ctx.formValues,
    ctx.fields as unknown as Record<string, FieldLike | undefined>,
    ctx.itemType.id,
    ctx.locale,
    ctx.field.attributes.api_key,
  );

  const modalParams: FieldModalParameters = {
    action,
    fieldLabel: ctx.field.attributes.label || ctx.field.attributes.api_key,
    fieldType,
    editor: ctx.field.attributes.appearance.editor,
    locale: ctx.locale,
    currentText,
    recordContext,
  };

  const titleByAction: Record<AssistantAction, string> = {
    draft: 'Nodecode AI - Draft',
    improve: 'Nodecode AI - Improve & proofread',
    expand: 'Nodecode AI - Expand',
    summarize: 'Nodecode AI - Summarize',
    translate: 'Nodecode AI - Translate',
    seo: 'Nodecode AI - Generate SEO metadata',
    custom: 'Nodecode AI - Custom prompt',
  };

  const result = (await ctx.openModal({
    id: FIELD_MODAL_ID,
    title: titleByAction[action],
    width: 'm',
    parameters: modalParams as unknown as Record<string, unknown>,
  })) as FieldModalResolution | null;

  if (!result || !result.apply) {
    return;
  }

  if ('seo' in result) {
    const merged = mergeSeoFieldValue(rawCurrent, result.seo);
    await ctx.setFieldValue(ctx.fieldPath, merged);
    ctx.notice(`Updated SEO metadata on "${modalParams.fieldLabel}".`);
  } else if ('text' in result) {
    await ctx.setFieldValue(ctx.fieldPath, result.text);
    ctx.notice(`Applied output to "${modalParams.fieldLabel}".`);
  }
}

function maybeRenderStandalonePreview(): boolean {
  if (typeof window === 'undefined' || window !== window.top) {
    return false;
  }
  const mode = new URLSearchParams(window.location.search).get('preview');
  if (!mode) {
    return false;
  }

  const mockCssTokens: Record<string, string> = {
    '--base-font-family': "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
    '--monospaced-font-family': "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
    '--font-size-xs': '11px',
    '--font-size-s': '13px',
    '--font-size-m': '14px',
    '--font-size-l': '16px',
    '--font-size-xl': '20px',
    '--font-weight-bold': '600',
    '--spacing-s': '8px',
    '--spacing-m': '12px',
    '--spacing-l': '16px',
    '--spacing-xl': '24px',
    '--negative-spacing-l': '-16px',
    '--material-ease': 'cubic-bezier(0.25, 0.8, 0.25, 1)',
    '--color--surface': '#ffffff',
    '--color--surface-raised': '#ffffff',
    '--color--surface-muted': '#f8fafc',
    '--color--surface-hover': '#f1f5f9',
    '--color--selected--surface': '#eff6ff',
    '--color--backdrop--surface': 'rgba(15, 23, 42, 0.4)',
    '--color--border': '#cbd5e1',
    '--color--border-hover': '#94a3b8',
    '--color--focus--border': '#2563eb',
    '--color--focus--outline': 'rgba(37, 99, 235, 0.2)',
    '--color--ink': '#0f172a',
    '--color--ink-muted': '#475569',
    '--color--ink-subtle': '#64748b',
    '--color--ink-placeholder': '#94a3b8',
    '--color--ink-success': '#15803d',
    '--color--ink-warning': '#b45309',
    '--color--ink-danger': '#dc2626',
    '--color--primary--surface': '#2563eb',
    '--color--primary--surface-hover': '#1d4ed8',
    '--color--primary--surface-active': '#1e40af',
    '--color--primary--surface-secondary': '#3b82f6',
    '--color--primary--ink': '#ffffff',
    '--color--primary-soft--surface': '#eff6ff',
    '--color--primary-soft--ink': '#1d4ed8',
    '--color--danger--surface': '#dc2626',
    '--color--danger--ink': '#ffffff',
    '--color--danger-soft--border': '#fca5a5',
    '--color--danger-soft--outline': 'rgba(220, 38, 38, 0.15)',
    '--color--disabled--surface': '#e2e8f0',
    '--color--disabled--ink': '#94a3b8',
    '--color--tooltip--surface': '#0f172a',
    '--color--tooltip--ink': '#f8fafc',
    '--color--warning-soft--surface': '#fef3c7',
    '--shadow--ambient': '0 1px 2px rgba(15, 23, 42, 0.06)',
    '--shadow--raised': '0 2px 6px rgba(15, 23, 42, 0.08)',
    '--shadow--floating': '0 10px 25px rgba(15, 23, 42, 0.14)',
  };

  const baseMock = {
    colorScheme: 'light',
    bodyPadding: [0, 0, 0, 0],
    cssDesignTokens: mockCssTokens,
    theme: {
      primaryColor: 'rgb(17, 24, 39)',
      accentColor: 'rgb(37, 99, 235)',
      semiTransparentAccentColor: 'rgba(37, 99, 235, 0.12)',
      lightColor: 'rgb(248, 250, 252)',
      darkColor: 'rgb(15, 23, 42)',
    },
    plugin: {
      id: 'preview-plugin',
      attributes: {
        parameters: {
          apiKey: 'sk-nc-preview-demo',
          baseUrl: 'https://api.nodecode.ai/v1',
          model: 'nodecode-cyber-v1',
          temperature: 0.4,
          maxTokens: 1200,
          systemPrompt: 'Write concise, factual technical documentation for developers.',
          enabledFieldActions: true,
          sidebarStartOpen: true,
        },
      },
    },
    startAutoResizer: () => {},
    stopAutoResizer: () => {},
    updateHeight: () => {},
    updatePluginParameters: async () => {},
    notice: () => {},
    alert: () => {},
    navigateTo: async () => {},
    setFieldValue: async () => {},
    locale: 'en',
    itemType: { id: 'model_article', attributes: { name: 'Article', api_key: 'article' } },
    fields: {
      f_title: {
        id: 'f_title',
        attributes: { api_key: 'title', label: 'Headline', field_type: 'string', localized: true, position: 1, appearance: { editor: 'single_line' } },
        relationships: { item_type: { data: { id: 'model_article' } } },
      },
      f_body: {
        id: 'f_body',
        attributes: { api_key: 'body', label: 'Article Body', field_type: 'text', localized: true, position: 2, appearance: { editor: 'markdown' } },
        relationships: { item_type: { data: { id: 'model_article' } } },
      },
      f_seo: {
        id: 'f_seo',
        attributes: { api_key: 'seo', label: 'SEO Settings', field_type: 'seo', localized: true, position: 3, appearance: { editor: 'seo' } },
        relationships: { item_type: { data: { id: 'model_article' } } },
      },
    },
    formValues: {
      title: { en: 'Zero Data Retention AI Workflows for Technical Content Teams' },
      body: { en: 'Publish faster inside DatoCMS without sending draft copy to third-party training pipelines.' },
      seo: { en: { title: null, description: null, image: null, twitter_card: null } },
    },
  };

  if (mode === 'showcase') {
    const configMock = {
      ...baseMock,
      plugin: {
        ...baseMock.plugin,
        attributes: {
          parameters: {
            ...baseMock.plugin.attributes.parameters,
            apiKey: '',
          },
        },
      },
    };
    render(
      <div className="nc-preview-shell">
        <div className="nc-preview-grid">
          <div className="nc-preview-pane">
            <h2 className="nc-preview-pane-title">Plugin Settings (Config Screen)</h2>
            <ConfigScreen ctx={configMock as unknown as RenderConfigScreenCtx} />
          </div>
          <div className="nc-preview-pane">
            <h2 className="nc-preview-pane-title">Record Editor Sidebar Panel</h2>
            <SidebarPanel ctx={baseMock as unknown as RenderItemFormSidebarPanelCtx} />
          </div>
        </div>
      </div>,
    );
    return true;
  }

  if (mode === 'config') {
    render(
      <div className="nc-preview-shell">
        <ConfigScreen ctx={baseMock as unknown as RenderConfigScreenCtx} />
      </div>,
    );
    return true;
  }

  if (mode === 'sidebar') {
    render(
      <div className="nc-preview-shell" style={{ maxWidth: 420 }}>
        <SidebarPanel ctx={baseMock as unknown as RenderItemFormSidebarPanelCtx} />
      </div>,
    );
    return true;
  }

  return false;
}

if (!maybeRenderStandalonePreview()) {
  connect({
    renderConfigScreen(ctx: RenderConfigScreenCtx) {
      render(<ConfigScreen ctx={ctx} />);
    },

    itemFormSidebarPanels(_itemType, ctx) {
      return buildSidebarPanels(ctx.plugin.attributes.parameters);
    },

    renderItemFormSidebarPanel(sidebarPaneId: string, ctx: RenderItemFormSidebarPanelCtx) {
      if (sidebarPaneId === SIDEBAR_PANEL_ID) {
        render(<SidebarPanel ctx={ctx} />);
      }
    },

    fieldDropdownActions(field, ctx) {
      return buildFieldDropdownActions(
        field as unknown as FieldLike,
        ctx.plugin.attributes.parameters,
      );
    },

    async executeFieldDropdownAction(actionId: string, ctx: ExecuteFieldDropdownActionCtx) {
      await handleFieldDropdownAction(actionId, ctx);
    },

    renderModal(modalId: string, ctx: RenderModalCtx) {
      if (modalId === FIELD_MODAL_ID) {
        render(<FieldActionModal ctx={ctx} />);
      }
    },
  });
}
