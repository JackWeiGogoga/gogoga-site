// Client-side Markdown for small snippets plugins render (table cells, mind map nodes), producing the
// same classes as the reading view: internal links, tags, highlights. Block rendering of whole notes
// happens at build time (markdown.ts).
import { Marked, type TokenizerAndRendererExtension, type Tokens } from "marked";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
let resolver: (target: string) => string | null = () => null;
export function setLinkResolver(fn: (target: string) => string | null) { resolver = fn; }

const wikilink: TokenizerAndRendererExtension = {
  name: "wikilink", level: "inline",
  start: (s) => s.match(/!?\[\[/)?.index,
  tokenizer(s) {
    const m = s.match(/^(!?)\[\[([^\]|#]+)(#[^\]|]*)?(?:\|([^\]]+))?\]\]/);
    if (m) return { type: "wikilink", raw: m[0], target: m[2].trim(), alias: m[4] };
  },
  renderer(t) {
    const { target, alias } = t as unknown as { target: string; alias?: string };
    const id = resolver(target);
    const text = esc(alias || target.split("/").pop()!);
    return `<a data-href="${esc(target)}" href="${esc(target)}" class="internal-link${id ? "" : " is-unresolved"}"${id ? ` data-note="${id}"` : ""} target="_blank" rel="noopener nofollow">${text}</a>`;
  },
};
const highlight: TokenizerAndRendererExtension = {
  name: "highlight", level: "inline",
  start: (s) => s.indexOf("=="),
  tokenizer(s) {
    const m = s.match(/^==(?=\S)([\s\S]*?\S)==/);
    if (m) return { type: "highlight", raw: m[0], tokens: this.lexer.inlineTokens(m[1]) };
  },
  renderer(t) { return `<mark data-highlight="">${this.parser.parseInline((t as Tokens.Generic).tokens!)}</mark>`; },
};
const tag: TokenizerAndRendererExtension = {
  name: "tag", level: "inline",
  start: (s) => s.match(/(^|[\s(（，、])#[^\s#]/)?.index,
  tokenizer(s) {
    const m = s.match(/^([\s(（，、]?)#([\p{L}\p{N}_\-/]*[\p{L}_\-/][\p{L}\p{N}_\-/]*)/u);
    if (m) return { type: "tag", raw: m[0], lead: m[1], name: m[2] };
  },
  renderer(t) {
    const { lead, name } = t as unknown as { lead: string; name: string };
    return `${esc(lead)}<a href="#${esc(name)}" class="tag" data-tag="${esc(name)}" target="_blank" rel="noopener nofollow">#${esc(name)}</a>`;
  },
};

const marked = new Marked({ gfm: true, breaks: true });
marked.use({ extensions: [wikilink, highlight, tag] });
marked.use({
  renderer: {
    link({ href, tokens }) {
      return `<a rel="noopener nofollow" class="external-link" href="${esc(href)}" target="_blank">${this.parser.parseInline(tokens)}</a>`;
    },
    paragraph({ tokens }) { return `<p dir="auto">${this.parser.parseInline(tokens)}</p>\n`; },
  },
});

/** Markdown snippet -> HTML (paragraphs, lists, inline formatting). */
export function renderLite(md: string): string {
  return marked.parse(md) as string;
}
