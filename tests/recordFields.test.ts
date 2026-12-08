import { describe, expect, it } from 'vitest';
import {
  buildFieldPath,
  buildRecordContext,
  extractDastText,
  getEditableFieldsForItemType,
  mergeSeoFieldValue,
  readFieldValue,
  readValueAtPath,
  type FieldLike,
} from '../src/lib/recordFields';

const sampleFields: Record<string, FieldLike> = {
  f_title: {
    id: 'f_title',
    attributes: { api_key: 'title', label: 'Headline', field_type: 'string', localized: true, position: 1, appearance: { editor: 'single_line' } },
    relationships: { item_type: { data: { id: 'model_1' } } },
  },
  f_body: {
    id: 'f_body',
    attributes: { api_key: 'body', label: 'Body', field_type: 'text', localized: true, position: 2, appearance: { editor: 'markdown' } },
    relationships: { item_type: { data: { id: 'model_1' } } },
  },
  f_dast: {
    id: 'f_dast',
    attributes: { api_key: 'content', label: 'Structured Content', field_type: 'structured_text', localized: false, position: 3 },
    relationships: { item_type: { data: { id: 'model_1' } } },
  },
  f_seo: {
    id: 'f_seo',
    attributes: { api_key: 'seo', label: 'SEO', field_type: 'seo', localized: true, position: 4 },
    relationships: { item_type: { data: { id: 'model_1' } } },
  },
  f_count: {
    id: 'f_count',
    attributes: { api_key: 'views', label: 'Views', field_type: 'integer', localized: false, position: 5 },
    relationships: { item_type: { data: { id: 'model_1' } } },
  },
  f_other_model: {
    id: 'f_other_model',
    attributes: { api_key: 'bio', label: 'Author Bio', field_type: 'text', localized: false, position: 1 },
    relationships: { item_type: { data: { id: 'model_2' } } },
  },
};

describe('DatoCMS record field utilities', () => {
  it('filters editable string/text/seo fields belonging to the active itemType only', () => {
    const editable = getEditableFieldsForItemType(sampleFields, 'model_1');
    expect(editable.map((f) => f.apiKey)).toEqual(['title', 'body', 'seo']);
  });

  it('builds localized and non-localized field paths and reads nested values', () => {
    expect(buildFieldPath({ apiKey: 'title', localized: true }, 'nl')).toBe('title.nl');
    expect(buildFieldPath({ apiKey: 'slug', localized: false }, 'nl')).toBe('slug');

    const formValues = {
      title: { en: 'Hello', nl: 'Hallo' },
      blocks: [{ heading: 'Nested block title' }],
    };
    expect(readFieldValue(formValues, { apiKey: 'title', localized: true }, 'nl')).toBe('Hallo');
    expect(readValueAtPath(formValues, 'blocks.0.heading')).toBe('Nested block title');
  });

  it('extracts plain text from DatoCMS Structured Text DAST documents and builds record context', () => {
    const dast = {
      schema: 'dast',
      document: {
        type: 'root',
        children: [
          { type: 'heading', level: 2, children: [{ type: 'span', value: 'Architectural ZDR' }] },
          {
            type: 'paragraph',
            children: [
              { type: 'span', value: 'Prompts stay in ' },
              { type: 'span', marks: ['strong'], value: 'memory only.' },
            ],
          },
        ],
      },
    };
    expect(extractDastText(dast)).toBe('Architectural ZDR\nPrompts stay in memory only.');

    const ctxText = buildRecordContext(
      {
        title: { en: 'Cyber v1 Launch' },
        body: { en: 'Draft copy' },
        content: dast,
      },
      sampleFields,
      'model_1',
      'en',
      'seo',
    );
    expect(ctxText).toContain('Headline (title):\nCyber v1 Launch');
    expect(ctxText).toContain('Structured Content (content):\nArchitectural ZDR');
  });

  it('merges SEO title and description while preserving existing image and twitter_card', () => {
    const merged = mergeSeoFieldValue(
      { title: 'Old', description: 'Old desc', image: 'upload_42', twitter_card: 'summary_large_image' },
      { title: 'New SEO Title', description: 'New meta description.' },
    );
    expect(merged).toEqual({
      title: 'New SEO Title',
      description: 'New meta description.',
      image: 'upload_42',
      twitter_card: 'summary_large_image',
    });
  });
});
