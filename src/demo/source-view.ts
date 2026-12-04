// Source mode for the demo's Markdown view: a CodeMirror editor laid out and classed like Obsidian's
// (.markdown-source-view.cm-s-obsidian > .cm-editor > .cm-scroller > .cm-sizer > .cm-contentContainer),
// with Obsidian's token classes (cm-formatting, cm-strong, HyperMD-header-N ...) so the theme's own
// source-mode rules apply. Lets visitors see how a note is written (code blocks, %%markers%%, table notes).
import { EditorState, RangeSetBuilder, StateField, type Extension } from "@codemirror/state";
import { EditorView, Decoration, ViewPlugin, WidgetType, type DecorationSet, type ViewUpdate, keymap } from "@codemirror/view";
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { syntaxHighlighting, HighlightStyle, syntaxTree } from "@codemirror/language";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { tags as t } from "@lezer/highlight";

const style = HighlightStyle.define([
  { tag: t.processingInstruction, class: "cm-formatting" }, // # * ` > and list marks
  { tag: t.strong, class: "cm-strong" },
  { tag: t.emphasis, class: "cm-em" },
  { tag: t.strikethrough, class: "cm-strikethrough" },
  { tag: t.monospace, class: "cm-inline-code" },
  { tag: t.link, class: "cm-link" },
  { tag: t.url, class: "cm-url" },
  { tag: t.quote, class: "cm-quote" },
  { tag: t.list, class: "cm-list-1" },
  { tag: t.contentSeparator, class: "cm-hr" },
  { tag: t.comment, class: "cm-comment" },
]);

const line = (cls: string) => Decoration.line({ class: cls });
const mark = (cls: string) => Decoration.mark({ class: cls });
const HEADINGS = ["ATXHeading1", "ATXHeading2", "ATXHeading3", "ATXHeading4", "ATXHeading5", "ATXHeading6"];

/** Line classes (headings, code blocks, quotes, frontmatter) and the syntax lezer's Markdown doesn't
    know: ==highlight==, %%comment%%, [[wikilinks]], #tags. */
function decorate(view: EditorView): DecorationSet {
  const { state } = view;
  const doc = state.doc;
  const lines = new Map<number, string>();
  const marks: { from: number; to: number; cls: string }[] = [];
  const addLine = (n: number, cls: string) => lines.set(n, ((lines.get(n) ?? "cm-line") + " " + cls).replace(/^cm-line /, ""));

  // Frontmatter
  let fmEnd = 0;
  if (doc.lines > 1 && doc.line(1).text === "---") {
    for (let n = 2; n <= doc.lines; n++) if (doc.line(n).text === "---") { fmEnd = n; break; }
    for (let n = 1; n <= fmEnd; n++) {
      const l = doc.line(n);
      addLine(n, "HyperMD-frontmatter");
      const kv = l.text.match(/^([^:\s][^:]*)(:)(.*)$/);
      const li = l.text.match(/^(\s*)(- )/);
      if (n === 1 || n === fmEnd) { marks.push({ from: l.from, to: l.to, cls: "cm-hmd-frontmatter cm-def" }); continue; }
      if (kv) marks.push({ from: l.from, to: l.from + kv[1].length + 1, cls: "cm-hmd-frontmatter cm-atom" });
      else if (li) marks.push({ from: l.from + li[1].length, to: l.from + li[1].length + 2, cls: "cm-hmd-frontmatter cm-meta" });
      const rest = kv ? l.from + kv[1].length + 1 : li ? l.from + li[1].length + 2 : l.from;
      if (rest < l.to) marks.push({ from: rest, to: l.to, cls: "cm-hmd-frontmatter" });
    }
  }

  syntaxTree(state).iterate({
    enter: (node) => {
      const h = HEADINGS.indexOf(node.name);
      if (h >= 0) addLine(doc.lineAt(node.from).number, `HyperMD-header HyperMD-header-${h + 1}`);
      else if (node.name === "FencedCode" || node.name === "CodeBlock") {
        const a = doc.lineAt(node.from).number, b = doc.lineAt(node.to).number;
        for (let n = a; n <= b; n++) addLine(n, `HyperMD-codeblock HyperMD-codeblock-bg${n === a ? " HyperMD-codeblock-begin" : n === b ? " HyperMD-codeblock-end" : ""}`);
      } else if (node.name === "Blockquote") {
        for (let n = doc.lineAt(node.from).number; n <= doc.lineAt(node.to).number; n++) addLine(n, "HyperMD-quote");
      } else if (node.name === "ListItem") {
        addLine(doc.lineAt(node.from).number, "HyperMD-list-line");
      }
    },
  });

  for (let n = fmEnd + 1; n <= doc.lines; n++) {
    const l = doc.line(n);
    if ((lines.get(n) ?? "").includes("HyperMD-codeblock")) continue;
    for (const [re, cls] of [
      [/==[^=\n]+==/g, "cm-highlight"],
      [/%%.*?%%/g, "cm-comment"],
      [/(?<=!?\[\[)[^\]\n]+(?=\]\])/g, "cm-hmd-internal-link"],
      [/!?\[\[|\]\](?<=\[\[[^\]\n]*\]\])/g, "cm-formatting cm-formatting-link"],
      [/(?<=^|\s)#[\p{L}\p{N}_\-/]+/gu, "cm-hashtag"],
    ] as [RegExp, string][]) {
      for (const m of l.text.matchAll(re)) marks.push({ from: l.from + m.index!, to: l.from + m.index! + m[0].length, cls });
    }
  }

  const b = new RangeSetBuilder<Decoration>();
  const all: { from: number; to: number; deco: Decoration; line: boolean }[] = [];
  for (const [n, cls] of lines) all.push({ from: doc.line(n).from, to: doc.line(n).from, deco: line(cls), line: true });
  for (const m of marks) all.push({ from: m.from, to: m.to, deco: mark(m.cls), line: false });
  all.sort((x, y) => x.from - y.from || (x.line === y.line ? x.to - y.to : x.line ? -1 : 1));
  for (const d of all) b.add(d.from, d.to, d.deco);
  return b.finish();
}

