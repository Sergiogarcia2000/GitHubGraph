import { defineConfig } from 'wxt';

export default defineConfig({
  srcDir: 'src',
  modules: ['@wxt-dev/module-react'],
  manifest: ({ browser }) => ({
    name: 'GithubGraph',
    description:
      'Bitbucket-style vertical all-branches commit graph tab directly inside GitHub repositories.',
    version: '1.0.0',
    permissions: ['storage'],
    host_permissions: ['https://github.com/*', 'https://api.github.com/*'],
    icons: {
      16: 'icon/16.png',
      32: 'icon/32.png',
      48: 'icon/48.png',
      128: 'icon/128.png',
    },
    ...(browser === 'firefox'
      ? {
          browser_specific_settings: {
            gecko: {
              id: 'githubgraph@open-source.extension',
              strict_min_version: '109.0',
              data_collection_permissions: {
                required: ['none'],
              },
            },
          },
        }
      : {}),
  }),
});
