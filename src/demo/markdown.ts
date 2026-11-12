// Markdown -> the same DOM Obsidian's reading view produces (div.el-* sections, span.list-bullet,
// task checkboxes, callouts, Prism-highlighted code, footnotes...), so the released theme.css
// styles it exactly as in the app. Reference dumps: scripts/obsidian-ref.py.
import { Lexer, Parser, Marked, type Tokens, type Token, type TokenizerAndRendererExtension } from "marked";
import Prism from "prismjs";
import katex from "katex";
import YAML from "yaml";

// Runs at build time (Node) and in the browser (re-rendering a note a plugin edited), so the two
// environment-specific pieces are injected: the icon renderer and Prism's extra languages.
let icon: (id: string) => string = () => "";
export function setIconRenderer(fn: (id: string) => string) { icon = fn; }
/** Icons this renderer draws (callouts, fold arrows, copy button). */
export const RENDER_ICONS = ["copy", "right-triangle", "pencil", "info", "flame", "check", "help-circle", "alert-triangle", "x", "alert-circle", "list", "quote", "clipboard-list", "check-square"];
export const PRISM_LANGUAGES = ["python", "typescript", "yaml", "bash", "json"];

export interface NoteRef { id: string; path: string; title: string }
export interface Rendered {
  html: string;
  frontmatter: Record<string, unknown>;
  headings: { level: number; text: string; index: number }[];
  inlineTags: string[];
  words: number;
  chars: number;
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const CALLOUT_ICONS: Record<string, string> = {
  note: "pencil", info: "info", tip: "flame", hint: "flame", important: "flame", success: "check", check: "check", done: "check",
  question: "help-circle", help: "help-circle", faq: "help-circle", warning: "alert-triangle", caution: "alert-triangle", attention: "alert-triangle",
  failure: "x", fail: "x", missing: "x", danger: "alert-circle", error: "alert-circle", bug: "alert-circle", example: "list",
  quote: "quote", cite: "quote", abstract: "clipboard-list", summary: "clipboard-list", tldr: "clipboard-list", todo: "check-square",
};

export function splitFrontmatter(src: string): [Record<string, unknown>, string] {
  const m = src.match(/^---\n([\s\S]*?)\n---\n?/);
  if (!m) return [{}, src];
  return [YAML.parse(m[1]) || {}, src.slice(m[0].length)];
}

/** Resolve [[target]] to a note of the vault (by path or basename), Obsidian style. */
export type Resolver = (target: string) => NoteRef | null;
export type AssetUrl = (name: string) => string | null;

export function renderNote(src: string, resolve: Resolver, asset: AssetUrl): Rendered {
  const [frontmatter, body] = splitFrontmatter(src);
  const inlineTags: string[] = [];
  const footnotes = new Map<string, string>();
  const footnoteOrder: string[] = [];
  const fnId = (n: string) => `fn-${n}-demo`;

  const wikilink: TokenizerAndRendererExtension = {
    name: "wikilink", level: "inline",
    start: (s) => s.match(/!?\[\[/)?.index,
    tokenizer(s) {
      const m = s.match(/^(!?)\[\[([^\]|#]+)(#[^\]|]*)?(?:\|([^\]]+))?\]\]/);
      if (m) return { type: "wikilink", raw: m[0], embed: !!m[1], target: m[2].trim(), alias: m[4] };
    },
    renderer(t) {
      const { embed, target, alias } = t as unknown as { embed: boolean; target: string; alias?: string };
      if (embed) {
        const url = asset(target);
        if (url) return `<span alt="${esc(target)}" src="${esc(target)}" class="internal-embed media-embed image-embed is-loaded"><img alt="${esc(target)}" src="${esc(url)}"></span>`;
      }
      const note = resolve(target);
      const text = esc(alias || target.split("/").pop()!);
      const label = esc(target);
      return note
        ? `<a data-tooltip-position="top" aria-label="${label}" data-href="${esc(target)}" href="${esc(target)}" class="internal-link" data-note="${note.id}" target="_blank" rel="noopener nofollow">${text}</a>`
        : `<a data-tooltip-position="top" aria-label="${label}" data-href="${esc(target)}" href="${esc(target)}" class="internal-link is-unresolved" target="_blank" rel="noopener nofollow">${text}</a>`;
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
      inlineTags.push(name);
      return `${esc(lead)}<a href="#${esc(name)}" class="tag" data-tag="${esc(name)}" target="_blank" rel="noopener nofollow">#${esc(name)}</a>`;
    },
  };
  const mathInline: TokenizerAndRendererExtension = {
    name: "mathInline", level: "inline",
    start: (s) => s.match(/\$(?!\$)/)?.index,
    tokenizer(s) {
      const m = s.match(/^\$(?!\s)([^$\n]+?)(?<!\s)\$(?!\d)/);
      if (m) return { type: "mathInline", raw: m[0], tex: m[1] };
    },
    renderer(t) {
      return `<span class="math math-inline is-loaded">${katex.renderToString((t as unknown as { tex: string }).tex, { throwOnError: false })}</span>`;
    },
  };
  const mathBlock: TokenizerAndRendererExtension = {
    name: "mathBlock", level: "block",
    start: (s) => s.match(/^\$\$/m)?.index,
    tokenizer(s) {
      const m = s.match(/^\$\$\n?([\s\S]+?)\n?\$\$(?:\n|$)/);
      if (m) return { type: "mathBlock", raw: m[0], tex: m[1] };
    },
    renderer(t) {
      return `<div class="math math-block is-loaded">${katex.renderToString((t as unknown as { tex: string }).tex, { throwOnError: false, displayMode: true })}</div>`;
    },
  };
  const footnoteRef: TokenizerAndRendererExtension = {
    name: "footnoteRef", level: "inline",
    start: (s) => s.indexOf("[^"),
    tokenizer(s) {
      const m = s.match(/^\[\^([^\]]+)\](?!:)/);
      if (m) return { type: "footnoteRef", raw: m[0], id: m[1] };
    },
    renderer(t) {
      const id = (t as unknown as { id: string }).id;
      if (!footnoteOrder.includes(id)) footnoteOrder.push(id);
      const n = footnoteOrder.indexOf(id) + 1;
      return `<sup data-footnote-id="fnref-${id}-demo" class="footnote-ref" id="fnref-${id}-demo"><a data-footref="${id}" href="#${fnId(id)}" class="footnote-link" target="_blank" rel="noopener nofollow">[${n}]</a></sup>`;
    },
  };
  const footnoteDef: TokenizerAndRendererExtension = {
    name: "footnoteDef", level: "block",
    start: (s) => s.match(/^\[\^[^\]]+\]:/m)?.index,
    tokenizer(s) {
      const m = s.match(/^\[\^([^\]]+)\]:[ \t]*([^\n]*(?:\n(?: {2,}|\t)[^\n]*)*)(?:\n|$)/);
      if (m) { footnotes.set(m[1], m[2]); return { type: "footnoteDef", raw: m[0] }; }
    },
    renderer() { return ""; },
  };

  // Obsidian comments: %%...%% (inline or spanning lines) are hidden in the reading view
  const commentBlock: TokenizerAndRendererExtension = {
    name: "commentBlock", level: "block",
    start: (s) => s.match(/^%%/m)?.index,
    tokenizer(s) {
      const m = s.match(/^%%[\s\S]*?%%[ \t]*(?:\n|$)/);
      if (m) return { type: "commentBlock", raw: m[0] };
    },
    renderer() { return ""; },
  };
  const comment: TokenizerAndRendererExtension = {
    name: "comment", level: "inline",
    start: (s) => s.indexOf("%%"),
    tokenizer(s) {
      const m = s.match(/^[ \t]*%%[\s\S]*?%%/);
      if (m) return { type: "comment", raw: m[0] };
    },
    renderer() { return ""; },
  };

  const marked = new Marked({ gfm: true, breaks: true });
  marked.use({ extensions: [commentBlock, mathBlock, footnoteDef, wikilink, highlight, footnoteRef, mathInline, tag, comment] });
  marked.use({
    renderer: {
      link({ href, tokens }) {
        const text = this.parser.parseInline(tokens);
        return `<a data-tooltip-position="top" aria-label="${esc(href)}" rel="noopener nofollow" class="external-link" href="${esc(href)}" target="_blank">${text}</a>`;
      },
    },
  });

  const lexer = new Lexer(marked.defaults);
  const tokens = lexer.lex(body);
  const parser = new Parser(marked.defaults);
  const inline = (toks: Token[] | undefined) => (toks ? parser.parseInline(toks) : "");

  const headings: Rendered["headings"] = [];
  let lineNo = 0;

  const renderListItems = (list: Tokens.List): string => {
    const hasTask = list.items.some((i) => i.task);
    const tagName = list.ordered ? "ol" : "ul";
    const cls = list.ordered ? "" : ` class="${hasTask ? "contains-task-list " : ""}has-list-bullet"`;
    const start = list.ordered && list.start !== 1 && list.start !== "" ? ` start="${list.start}"` : "";
    let out = `<${tagName}${cls}${start}>\n`;
    for (const item of list.items) {
      const line = lineNo++;
      const nested = item.tokens.filter((t) => t.type === "list") as Tokens.List[];
      const content = item.tokens.filter((t) => t.type !== "list" && t.type !== "checkbox");
      let text = "";
      for (const t of content) {
        if (t.type === "text") text += inline((t as Tokens.Text).tokens || [{ type: "text", raw: t.raw, text: t.raw } as Tokens.Text]);
        else if (t.type === "paragraph") text += inline((t as Tokens.Paragraph).tokens);
        else if (t.type !== "space") text += parser.parse([t]);
      }
      const bullet = list.ordered ? "" : `<span class="list-bullet"></span>`;
      const fold = nested.length ? `<span class="list-collapse-indicator collapse-indicator collapse-icon">${icon("right-triangle")}</span>` : "";
      if (item.task) {
        out += `<li data-line="${line}" data-task="${item.checked ? "x" : ""}" class="task-list-item${item.checked ? " is-checked" : ""}" dir="auto">${bullet}<input data-line="${line}"${item.checked ? ' checked=""' : ""} type="checkbox" class="task-list-item-checkbox">${fold}${text}`;
      } else {
        out += `<li data-line="${line}" dir="auto">${bullet}${fold}${text}`;
      }
      for (const n of nested) out += "\n" + renderListItems(n);
      out += "</li>\n";
    }
    return out + `</${tagName}>`;
  };

  const callout = (bq: Tokens.Blockquote): string | null => {
    const m = bq.text.match(/^\[!([\w-]+)\]([+-]?)[ \t]*(.*)(?:\n|$)/);
    if (!m) return null;
    const type = m[1].toLowerCase();
    const title = m[3] || type.charAt(0).toUpperCase() + type.slice(1);
    const rest = bq.text.slice(m[0].length);
    const inner = marked.parse(rest) as string;
    const content = inner.replace(/<p>/g, '<p dir="auto">');
    return `<div data-callout-metadata="" data-callout-fold="${m[2]}" data-callout="${esc(type)}" class="callout"><div class="callout-title" dir="auto"><div class="callout-icon">${icon(CALLOUT_ICONS[type] || "pencil")}</div><div class="callout-title-inner">${marked.parseInline(title)}</div></div>${rest.trim() ? `<div class="callout-content">\n${content}</div>` : ""}</div>`;
  };

  const code = (t: Tokens.Code): string => {
    const lang = (t.lang || "").trim().toLowerCase();
    const alias: Record<string, string> = { js: "javascript", ts: "typescript", py: "python", sh: "bash", shell: "bash", yml: "yaml" };
    const grammar = Prism.languages[alias[lang] || lang];
    const body = grammar ? Prism.highlight(t.text, grammar, alias[lang] || lang) : esc(t.text);
    const cls = lang ? `language-${esc(lang)}` : "";
    return `<pre${cls ? ` class="${cls}"` : ""}><code data-line="0" class="${cls}${cls ? " " : ""}is-loaded">${body}\n</code><button class="copy-code-button">${icon("copy")}</button></pre>`;
  };

  const table = (t: Tokens.Table): string => {
    const al = (i: number) => (t.align[i] ? ` align="${t.align[i]}" style="text-align: ${t.align[i]};"` : "");
    let out = `<table>\n<thead>\n<tr>\n`;
    t.header.forEach((c, i) => (out += `<th dir="ltr"${al(i)}>${inline(c.tokens)}</th>\n`));
    out += `</tr>\n</thead>\n<tbody>\n`;
    for (const row of t.rows) {
      out += `<tr>\n`;
      row.forEach((c, i) => (out += `<td dir="ltr"${al(i)}>${inline(c.tokens)}</td>\n`));
      out += `</tr>\n`;
    }
    return out + `</tbody>\n</table>`;
  };

  const sections: string[] = [];
  let hIndex = 0;
  // Source line range of every block (what Obsidian's getSectionInfo reports), so plugins can find
  // their block in the note text. Lines count from the top of the file, frontmatter included.
  let srcLine = (src.slice(0, src.length - body.length).match(/\n/g) || []).length;
  for (const t of tokens) {
    lineNo = 0;
    const lineStart = srcLine;
    const lineEnd = lineStart + (t.raw.replace(/\n+$/, "").match(/\n/g) || []).length;
    srcLine += (t.raw.match(/\n/g) || []).length;
    const before = sections.length;
    switch (t.type) {
      case "space": case "footnoteDef": break;
      // a block that is only a %%comment%%: Obsidian keeps an empty paragraph
      case "commentBlock": sections.push(`<div class="el-p"><p dir="auto"></p></div>`); break;
      case "heading": {
        const h = t as Tokens.Heading;
        const text = h.text.replace(/\s+$/, "");
        headings.push({ level: h.depth, text: text.replace(/[*_=`~]/g, ""), index: hIndex });
        sections.push(`<div class="el-h${h.depth}" data-heading-index="${hIndex++}"><h${h.depth} data-heading="${esc(text)}" dir="auto"><span class="heading-collapse-indicator collapse-indicator collapse-icon">${icon("right-triangle")}</span>${inline(h.tokens)}</h${h.depth}></div>`);
        break;
      }
      case "paragraph":
        sections.push(`<div class="el-p"><p dir="auto">${inline((t as Tokens.Paragraph).tokens)}</p></div>`);
        break;
      case "list": {
        const l = t as Tokens.List;
        sections.push(`<div class="el-${l.ordered ? "ol" : "ul"}">${renderListItems(l)}</div>`);
        break;
      }
      case "blockquote": {
        const c = callout(t as Tokens.Blockquote);
        if (c) sections.push(`<div class="el-div">${c}</div>`);
        else sections.push(`<div class="el-blockquote"><blockquote dir="auto">\n${(parser.parse((t as Tokens.Blockquote).tokens) as string)}</blockquote></div>`);
        break;
      }
      case "code": sections.push(`<div class="el-pre">${code(t as Tokens.Code)}</div>`); break;
      case "table": sections.push(`<div class="el-table" dir="ltr" style="overflow-x: auto;">${table(t as Tokens.Table)}</div>`); break;
      case "hr": sections.push(`<div class="el-hr"><hr></div>`); break;
      case "html": {
        const raw = (t as Tokens.HTML).raw.trim();
        if (raw.startsWith("<!--")) break;
        sections.push(`<div class="el-div">${raw}</div>`);
        break;
      }
      case "mathBlock": sections.push(`<div class="el-div">${marked.parser([t])}</div>`); break;
      default: sections.push(`<div class="el-div">${marked.parser([t])}</div>`);
    }
    if (sections.length > before) {
      sections[sections.length - 1] = sections[sections.length - 1].replace(/^<div class="(el-[^"]+)"/, `<div class="$1" data-line-start="${lineStart}" data-line-end="${lineEnd}"`);
    }
  }
  if (footnoteOrder.length) {
    let fn = `<section class="footnotes"><hr><ol>\n`;
    for (const id of footnoteOrder) {
      fn += `<li data-line="-1" data-footnote-id="${fnId(id)}" id="${fnId(id)}" dir="auto"><p>${marked.parseInline(footnotes.get(id) || "")}<a href="#fnref-${id}-demo" class="footnote-backref footnote-link" target="_blank" rel="noopener nofollow">↩︎</a></p></li>\n`;
    }
    sections.push(`<div class="el-section">${fn}</ol></section></div>`);
  }

  const plain = body.replace(/```[\s\S]*?```/g, "").replace(/%%[\s\S]*?%%/g, "").replace(/[#>*_=`~\-[\]|!$]/g, " ");
  const words = (plain.match(/[A-Za-z0-9]+/g) || []).length + (plain.match(/[一-鿿]/g) || []).length;
  return {
    html: sections.join("\n"),
    frontmatter,
    headings,
    inlineTags,
    words,
    chars: body.replace(/%%[\s\S]*?%%/g, "").replace(/\s/g, "").length,
  };
}

/** Plain-text preview for the note list: skips headings, code and properties, like Notebook Navigator. */
export function previewText(src: string, max = 160): string {
  const [, body] = splitFrontmatter(src);
  const lines: string[] = [];
  let fence = false;
  for (const line of body.split("\n")) {
    if (/^\s*```/.test(line)) { fence = !fence; continue; }
    if (fence || /^\s*#{1,6}\s/.test(line) || /^\s*\|/.test(line) || /^\s*\$\$/.test(line) || /^!\[\[/.test(line.trim()) || /^<!--/.test(line.trim())) continue;
    const t = line
      .replace(/%%.*?%%/g, "")
      .replace(/^\s*>\s*\[![^\]]+\][+-]?\s*/, "")
      .replace(/^\s*>\s?/, "")
      .replace(/^\s*(?:[-*+]|\d+\.)\s+(\[[ x]\]\s+)?/, "")
      .replace(/!\[\[[^\]]+\]\]/g, "")
      .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, "$2")
      .replace(/\[\[([^\]]+)\]\]/g, (_, a) => a.split("/").pop())
      .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
      .replace(/<[^>]+>/g, "")
      .replace(/[*_=`~]/g, "")
      .trim();
    if (t) lines.push(t);
    if (lines.join(" ").length > max) break;
  }
  return lines.join(" ").slice(0, max);
}

export { esc };
