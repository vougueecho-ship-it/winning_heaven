import { appendSessionAuthToUrl, readActiveSessionRecord } from './staffSessionClient';

export function secureFetch(input, init = {}) {
  const url = typeof input === 'string' ? appendSessionAuthToUrl(input) : input;
  return fetch(url, { cache: 'no-store', ...init });
}

export function secureJsonFetcher(url) {
  return secureFetch(url).then((res) => res.json());
}

export function withSessionAuthBody(body = {}) {
  const session = readActiveSessionRecord();
  if (!session?.email || !session?.staffToken) return body;
  return {
    ...body,
    adminEmail: body.adminEmail || session.email,
    staffToken: body.staffToken || session.staffToken,
    adminRole: body.adminRole || session.role || '',
    adminDistributorId:
      body.adminDistributorId || session.distributorId || session.id || ''
  };
}

/** JSON API call with signed staff/session fields on URL (GET/DELETE) or body (POST/PUT/PATCH). */
export async function staffApiJson(method, url, body) {
  const upper = String(method || 'GET').toUpperCase();
  const needsBodyAuth = ['POST', 'PUT', 'PATCH'].includes(upper) && body !== undefined;
  const targetUrl = needsBodyAuth ? url : appendSessionAuthToUrl(url);
  const init = { method: upper, cache: 'no-store' };
  if (needsBodyAuth) {
    init.headers = { 'Content-Type': 'application/json' };
    init.body = JSON.stringify(withSessionAuthBody(body));
  }
  const res = await fetch(targetUrl, init);
  return res.json();
}