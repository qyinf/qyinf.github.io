import mdx from '@astrojs/mdx';
import { satteri } from '@astrojs/markdown-satteri';
import { defineConfig } from 'astro/config';
import katex from 'katex';
import { defineMdastPlugin } from 'satteri';

function renderFormula(value, displayMode) {
  const html = katex.renderToString(value, {
    displayMode,
    throwOnError: false,
    trust: false,
    errorColor: '#ff9b9b',
  });
  // Preserve LaTeX backslashes when Sätteri parses KaTeX's MathML annotations.
  return { raw: html.replaceAll('\\', '&#92;'), mdxExpressions: false };
}

const latex = defineMdastPlugin({
  name: 'render-latex',
  options: { position: true },
  math(node) {
    return renderFormula(node.value, true);
  },
  inlineMath(node, context) {
    const parent = context.parent(node);
    // Also treat a line containing only $$formula$$ as display math.
    if (parent?.type === 'paragraph' && parent.children.length === 1 && node.position) {
      const { start, end } = node.position;
      const source = context.source.slice(start.offset, end.offset);
      if (source.startsWith('$$') && source.endsWith('$$')) {
        context.replaceNode(parent, renderFormula(node.value, true));
        return;
      }
    }

    return renderFormula(node.value, false);
  },
});

export default defineConfig({
  site: process.env.PAGES_ORIGIN || undefined,
  base: process.env.PAGES_BASE || '/',
  trailingSlash: 'always',
  integrations: [mdx()],
  devToolbar: { enabled: false },
  markdown: {
    processor: satteri({
      features: { math: true },
      mdastPlugins: [latex],
    }),
    shikiConfig: { theme: 'github-dark' },
  },
});
