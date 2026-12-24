export interface SourceIdentityFields {
  category: string;
  title: string;
  date: string;
  receiptUrl: string;
  analyticUrl: string;
  auxiliary: string;
  fullText: string;
}

function canonicalIdentityValue(value: string): string {
  return String(value ?? '')
    .normalize('NFC')
    .replace(/\r\n?/g, '\n')
    .trim();
}

export function canonicalSourceIdentity(fields: SourceIdentityFields): string {
  return JSON.stringify([
    fields.category,
    fields.title,
    fields.date,
    fields.receiptUrl,
    fields.analyticUrl,
    fields.auxiliary,
    fields.fullText,
  ].map(canonicalIdentityValue));
}

export async function sha256Hex(value: string): Promise<string> {
  if (!globalThis.crypto?.subtle) {
    throw new Error('SHA256_UNAVAILABLE');
  }
  const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

export async function computeSourceKey(fields: SourceIdentityFields): Promise<string> {
  return `v1:${await sha256Hex(canonicalSourceIdentity(fields))}`;
}
