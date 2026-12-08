import type { DropdownAction, DropdownActionGroup, ItemFormSidebarPanel } from 'datocms-plugin-sdk';
import { parsePluginParameters } from './config';
import { isSupportedTargetField, type FieldLike } from './recordFields';

export const SIDEBAR_PANEL_ID = 'nodecode-ai-assistant';
export const FIELD_MODAL_ID = 'nodecode-field-action-modal';

export const FIELD_ACTION_IDS = {
  improve: 'nodecode-improve',
  summarize: 'nodecode-summarize',
  seo: 'nodecode-seo',
  custom: 'nodecode-custom',
} as const;

export function buildSidebarPanels(rawParameters: Record<string, unknown> | null | undefined): ItemFormSidebarPanel[] {
  const params = parsePluginParameters(rawParameters);
  return [
    {
      id: SIDEBAR_PANEL_ID,
      label: 'Nodecode AI',
      startOpen: params.sidebarStartOpen,
      placement: ['before', 'info'],
    },
  ];
}

export function buildFieldDropdownActions(
  field: FieldLike,
  rawParameters: Record<string, unknown> | null | undefined,
): Array<DropdownAction | DropdownActionGroup> {
  const params = parsePluginParameters(rawParameters);
  if (!params.enabledFieldActions || !isSupportedTargetField(field)) {
    return [];
  }

  const fieldType = field.attributes.field_type;
  const actions: DropdownAction[] =
    fieldType === 'seo'
      ? [
          {
            id: FIELD_ACTION_IDS.seo,
            label: 'Generate SEO metadata',
            icon: 'search',
          },
          {
            id: FIELD_ACTION_IDS.custom,
            label: 'Custom prompt...',
            icon: 'bolt',
          },
        ]
      : [
          {
            id: FIELD_ACTION_IDS.improve,
            label: 'Improve & proofread',
            icon: 'pen',
          },
          {
            id: FIELD_ACTION_IDS.summarize,
            label: 'Summarize',
            icon: 'compress',
          },
          {
            id: FIELD_ACTION_IDS.custom,
            label: 'Custom prompt...',
            icon: 'bolt',
          },
        ];

  return [
    {
      label: 'Nodecode AI',
      icon: 'bolt',
      actions,
    },
  ];
}
