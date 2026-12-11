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