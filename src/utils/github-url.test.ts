import { describe, expect, it } from 'vitest';
import {
  buildGraphTabUrl,
  isGraphTabUrl,
  parseGitHubRepoUrl,
} from './github-url';

describe('github-url helpers', () => {
  it('parses valid repository URLs including subpaths', () => {
    expect(parseGitHubRepoUrl('https://github.com/facebook/react')).toEqual({
      owner: 'facebook',
      repo: 'react',
    });
    expect(
      parseGitHubRepoUrl('https://github.com/my-org/my-service/pulls/42'),
    ).toEqual({
      owner: 'my-org',
      repo: 'my-service',
    });
    expect(
      parseGitHubRepoUrl('https://github.com/my-org/my-service?tab=branch-graph'),
    ).toEqual({
      owner: 'my-org',
      repo: 'my-service',
    });
  });

  it('rejects reserved non-repository GitHub routes', () => {
    expect(parseGitHubRepoUrl('https://github.com/settings/tokens')).toBeNull();
    expect(parseGitHubRepoUrl('https://github.com/orgs/acme/repositories')).toBeNull();
    expect(parseGitHubRepoUrl('https://github.com/explore')).toBeNull();
    expect(parseGitHubRepoUrl('https://github.com/notifications')).toBeNull();
    expect(parseGitHubRepoUrl('https://example.com/foo/bar')).toBeNull();
  });

  it('builds and detects the branch-graph tab URL', () => {
    const url = buildGraphTabUrl({ owner: 'acme', repo: 'platform' });
    expect(url).toBe('https://github.com/acme/platform?tab=branch-graph');
    expect(isGraphTabUrl(url)).toBe(true);
    expect(isGraphTabUrl('https://github.com/acme/platform')).toBe(false);
  });
});
