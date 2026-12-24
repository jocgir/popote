// Calls to the API. The session cookie (descaps.ca's shared accounts, for the whole domain) says who is signed in; the server answers in
// the language of the `lang` cookie, which the browser sends. Response types are in shared/api.ts.
import type { ErrorResponse, Ok } from '../../shared/api.ts';
import { tx } from './lang.ts';

/** An API error: its message (in the page's language) and its stable code. */
export class ApiError extends Error {
  code: string;
  status: number;
  constructor(message: string, code: string, status: number) {
    super(message);
    this.code = code;
    this.status = status;
  }
}
async function send<T>(method: string, path: string, body?: BodyInit, type?: string, more: RequestInit = {}): Promise<T> {
  const headers = { ...(type ? { 'content-type': type } : {}), ...more.headers };
  const r = await fetch('/api' + path, { ...more, method, headers, body, credentials: 'same-origin' });
  let d: unknown = {};
  try {
    d = await r.json();
  } catch {}
  if (!r.ok) throw new ApiError((d as ErrorResponse).error || tx('common.serverDown'), (d as ErrorResponse).code || '', r.status);
  return d as T;
}
/** `more`: what fetch takes besides (other headers, keepalive). */
export const api = <T = Ok>(method: string, path: string, body?: unknown, more?: RequestInit): Promise<T> =>
  send<T>(method, path, body === undefined ? undefined : JSON.stringify(body), body === undefined ? undefined : 'application/json', more);
/** Sends a file's bytes as the body (a photo). */
export const upload = <T = Ok>(path: string, blob: Blob): Promise<T> => send<T>('PUT', path, blob, blob.type || 'application/octet-stream');