const obsidianClasses = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) { this.decorations = decorate(view); }
    update(u: ViewUpdate) { if (u.docChanged || syntaxTree(u.startState) !== syntaxTree(u.state)) this.decorations = decorate(u.view); }
  },
  { decorations: (v) => v.decorations },
);

/** Obsidian's wrapper chain around CodeMirror's own elements. */
const sizer: Extension = ViewPlugin.define((view) => {
  const s = document.createElement("div");
  s.className = "cm-sizer";
  const container = s.appendChild(document.createElement("div"));
  container.className = "cm-contentContainer";
  view.scrollDOM.insertBefore(s, view.contentDOM);
  container.appendChild(view.contentDOM);
  return {};
});

// ---------- live preview (lite) ----------
// Obsidian's Live Preview hides the Markdown syntax on lines the cursor isn't on. Enough of it to
// read like the real thing around the plugins' own widgets: heading marks, emphasis, inline code,
// highlights, link brackets, list bullets and the frontmatter (shown as properties in Obsidian).
class Bullet extends WidgetType {
  eq() { return true; }
  toDOM() { const s = document.createElement("span"); s.className = "list-bullet"; s.textContent = "•"; return s; }
}
const hide = Decoration.replace({});
function livePreviewDecos(view: EditorView): DecorationSet {
  const { state } = view;
  const doc = state.doc;
  const active = new Set<number>();
  for (const r of state.selection.ranges) for (let n = doc.lineAt(r.from).number; n <= doc.lineAt(r.to).number; n++) active.add(n);
  const out: { from: number; to: number; deco: Decoration }[] = [];
  let fmEnd = 0;
  if (doc.lines > 1 && doc.line(1).text === "---") {
    for (let n = 2; n <= doc.lines; n++) if (doc.line(n).text === "---") { fmEnd = n; break; }
  }
  const skip = (pos: number) => active.has(doc.lineAt(pos).number) || doc.lineAt(pos).number <= fmEnd;
  syntaxTree(state).iterate({
    enter: (node) => {
      if (skip(node.from)) return;
      if (node.name === "HeaderMark") {
        const after = doc.sliceString(node.to, node.to + 1) === " " ? node.to + 1 : node.to;
        out.push({ from: node.from, to: after, deco: hide });
      } else if (node.name === "EmphasisMark" || node.name === "StrikethroughMark" || (node.name === "CodeMark" && node.node.parent?.name === "InlineCode")) {
        out.push({ from: node.from, to: node.to, deco: hide });
      } else if (node.name === "ListMark") {
        const t = doc.sliceString(node.from, node.to);
        if (/^[-*+]$/.test(t)) out.push({ from: node.from, to: node.to, deco: Decoration.replace({ widget: new Bullet() }) });
      } else if (node.name === "FencedCode" || node.name === "CodeBlock") return false;
    },
  });
  for (let n = fmEnd + 1; n <= doc.lines; n++) {
    if (active.has(n)) continue;
    const l = doc.line(n);
    for (const m of l.text.matchAll(/==(?=[^=\n]+==)|(?<=[^=\n]+)==/g)) out.push({ from: l.from + m.index!, to: l.from + m.index! + 2, deco: hide });
    for (const m of l.text.matchAll(/(?<!!)\[\[([^\]|\n]+\|)?(?=[^\]\n]+\]\])|(?<=\[\[[^\]\n]*)\]\]/g)) out.push({ from: l.from + m.index!, to: l.from + m.index! + m[0].length, deco: hide });
  }
  out.sort((a, b) => a.from - b.from || a.to - b.to);
  const b = new RangeSetBuilder<Decoration>();
  let last = -1;
  for (const d of out) { if (d.from < last) continue; b.add(d.from, d.to, d.deco); last = d.to; }
  return b.finish();
}
/** The frontmatter, which Obsidian shows as the properties panel (the demo has one on the right).
    Block decorations must come from state, not a view plugin. */
