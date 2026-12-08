import { describe, expect, it } from 'vitest';
import { buildAssistantMessages } from '../src/lib/prompts';

describe('prompt construction', () => {
  it('enforces JSON-only output instructions for SEO fields', () => {
    const msgs = buildAssistantMessages({
      action: 'seo',
      fieldLabel: 'SEO',
      fieldType: 'seo',
      editor: 'seo',
      locale: 'en',
      currentText: '',
      recordContext: 'Headline (title):\nZero Data Retention AI',
      customSystemPrompt: 'Avoid hype.',
    });

    expect(msgs).toHaveLength(2);
    expect(msgs[0].content).toContain('strictly valid JSON');
    expect(msgs[0].content).toContain('Avoid hype.');
    expect(msgs[1].content).toContain('Zero Data Retention AI');
  });

  it('adapts format guidance for markdown, wysiwyg, and single-line string fields', () => {
    const md = buildAssistantMessages({
      action: 'improve',
      fieldLabel: 'Body',
      fieldType: 'text',
      editor: 'markdown',
      locale: 'en',
      currentText: 'Some draft text.',
    });
    expect(md[0].content).toContain('clean Markdown');

    const str = buildAssistantMessages({
      action: 'translate',
      fieldLabel: 'Headline',
      fieldType: 'string',
      editor: 'single_line',
      locale: 'nl',
      targetLanguage: 'Dutch',
      currentText: 'Private AI for editors',
    });
    expect(str[0].content).toContain('single plain-text line');
    expect(str[1].content).toContain('into Dutch');
  });
});
