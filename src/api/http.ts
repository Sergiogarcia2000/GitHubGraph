import type { ApiError, RateLimitInfo } from '@/types/git';

export function parseRateLimit(headers: Headers): RateLimitInfo | undefined {
  const limitRaw = headers.get('x-ratelimit-limit');
  const remainingRaw = headers.get('x-ratelimit-remaining');
  const resetRaw = headers.get('x-ratelimit-reset');
  if (!limitRaw || !remainingRaw || !resetRaw) return undefined;
  const limit = Number(limitRaw);
  const remaining = Number(remainingRaw);
  const resetSec = Number(resetRaw);
  if (Number.isNaN(limit) || Number.isNaN(remaining) || Number.isNaN(resetSec)) {
    return undefined;
  }
  return {
    limit,
    remaining,
    resetAt: resetSec * 1000,
  };
}

export function extractSsoUrl(headers: Headers, message?: string): string | undefined {
  const ssoHeader = headers.get('x-github-sso');
  if (ssoHeader) {
    const match = ssoHeader.match(/url=([^\s;]+)/i);
    if (match?.[1]) return match[1];
  }
  if (message) {
    const urlMatch = message.match(/https:\/\/github\.com\/orgs\/[^\s)'"]+/i);
    if (urlMatch?.[0]) return urlMatch[0];
  }
  return undefined;
}

export function isSsoErrorText(text: string): boolean {
  return /saml|sso|organization.*enforcement/i.test(text);
}

export function buildAuthHeaders(pat?: string): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
  };
  if (pat && pat.trim().length > 0) {
    headers.Authorization = `Bearer ${pat.trim()}`;
  }
  return headers;
}

export function classifyHttpError(
  status: number,
  bodyMessage: string,
  headers: Headers,
  hasPat: boolean,
): ApiError {
  const rateLimit = parseRateLimit(headers);
  const ssoUrl = extractSsoUrl(headers, bodyMessage);

  if (ssoUrl || isSsoErrorText(bodyMessage)) {
    return {
      code: 'SSO_REQUIRED',
      message:
        'Your organization requires SAML SSO authorization for this Personal Access Token.',
      ssoUrl: ssoUrl ?? 'https://github.com/settings/tokens',
      rateLimit,
    };
  }

  if (status === 401) {
    return {
      code: 'UNAUTHORIZED',
      message:
        'GitHub rejected the Personal Access Token (401 Unauthorized). Please check that it is valid and has not expired.',
      rateLimit,
    };
  }

  if (status === 403 && (rateLimit?.remaining === 0 || /rate limit/i.test(bodyMessage))) {
    const resetTime = rateLimit?.resetAt
      ? new Date(rateLimit.resetAt).toLocaleTimeString()
      : 'soon';
    return {
      code: 'RATE_LIMITED',
      message: hasPat
        ? `GitHub API rate limit exceeded. Resets at ${resetTime}.`
        : `Public GitHub API rate limit (60 req/h) exceeded. Add a Personal Access Token for 5,000 req/h or wait until ${resetTime}.`,
      rateLimit,
    };
  }

  if (status === 404 || status === 403) {
    return {
      code: 'NOT_FOUND_OR_PRIVATE',
      message: hasPat
        ? 'Repository not accessible with the current token. Ensure your PAT has access to this repository (and SSO authorization if required).'
        : 'This repository is private or unavailable without authentication. Add a Personal Access Token to view private repositories.',
      rateLimit,
    };
  }

  return {
    code: 'UNKNOWN',
    message: bodyMessage || `GitHub API request failed with HTTP ${status}.`,
    rateLimit,
  };
}

export function splitCommitMessage(message: string): {
  subject: string;
  body: string;
} {
  const normalized = message.replace(/\r\n/g, '\n');
  const idx = normalized.indexOf('\n');
  if (idx === -1) {
    return { subject: normalized.trim(), body: '' };
  }
  return {
    subject: normalized.slice(0, idx).trim(),
    body: normalized.slice(idx + 1).trim(),
  };
}
