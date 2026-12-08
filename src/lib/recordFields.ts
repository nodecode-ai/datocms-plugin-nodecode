export type SupportedFieldType = 'string' | 'text' | 'seo';

export interface FieldLike {
  id: string;
  attributes: {
    api_key: string;
    label: string;
    field_type: string;
    localized?: boolean;
    position?: number;
    appearance?: {
      editor?: string;
    } | null;
  };
  relationships?: {
    item_type?: {
      data?: {
        id: string;
      } | null;
    };
  };
}

export interface ItemTypeLike {
  id: string;
  attributes?: {
    name?: string;
    api_key?: string;
  };
}

export interface EditableFieldInfo {
  id: string;
  apiKey: string;
  label: string;
  fieldType: SupportedFieldType;
  localized: boolean;
  editor: string;
  position: number;
}

export interface SeoFieldValue {
  title: string | null;
  description: string | null;
  image?: string | null;
  twitter_card?: string | null;
  no_index?: boolean | null;
  [key: string]: unknown;
}

const SUPPORTED_TYPES = new Set<string>(['string', 'text', 'seo']);

export function isSupportedTargetField(field: FieldLike | undefined | null): boolean {
  if (!field?.attributes) {
    return false;
  }
  return SUPPORTED_TYPES.has(field.attributes.field_type);
}

export function getEditableFieldsForItemType(
  fields: Record<string, FieldLike | undefined>,
  itemTypeId: string,
): EditableFieldInfo[] {
  const result: EditableFieldInfo[] = [];
  for (const field of Object.values(fields)) {
    if (!field || !isSupportedTargetField(field)) {
      continue;
    }
    const ownerId = field.relationships?.item_type?.data?.id;
    if (ownerId && ownerId !== itemTypeId) {
      continue;
    }
    result.push({
      id: field.id,
      apiKey: field.attributes.api_key,
      label: field.attributes.label || field.attributes.api_key,
      fieldType: field.attributes.field_type as SupportedFieldType,
      localized: Boolean(field.attributes.localized),
      editor: field.attributes.appearance?.editor ?? field.attributes.field_type,
      position: field.attributes.position ?? 999,
    });
  }
  return result.sort((a, b) => a.position - b.position || a.label.localeCompare(b.label));
}

export function buildFieldPath(field: Pick<EditableFieldInfo, 'apiKey' | 'localized'>, locale: string): string {
  return field.localized ? `${field.apiKey}.${locale}` : field.apiKey;
}

export function readValueAtPath(formValues: Record<string, unknown>, fieldPath: string): unknown {
  const segments = fieldPath.split('.').filter(Boolean);
  let current: unknown = formValues;
  for (const seg of segments) {
    if (current === null || current === undefined) {
      return undefined;
    }
    if (Array.isArray(current)) {
      const idx = Number(seg);
      if (!Number.isInteger(idx) || idx < 0 || idx >= current.length) {
        return undefined;
      }
      current = current[idx];
    } else if (typeof current === 'object') {
      current = (current as Record<string, unknown>)[seg];
    } else {
      return undefined;
    }
  }
  return current;
}

export function readFieldValue(
  formValues: Record<string, unknown>,
  field: Pick<EditableFieldInfo, 'apiKey' | 'localized'>,
  locale: string,
): unknown {
  const top = formValues[field.apiKey];
  if (!field.localized) {
    return top;
  }
  if (top && typeof top === 'object' && !Array.isArray(top)) {
    return (top as Record<string, unknown>)[locale];
  }
  return undefined;
}

export function extractDastText(node: unknown): string {
  if (node === null || node === undefined) {
    return '';
  }
  if (typeof node === 'string') {
    return node;
  }
  if (Array.isArray(node)) {
    return node.map(extractDastText).filter(Boolean).join('\n');
  }
  if (typeof node === 'object') {
    const obj = node as Record<string, unknown>;
    if (typeof obj.value === 'string') {
      return obj.value;
    }
    if (obj.document) {
      return extractDastText(obj.document);
    }
    if (Array.isArray(obj.children)) {
      const joined = obj.children.map(extractDastText).filter(Boolean);
      const isInline = obj.type === 'paragraph' || obj.type === 'heading' || obj.type === 'link';
      return joined.join(isInline ? '' : '\n');
    }
  }
  return '';
}

export function stringifyFieldValue(value: unknown, fieldType: string): string {
  if (value === null || value === undefined) {
    return '';
  }
  if (typeof value === 'string') {
    return value.trim();
  }
  if (fieldType === 'seo' && typeof value === 'object') {
    const seo = value as SeoFieldValue;
    const parts: string[] = [];
    if (seo.title) parts.push(`Title: ${seo.title}`);
    if (seo.description) parts.push(`Description: ${seo.description}`);
    return parts.join('\n');
  }
  if (fieldType === 'structured_text') {
    return extractDastText(value).replace(/\n{3,}/g, '\n\n').trim();
  }
  return '';
}

export function buildRecordContext(
  formValues: Record<string, unknown>,
  fields: Record<string, FieldLike | undefined>,
  itemTypeId: string,
  locale: string,
  excludeApiKey?: string,
  maxChars = 6000,
): string {
  const ordered = Object.values(fields)
    .filter((f): f is FieldLike => {
      if (!f?.attributes) return false;
      const ownerId = f.relationships?.item_type?.data?.id;
      return !ownerId || ownerId === itemTypeId;
    })
    .sort((a, b) => (a.attributes.position ?? 999) - (b.attributes.position ?? 999));

  const sections: string[] = [];
  let used = 0;

  for (const field of ordered) {
    const apiKey = field.attributes.api_key;
    if (excludeApiKey && apiKey === excludeApiKey) {
      continue;
    }
    const ftype = field.attributes.field_type;
    if (!['string', 'text', 'slug', 'seo', 'structured_text'].includes(ftype)) {
      continue;
    }
    const raw = readFieldValue(
      formValues,
      { apiKey, localized: Boolean(field.attributes.localized) },
      locale,
    );
    const text = stringifyFieldValue(raw, ftype);
    if (!text) {
      continue;
    }
    const header = `${field.attributes.label || apiKey} (${apiKey}):`;
    const block = `${header}\n${text}`;
    if (used + block.length > maxChars) {
      const remaining = Math.max(0, maxChars - used - header.length - 16);
      if (remaining > 80) {
        sections.push(`${header}\n${text.slice(0, remaining)}...`);
      }
      break;
    }
    sections.push(block);
    used += block.length + 2;
  }

  return sections.join('\n\n');
}

export function mergeSeoFieldValue(
  currentValue: unknown,
  generated: { title: string; description: string },
): SeoFieldValue {
  const base: Record<string, unknown> =
    currentValue && typeof currentValue === 'object' && !Array.isArray(currentValue)
      ? { ...(currentValue as Record<string, unknown>) }
      : {};

  return {
    ...base,
    title: generated.title || (typeof base.title === 'string' ? base.title : null),
    description: generated.description || (typeof base.description === 'string' ? base.description : null),
    image: (base.image as string | null | undefined) ?? null,
    twitter_card: (base.twitter_card as string | null | undefined) ?? null,
  };
}
