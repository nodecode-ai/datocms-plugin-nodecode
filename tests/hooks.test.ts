import { describe, expect, it } from 'vitest';
import {
  buildFieldDropdownActions,
  buildSidebarPanels,
  FIELD_ACTION_IDS,
  SIDEBAR_PANEL_ID,
} from '../src/lib/hooks';
import type { FieldLike } from '../src/lib/recordFields';

describe('DatoCMS plugin SDK hook descriptors', () => {
  it('declares the Nodecode AI sidebar panel with configured startOpen state', () => {
    const closed = buildSidebarPanels({ sidebarStartOpen: false });
    expect(closed[0].id).toBe(SIDEBAR_PANEL_ID);
    expect(closed[0].startOpen).toBe(false);

    const open = buildSidebarPanels({ sidebarStartOpen: true });
    expect(open[0].startOpen).toBe(true);
  });

  it('exposes SEO dropdown actions on seo fields, text actions on text/string fields, and none on unsupported or disabled fields', () => {
    const seoField: FieldLike = {
      id: '1',
      attributes: { api_key: 'seo', label: 'SEO', field_type: 'seo' },
    };
    const textField: FieldLike = {
      id: '2',
      attributes: { api_key: 'body', label: 'Body', field_type: 'text' },
    };
    const intField: FieldLike = {
      id: '3',
      attributes: { api_key: 'count', label: 'Count', field_type: 'integer' },
    };

    const seoGroup = buildFieldDropdownActions(seoField, { enabledFieldActions: true });
    expect(seoGroup).toHaveLength(1);
    expect('actions' in seoGroup[0] && seoGroup[0].actions.map((a) => a.id)).toEqual([
      FIELD_ACTION_IDS.seo,
      FIELD_ACTION_IDS.custom,
    ]);

    const textGroup = buildFieldDropdownActions(textField, { enabledFieldActions: true });
    expect('actions' in textGroup[0] && textGroup[0].actions.map((a) => a.id)).toEqual([
      FIELD_ACTION_IDS.improve,
      FIELD_ACTION_IDS.summarize,
      FIELD_ACTION_IDS.custom,
    ]);

    expect(buildFieldDropdownActions(intField, { enabledFieldActions: true })).toEqual([]);
    expect(buildFieldDropdownActions(textField, { enabledFieldActions: false })).toEqual([]);
  });
});
