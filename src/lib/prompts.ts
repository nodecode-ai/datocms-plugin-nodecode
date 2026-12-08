import type { ChatMessage } from './client';
import type { SupportedFieldType } from './recordFields';

export type AssistantAction =
  | 'draft'
  | 'improve'
  | 'expand'
  | 'summarize'
  | 'translate'
  | 'seo'
  | 'custom';

export interface ActionOption {
  value: AssistantAction;
  label: string;
  description: string;
}

export const ASSISTANT_ACTIONS: ActionOption[] = [
  { value: 'draft', label: 'Draft content', description: 'Write a clean first draft for the selected field' },
  { value: 'improve', label: 'Improve & proofread', description: 'Fix grammar, clarity, and tighten phrasing' },
  { value: 'expand', label: 'Expand', description: 'Add concrete detail while preserving the original meaning' },
  { value: 'summarize', label: 'Summarize', description: 'Condense the field or record into a tight summary' },
  { value: 'translate', label: 'Translate', description: 'Translate the field while keeping formatting intact' },
  { value: 'seo', label: 'Generate SEO metadata', description: 'Generate a search title (<=60 chars) and meta description (<=160 chars)' },
  { value: 'custom', label: 'Custom instruction', description: 'Run a custom editorial prompt on this field' },
];

export interface PromptBuildInput {
  action: AssistantAction;
  fieldLabel: string;
  fieldType: SupportedFieldType;
  editor: string;
  locale: string;
  currentText: string;
  recordContext?: string;
  targetLanguage?: string;
  customInstruction?: string;
  customSystemPrompt?: string;
}

function formatGuidance(fieldType: SupportedFieldType, editor: string): string {
  if (fieldType === 'seo') {
    return 'Return strictly valid JSON with keys "title" (<=60 chars) and "description" (<=160 chars). Output JSON only.';
  }
  if (editor === 'markdown') {
    return 'Return clean Markdown ready to paste into the field. Do not wrap the entire answer in code fences or add preamble.';
  }
  if (editor === 'wysiwyg') {
    return 'Return clean semantic HTML fragments (<p>, <h2>, <ul>, <li>, <strong>) with no outer <html> or <body> tags and no preamble.';
  }
  if (fieldType === 'string') {
    return 'Return a single plain-text line with no quotes, Markdown syntax, or preamble.';
  }
  return 'Return plain text ready to paste into the field with no preamble or closing remarks.';
}

export function buildAssistantMessages(input: PromptBuildInput): ChatMessage[] {
  const baseSystem = [
    'You are an editorial writing assistant inside DatoCMS.',
    'Write clearly, accurately, and concisely. Avoid filler, clichés, and fabricated facts.',
    `Active CMS locale: ${input.locale}.`,
    formatGuidance(input.fieldType, input.editor),
  ];

  if (input.customSystemPrompt?.trim()) {
    baseSystem.push(`Editorial style guide:\n${input.customSystemPrompt.trim()}`);
  }

  const userParts: string[] = [];

  if (input.action === 'seo') {
    userParts.push(
      `Generate an SEO title (max 60 characters) and meta description (max 160 characters) in locale "${input.locale}" for this DatoCMS record.`,
    );
  } else if (input.action === 'draft') {
    userParts.push(`Draft content for the "${input.fieldLabel}" field in locale "${input.locale}".`);
  } else if (input.action === 'improve') {
    userParts.push(`Improve clarity, grammar, and readability of the "${input.fieldLabel}" field while preserving all factual meaning.`);
  } else if (input.action === 'expand') {
    userParts.push(`Expand the "${input.fieldLabel}" field with useful detail and structure while keeping the original intent.`);
  } else if (input.action === 'summarize') {
    userParts.push(`Write a concise summary for the "${input.fieldLabel}" field based on the provided text.`);
  } else if (input.action === 'translate') {
    const lang = input.targetLanguage?.trim() || input.locale;
    userParts.push(`Translate the "${input.fieldLabel}" field accurately into ${lang}, keeping formatting and technical terms intact.`);
  } else {
    userParts.push(
      input.customInstruction?.trim()
        ? `Follow this instruction for the "${input.fieldLabel}" field: ${input.customInstruction.trim()}`
        : `Improve the "${input.fieldLabel}" field.`,
    );
  }

  if (input.action !== 'custom' && input.customInstruction?.trim()) {
    userParts.push(`Additional guidance: ${input.customInstruction.trim()}`);
  }

  if (input.currentText.trim()) {
    userParts.push(`Current "${input.fieldLabel}" value:\n${input.currentText.trim()}`);
  }

  if (input.recordContext?.trim()) {
    userParts.push(`Other record fields for context:\n${input.recordContext.trim()}`);
  }

  return [
    { role: 'system', content: baseSystem.join('\n') },
    { role: 'user', content: userParts.join('\n\n') },
  ];
}
