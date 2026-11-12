import { Marked } from "marked";
import GithubSlugger from "github-slugger";
import { items, type Lang } from "./site";

export interface Heading { id: string; text: string }

/**
 * Render a guide page. Supports `## Title {#id}` for stable anchors, `{{zip:<id>}}` for the current
 * package name, and prefixes site-absolute links with /en for English.
 */
export function renderGuide(md: string, lang: Lang) {
  md = md.replace(/\{\{zip:([\w-]+)\}\}/g, (_, id) => items.find((i) => i.id === id)?.zip.name ?? id);
  const slugger = new GithubSlugger();
  const headings: Heading[] = [];
  const marked = new Marked({ gfm: true });
  marked.use({
    renderer: {
      heading({ tokens, depth, text }) {
        let html = this.parser.parseInline(tokens);
        const m = html.match(/\s*\{#([\w-]+)\}\s*$/);
        let id: string;
        if (m) { id = m[1]; html = html.slice(0, m.index); }
        else id = slugger.slug(text);
        if (depth === 2) headings.push({ id, text: html.replace(/<[^>]+>/g, "") });
        return `<h${depth} id="${id}">${html}</h${depth}>\n`;
      },
      link({ href, tokens }) {
        const inner = this.parser.parseInline(tokens);
        if (/^https?:/.test(href)) return `<a href="${href}" target="_blank" rel="noopener">${inner}</a>`;
        const local = lang === "en" && href.startsWith("/") && !href.startsWith("/en/") && !href.startsWith("/api/") && !href.startsWith("/downloads/")
          ? `/en${href}` : href;
        return `<a href="${local}">${inner}</a>`;
      },
    },
  });
  const html = marked.parse(md) as string;
  return { html, headings };
}
