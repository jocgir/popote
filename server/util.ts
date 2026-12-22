// Small helpers: responses, errors, ids and validation.
import type { MessageKey, Params } from './i18n.ts';
import { isMeasure, type Ingredient } from '../shared/units.ts';

export const now = (): string => new Date().toISOString();
export const rid = (n = 12): string => {
  const b = crypto.getRandomValues(new Uint8Array(n));
  return btoa(String.fromCharCode(...b))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
};
export const json = (data: unknown, status = 200): Response =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
/** A refusal to show the person: an HTTP status and a message key. The router sends it in the request's language. */
export class HttpError extends Error {
  status: number;
  key: MessageKey;
  params: Params;
  constructor(status: number, key: MessageKey, params: Params = {}) {
    super(key);
    this.status = status;
    this.key = key;
    this.params = params;
  }
}
export function fail(status: number, key: MessageKey, params?: Params): never {
  throw new HttpError(status, key, params);
}
export const clip = (s: unknown, n: number): string | null => (s == null ? null : String(s).trim().slice(0, n)) || null;
/** A web address: « example.com/x » becomes https://example.com/x ; anything else (javascript:, data:…) is dropped. */
export const safeUrl = (raw: unknown): string | null => {
  let u = clip(raw, 600);
  if (!u) return null;
  if (/^[a-z][a-z0-9+.-]*:/i.test(u) && !/^https?:/i.test(u)) return null;
  if (!/^https?:\/\//i.test(u)) u = 'https://' + u.replace(/^\/+/, '');
  try {
    const x = new URL(u);
    return x.hostname.includes('.') ? x.href : null;
  } catch {
    return null;
  }
};
/** A number in a range, from a number or a text (« 1,5 »), or null. */
export const num = (raw: unknown, max: number, integer = false): number | null => {
  if (raw == null || raw === '') return null;
  const n = typeof raw === 'number' ? raw : Number(String(raw).trim().replace(',', '.'));
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.min(integer ? Math.round(n) : Math.round(n * 100) / 100, max);
};
/** `?,?,?` for an IN (…) list of n values. */
export const placeholders = (n: number): string => Array(n).fill('?').join(',');
export const parseList = (s: string | null): string[] => {
  try {
    const v = JSON.parse(s || '[]');
    return Array.isArray(v) ? v.map(String) : [];
  } catch {
    return [];
  }
};
/** Stored ingredients: text lines and measured lines ({ q, u, t, … }), as written. */
export const parseIngredients = (s: string | null): Ingredient[] => {
  try {
    const v = JSON.parse(s || '[]');
    return Array.isArray(v) ? v.map(x => (isMeasure(x) ? x : String(x))) : [];
  } catch {
    return [];
  }
};
