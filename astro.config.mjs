import mdx from '@astrojs/mdx';
import { defineConfig } from 'astro/config';

export default defineConfig({
  site: process.env.PAGES_ORIGIN || undefined,
  base: process.env.PAGES_BASE || '/',
  trailingSlash: 'always',
  integrations: [mdx()],
  devToolbar: { enabled: false },
  markdown: {
    shikiConfig: { theme: 'github-dark' },
  },
});
