import mdx from '@astrojs/mdx';
import { satteri } from '@astrojs/markdown-satteri';
import { defineConfig } from 'astro/config';
import katex from 'katex';
import { defineHastPlugin, defineMdastPlugin, htmlToHast } from 'satteri';

function formulaNode(value, displayMode) {
  return {
    type: 'latex-source',
    data: {
      hName: displayMode ? 'div' : 'span',
      hProperties: { dataLatexDisplay: displayMode ? 'block' : 'inline' },
    },
    children: [{ type: 'text', value }],
  };
}

const markLatex = defineMdastPlugin({
  name: 'mark-latex',
  options: { position: true },
  math(node) {
    return formulaNode(node.value, true);
  },
  inlineMath(node, context) {
    const parent = context.parent(node);
    // Also treat a line containing only $$formula$$ as display math.
    if (parent?.type === 'paragraph' && parent.children.length === 1 && node.position) {
      const { start, end } = node.position;
      const source = context.source.slice(start.offset, end.offset);
      if (source.startsWith('$$') && source.endsWith('$$')) {
        context.replaceNode(parent, formulaNode(node.value, true));
        return;
      }
    }

    return formulaNode(node.value, false);
  },
});

const renderLatex = defineHastPlugin({
  name: 'render-latex',
  element: {
    filter: ['div', 'span'],
    visit(node, context) {
      const mode = node.properties.dataLatexDisplay;
      if (mode !== 'block' && mode !== 'inline') return;

      const html = katex.renderToString(context.textContent(node), {
        displayMode: mode === 'block',
        throwOnError: false,
        trust: false,
        errorColor: '#ff9b9b',
      });
      // Parse KaTeX as HTML so Markdown cannot alter the MathML annotations.
      return htmlToHast(html, { fragment: true }).children[0];
    },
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
      mdastPlugins: [markLatex],
      hastPlugins: [renderLatex],
    }),
    shikiConfig: { theme: 'github-dark' },
  },
});