const hiddenFrontmatter = StateField.define<DecorationSet>({
  create: (st) => frontmatterDeco(st),
  update: (v, tr) => (tr.docChanged ? frontmatterDeco(tr.state) : v),
  provide: (f) => [EditorView.decorations.from(f), EditorView.atomicRanges.of((v) => v.state.field(f))],
});
function frontmatterDeco(st: EditorState): DecorationSet {
  const end = bodyStart(st.doc.toString());
  return end ? Decoration.set([Decoration.replace({ block: true }).range(0, end - 1)]) : Decoration.none;
}
const livePreviewLite = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) { this.decorations = livePreviewDecos(view); }
    update(u: ViewUpdate) { if (u.docChanged || u.selectionSet || syntaxTree(u.startState) !== syntaxTree(u.state)) this.decorations = livePreviewDecos(u.view); }
  },
  { decorations: (v) => v.decorations },
);

export interface LiveOptions {
  /** Obsidian's editorLivePreviewField / editorInfoField (the shim's, which plugins read) */
  livePreviewField: StateField<boolean>;
  infoField: StateField<unknown>;
  info: unknown;
  /** The plugins' editor extensions */
  extensions: Extension[];
  /** Obsidian's "editor-paste" / "editor-drop" workspace events; true if a plugin took it */
  onPaste?(e: ClipboardEvent, view: EditorView): boolean;
  onDrop?(e: DragEvent, view: EditorView): boolean;
}

function bodyStart(text: string) {
  const m = text.match(/^---\n[\s\S]*?\n---\n/);
  return m ? m[0].length : 0;
}

export interface SourceView { el: HTMLElement; view: EditorView; destroy(): void }

/** A source-mode editor for `text`; onChange gets the new text (debounce on the caller's side). */
export function createSourceView(text: string, onChange: (text: string) => void, live?: LiveOptions): SourceView {
  const el = document.createElement("div");
  el.className = `markdown-source-view cm-s-obsidian mod-cm6 is-readable-line-width ${live ? "is-live-preview" : "is-live-preview-off"}`;
  const liveExt: Extension[] = live ? [
    live.livePreviewField.init(() => true),
    live.infoField.init(() => live.info),
    livePreviewLite,
    hiddenFrontmatter,
    EditorView.domEventHandlers({
      paste: (e, v) => !!live.onPaste?.(e, v),
      drop: (e, v) => !!live.onDrop?.(e, v),
    }),
    ...live.extensions,
  ] : [];
  const view = new EditorView({
    parent: el,
    state: EditorState.create({
      doc: text,
      // live preview: the cursor starts at the end, so the top reads without Markdown marks
      selection: live ? { anchor: text.length } : undefined,
      extensions: [
        history(),
        keymap.of([...defaultKeymap, ...historyKeymap]),
        markdown({ base: markdownLanguage }), // GFM: tables, ~~strikethrough~~, task lists
        syntaxHighlighting(style),
        obsidianClasses,
        sizer,
        EditorView.lineWrapping,
        EditorView.contentAttributes.of({ spellcheck: "false", autocapitalize: "off" }),
        EditorView.updateListener.of((u) => { if (u.docChanged) onChange(u.state.doc.toString()); }),
        ...liveExt,
      ],
    }),
  });
  return { el, view, destroy: () => { view.destroy(); el.remove(); } };
}
