// Interactions of the web demo: Notebook Navigator look-alike, opening notes, history, folding,
// task toggles, the properties / outline panes, and the floating theme controls.

interface Heading { level: number; text: string; index: number }
interface Note {
  id: string; path: string; title: string; folder: string; preview: string; tags: string[]; date: string; image: string | null;
  frontmatter: Record<string, unknown>; headings: Heading[]; words: number; chars: number;
}
interface Folder { path: string; name: string; children: Folder[]; files: string[] }
interface PluginRef { id: string; main: string; css?: string; manifest: Record<string, unknown>; liveOnly?: boolean; liveEditor?: boolean }
interface Data {
  start: string; notes: (Note & { src: string })[]; root: Folder; tags: [string, number][]; icons: Record<string, string>;
  pluginIcons: Record<string, string>; plugins: PluginRef[]; pluginData: Record<string, unknown>;
  assets: { path: string; url: string }[];
}
import { createSourceView, type SourceView } from "./source-view";
import { createObsidian, type Component } from "./obsidian-shim";

const EN = new URLSearchParams(location.search).get("lang") === "en";
// live=1 (gogoga Image's page): the editing view is Live Preview with the plugins' editor extensions,
// and the note opens in it. Elsewhere the editing view is plain source mode.
const LIVE = new URLSearchParams(location.search).get("live") === "1";

// Errors of this page load, for checking the demo headlessly (window.__demoErrors)
const demoErrors: string[] = [];
(window as unknown as { __demoErrors: string[] }).__demoErrors = demoErrors;
window.addEventListener("error", (e) => demoErrors.push(String(e.error?.stack || e.message)));
window.addEventListener("unhandledrejection", (e) => demoErrors.push(String((e.reason as Error)?.stack || e.reason)));
import { setLinkResolver } from "./md-lite";

const data: Data = JSON.parse(document.getElementById("demo-data")!.textContent!);
const I = data.icons;
const byId = new Map(data.notes.map((n) => [n.id, n]));
const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector<T>(sel)!;
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const store = {
  get(k: string) { try { return localStorage.getItem("gg-demo-" + k); } catch { return null; } },
  set(k: string, v: string) { try { localStorage.setItem("gg-demo-" + k, v); } catch { /* private mode */ } },
};

// ---------- state ----------
type Scope = { kind: "folder"; path: string } | { kind: "tag"; name: string };
let scope: Scope = { kind: "folder", path: "" };
let current = "";
// Open tabs in the main area (?tabs=path|path…: the plugin pages open every example note), like
// Obsidian's: a link opens in the active tab, a note that already has a tab is switched to.
const openTabs: string[] = [];
let activeTab = 0;
const history: string[] = [];
let hpos = -1;
const expanded = new Set<string>(["folder:", "tags"]);

// ---------- light / dark and theme options ----------
const body = document.body;
function setMode(mode: "light" | "dark") {
  body.classList.toggle("theme-dark", mode === "dark");
  body.classList.toggle("theme-light", mode === "light");
  document.querySelectorAll<HTMLElement>(".demo-seg [data-mode]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.mode === mode)));
}
setMode((document.documentElement.dataset.startMode as "light" | "dark") || "light");
window.addEventListener("message", (e) => {
  if (e.origin !== location.origin || !e.data) return;
  if (e.data.gogogaDemo === "mode") setMode(e.data.mode);
  // the embedding page's tabs (plugin pages: one tab per example note)
  if (e.data.gogogaDemo === "open") { const n = data.notes.find((x) => x.path === e.data.path); if (n) openNote(n.id); }
});

const MARKER = ["gogoga-marker-h1", "gogoga-marker-headings", "gogoga-marker-highlight", "gogoga-marker-underline", "gogoga-marker-strike"];
function setToggle(name: string, on: boolean) {
  const classes = name === "marker" ? MARKER : [name];
  classes.forEach((c) => body.classList.toggle(c, on));
  document.querySelector(`[data-toggle="${name}"]`)?.setAttribute("aria-pressed", String(on));
}
function setAccent(hsl: string) {
  if (hsl) {
    const [h, s, l] = hsl.split(",");
    body.style.setProperty("--accent-h", h); body.style.setProperty("--accent-s", s); body.style.setProperty("--accent-l", l);
  } else {
    ["--accent-h", "--accent-s", "--accent-l"].forEach((p) => body.style.removeProperty(p));
  }
  document.querySelectorAll<HTMLElement>("[data-accent]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.accent === hsl)));
}

// ---------- icons / helpers ----------
const relDate = (d: string) => {
  const [y, m, day] = d.split("-").map(Number);
  return `${m}月 ${day}, ${y}`;
};
const group = (d: string) => {
  const now = new Date(); now.setHours(0, 0, 0, 0);
  const then = new Date(d + "T00:00:00");
  const days = Math.round((+now - +then) / 86400000);
  if (days <= 0) return "今天";
  if (days === 1) return "昨天";
  if (days <= 7) return "过去 7 天";
  if (days <= 30) return "过去 30 天";
  return `${then.getFullYear()}年${then.getMonth() + 1}月`;
};

function notesInScope(): Note[] {
  const list = data.notes.filter((n) =>
    scope.kind === "folder" ? (scope.path === "" ? true : n.folder === scope.path || n.folder.startsWith(scope.path + "/")) : n.tags.includes(scope.name),
  );
  return list.sort((a, b) => b.date.localeCompare(a.date) || a.title.localeCompare(b.title, "zh"));
}
const countIn = (path: string) => data.notes.filter((n) => path === "" || n.folder === path || n.folder.startsWith(path + "/")).length;
const tasksOf = (id: string) => {
  const html = (document.getElementById(`note-${id}`) as HTMLTemplateElement).innerHTML;
  const all = (html.match(/<li[^>]*class="task-list-item/g) || []).length;
  const done = (html.match(/<li[^>]*class="task-list-item is-checked/g) || []).length;
  return [done, all];
};

// ---------- Notebook Navigator: navigation pane ----------
function navItem(o: { key: string; level: number; icon: string; name: string; count?: string; hasChildren?: boolean; selected?: boolean; cls?: string }) {
  const open = expanded.has(o.key);
  return `<div class="nn-navitem ${o.cls || ""}${o.selected ? " nn-selected" : ""}${open ? " is-expanded" : ""}" data-key="${esc(o.key)}" role="treeitem" style="--level: ${o.level};">
    <div class="nn-navitem-content">
      <div class="nn-navitem-chevron ${o.hasChildren ? "nn-navitem-chevron--has-children" : "nn-navitem-chevron--no-children"}" data-chevron="${esc(o.key)}">${o.hasChildren ? I["chevron-right"] : ""}</div>
      <span class="nn-navitem-icon">${I[o.icon]}</span>
      <span class="nn-navitem-name">${esc(o.name)}</span>
      <span class="nn-navitem-spacer"></span>
      ${o.count ? `<span class="nn-navitem-count">${o.count}</span>` : ""}
    </div>
  </div>`;
}
function folderItems(f: Folder, level: number): string {
  let out = "";
  for (const c of f.children) {
    if (!data.notes.some((n) => n.folder === c.path || n.folder.startsWith(c.path + "/"))) continue;
    const key = "folder:" + c.path;
    const subs = c.children.some((cc) => data.notes.some((n) => n.folder.startsWith(cc.path)));
    out += navItem({ key, level, icon: expanded.has(key) ? "folder" : "folder-closed", name: c.name, count: String(countIn(c.path)), hasChildren: subs, selected: scope.kind === "folder" && scope.path === c.path, cls: "nn-folder" });
    if (subs) out += `<div class="nn-navitem-children">${folderItems(c, level + 1)}</div>`;
  }
  return out;
}
function renderNav() {
  const rootKey = "folder:";
  const rootDirect = data.notes.filter((n) => n.folder === "").length;
  let html = navItem({ key: "recent", level: 0, icon: "history", name: "最近文件", hasChildren: true });
  html += `<div class="nn-navitem-children">${data.notes.slice().sort((a, b) => b.date.localeCompare(a.date)).slice(0, 5)
    .map((n) => navItem({ key: "note:" + n.id, level: 1, icon: "file-text", name: n.title })).join("")}</div>`;
  html += `<div class="nn-nav-list-spacer"></div>`;
  html += navItem({ key: rootKey, level: 0, icon: "archive", name: "gogoga 演示", count: `${rootDirect} • ${data.notes.length}`, hasChildren: true, selected: scope.kind === "folder" && scope.path === "", cls: "nn-folder" });
  html += `<div class="nn-navitem-children">${folderItems(data.root, 1)}</div>`;
  html += `<div class="nn-nav-list-spacer"></div>`;
  html += navItem({ key: "tags", level: 0, icon: "tag", name: "标签", count: String(data.tags.length), hasChildren: true });
  html += `<div class="nn-navitem-children">${data.tags.map(([t, c]) => navItem({ key: "tag:" + t, level: 1, icon: "tag", name: t, count: String(c), selected: scope.kind === "tag" && scope.name === t, cls: "nn-tag" })).join("")}</div>`;
  $("#nn-nav").innerHTML = html;
}

// ---------- Notebook Navigator: file list ----------
function renderList() {
  const notes = notesInScope();
  $("#nn-list-title").textContent = scope.kind === "tag" ? scope.name : scope.path ? scope.path.split("/").pop()! : "gogoga 演示";
  $("#nn-list-icon").innerHTML = scope.kind === "tag" ? I.tag : I["folder-closed"];
  let html = "";
  let last = "";
  notes.forEach((n, i) => {
    const g = group(n.date);
    if (g !== last) { html += `<div class="nn-list-group-header nn-list-group-header--collapsible"><span class="nn-list-group-header-text">${g}</span><span class="nn-list-group-header-icon">${I["chevron-down"]}</span></div>`; last = g; }
    const [done, all] = tasksOf(n.id);
    const nextIsHeader = i + 1 >= notes.length || group(notes[i + 1].date) !== g;
    const sel = n.id === current;
    html += `<div class="nn-virtual-file-item${nextIsHeader ? " nn-last-file" : ""}${sel ? " nn-hide-separator" : ""}">
      <div class="nn-file${sel ? " nn-selected" : ""}" data-note="${n.id}" role="listitem">
        <div class="nn-file-content"><div class="nn-file-inner-content">
          <div class="nn-file-icon-slot"></div>
          <div class="nn-file-text-content">
            <div class="nn-file-name"><span class="nn-file-name-label">${esc(n.title)}</span></div>
            <div class="nn-file-preview">${esc(n.preview)}</div>
            ${n.tags.length ? `<div class="nn-file-tags">${n.tags.map((t) => `<span class="nn-file-tag nn-clickable-tag" data-tag="${esc(t)}" role="button">${esc(t)}</span>`).join("")}</div>` : ""}
            <div class="nn-file-second-line">
              ${all ? `<div class="nn-file-task-progress" style="--nn-file-task-progress-width: ${Math.round((done / all) * 100)}%;"><span class="nn-file-task-progress-icon">${I["check-square"]}</span><div class="nn-file-task-progress-track"><div class="nn-file-task-progress-fill"></div></div><span class="nn-file-task-progress-count">${done}/${all}</span></div>` : ""}
              <div class="nn-file-date">${relDate(n.date)}</div>
              ${n.folder && !(scope.kind === "folder" && scope.path === n.folder) ? `<div class="nn-parent-folder"><span class="nn-parent-folder-label">${esc(n.folder.split("/").pop()!)}</span></div>` : ""}
            </div>
          </div>
          ${n.image ? `<div class="nn-file-thumbnail nn-file-thumbnail--square"><img class="nn-file-thumbnail-img" src="${esc(n.image)}" alt="" loading="lazy"></div>` : ""}
        </div></div>
      </div>
    </div>`;
  });
  $("#nn-list").innerHTML = html || `<div class="nn-empty">没有笔记</div>`;
}

// ---------- the note ----------
function propValue(key: string, v: unknown): [string, string] {
  if (key === "tags" || Array.isArray(v)) {
    const arr = (Array.isArray(v) ? v : [v]).map(String);
    return ["tags", `<div class="multi-select-container">${arr.map((t) => `<div class="multi-select-pill"><div class="multi-select-pill-content"><span>${esc(t)}</span></div><div class="multi-select-pill-remove-button">${I.x}</div></div>`).join("")}<div class="multi-select-input"></div></div>`];
  }
  if (typeof v === "boolean") return ["check-square", `<input class="metadata-input-checkbox" type="checkbox"${v ? " checked" : ""}>`];
  const s = String(v);
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) {
    const [y, m, d] = s.slice(0, 10).split("-");
    return ["calendar", `<div class="metadata-input-text metadata-input-date">${I.calendar}<span>${y}/${m}/${d}</span></div>`];
  }
  return ["align-left", `<div class="metadata-input-longtext">${esc(s)}</div>`];
}
function renderProps(n: Note) {
  const entries = Object.entries(n.frontmatter);
  const rows = entries.map(([k, v]) => {
    const [ic, val] = propValue(k, v);
    const type = typeof v === "boolean" ? ` data-property-type="checkbox"` : "";
    return `<div class="metadata-property" data-property-key="${esc(k)}"><div class="metadata-property-key"><span class="metadata-property-icon">${I[ic === "tags" ? "tag" : ic]}</span><div class="metadata-property-key-input">${esc(k)}</div></div><div class="metadata-property-value"${type}>${val}</div></div>`;
  }).join("");
  $("#props").innerHTML = `<div class="metadata-container" data-property-count="${entries.length}"><div class="metadata-content"><div class="metadata-properties">${rows}</div><div class="metadata-add-button text-icon-button"><span class="text-button-icon">${I.plus}</span><span class="text-button-label">添加笔记属性</span></div></div></div>`;
  return entries.length;
}
function linksOf(id: string) {
  const tpl = (document.getElementById(`note-${id}`) as HTMLTemplateElement).content;
  return [...tpl.querySelectorAll<HTMLAnchorElement>("a.internal-link")];
}
function renderSide(n: Note) {
  $("#outline").innerHTML = n.headings.length
    ? n.headings.map((h) => `<div class="tree-item"><div class="tree-item-self is-clickable" data-heading="${h.index}" style="padding-inline-start: ${8 + (h.level - 1) * 16}px"><div class="tree-item-inner">${esc(h.text)}</div></div></div>`).join("")
    : `<div class="pane-empty">没有标题</div>`;
  const back = data.notes.filter((o) => o.id !== n.id && linksOf(o.id).some((a) => a.dataset.note === n.id));
  $("#backlinks").innerHTML = back.length ? back.map((o) => `<div class="tree-item"><div class="tree-item-self is-clickable" data-open="${o.id}"><div class="tree-item-inner">${esc(o.title)}</div></div></div>`).join("") : `<div class="pane-empty">没有反向链接</div>`;
  const out = linksOf(n.id);
  $("#outgoing").innerHTML = out.length ? out.map((a) => `<div class="tree-item"><div class="tree-item-self is-clickable"${a.dataset.note ? ` data-open="${a.dataset.note}"` : ""}><div class="tree-item-inner">${esc(a.dataset.href || a.textContent || "")}${a.dataset.note ? "" : "（未创建）"}</div></div></div>`).join("") : `<div class="pane-empty">没有出链</div>`;
  return back.length;
}

// ---------- plugins (released main.js running on the Obsidian stand-in) ----------
const resolveNote = (target: string) => {
  const t = target.replace(/\.md$/, "");
  return (data.notes.find((n) => n.path.replace(/\.md$/, "") === t) || data.notes.find((n) => n.title === t.split("/").pop()))?.id ?? null;
};
setLinkResolver(resolveNote);
const obsidian = createObsidian({
  notes: data.notes,
  assets: data.assets,
  // a plugin wrote an image (crop, annotate, paste): the reading view renders from the shim's files
  onAssetsChange: () => {
    data.assets = [...obsidian.files.values()].filter((f) => /\.(png|jpe?g|gif|webp|svg|bmp|avif)$/i.test(f.path))
      .map((f) => ({ path: f.path, url: obsidian.app.vault.getResourcePath(f as never) }));
  },
  icons: { ...data.icons, ...data.pluginIcons },
  lang: EN ? "en" : "zh",
  notice: (m) => notice(m),
  resolve: resolveNote,
  onFileChange: (path, src, fm) => {
    const n = data.notes.find((x) => x.path === path);
    if (!n) return;
    n.src = src;
    if (JSON.stringify(n.frontmatter) !== JSON.stringify(fm)) { n.frontmatter = fm; if (current === n.id) $("#sb-props").textContent = `${renderProps(n)} 个笔记属性`; }
  },
  pluginData: data.pluginData,
  // the main leaf switched files: a plugin may have navigated on its own (link in a mind map node...)
  showMarkdown: (path) => { const n = data.notes.find((x) => x.path === path); if (n) { if (current !== n.id) noteShown(n); void showReading(n); } },
  mountView: (el) => mountPluginView(el),
  fileOpened: (path) => { const n = data.notes.find((x) => x.path === path); if (n && current !== n.id) noteShown(n); },
  paneMenu: (menu, path) => addDownloadItem(menu, path),
  openPath: (path) => { const n = data.notes.find((x) => x.path === path); if (n) openNote(n.id); },
});
// "Download this note": the note as it is now in this tab, edits included
function downloadNote(path: string) {
  const n = data.notes.find((x) => x.path === path);
  if (!n) return;
  const url = URL.createObjectURL(new Blob([n.src], { type: "text/markdown;charset=utf-8" }));
  const a = Object.assign(document.createElement("a"), { href: url, download: path.split("/").pop()! });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
type MenuLike = Parameters<NonNullable<Parameters<typeof createObsidian>[0]["paneMenu"]>>[0];
function addDownloadItem(menu: MenuLike, path: string) {
  menu.addItem((item) => { item.setTitle(EN ? "Download this note" : "下载这篇笔记"); item.setIcon("download"); item.setSection("demo"); item.onClick(() => downloadNote(path)); });
}
const mdLeaf = document.querySelector<HTMLElement>('.mod-root .workspace-leaf-content[data-type="markdown"]')!;
// The Markdown view's own "More options" menu
mdLeaf.querySelector<HTMLElement>(".view-action.mod-keep")!.addEventListener("click", (e) => {
  const n = current ? byId.get(current) : null;
  if (!n) return;
  const menu = new (obsidian.module.Menu as unknown as new () => MenuLike & { showAtMouseEvent(e: MouseEvent): void })();
  addDownloadItem(menu, n.path);
  menu.showAtMouseEvent(e);
});
function mountPluginView(el: HTMLElement | null) {
  mdLeaf.hidden = !!el;
  mdLeaf.parentElement!.querySelectorAll(":scope > .workspace-leaf-content:not([data-type=markdown])").forEach((x) => x !== el && x.remove());
  if (el && !el.isConnected) mdLeaf.after(el);
  // the tab shows the view's icon, like Obsidian does for non-Markdown views
  const tab = document.querySelector<HTMLElement>(".mod-root .workspace-tab-header.is-active")!;
  const v = obsidian.mainLeaf.view as unknown as { getViewType(): string; getIcon(): string } | null;
  const type = el && v ? v.getViewType() : "markdown";
  if (tab.dataset.type !== type) {
    tab.dataset.type = type;
    if (el && v) obsidian.module.setIcon(tab.querySelector<HTMLElement>(".workspace-tab-header-inner-icon")!, v.getIcon());
  }
  syncNav();
}
(window as unknown as { __demo: unknown }).__demo = { obsidian, data };
let pluginsReady = false;
let view: Component | null = null;
function runPlugins(n: Note) {
  view?.unload();
  view = new obsidian.Component();
  view.load();
  if (!pluginsReady) return;
  const sections = [...document.querySelectorAll<HTMLElement>("#sizer > [data-line-start]")];
  obsidian.postProcess(sections, n.path, view);
}
Promise.all([...data.plugins.filter((p) => LIVE || !p.liveOnly).map((p) => obsidian.loadPlugin(p).catch((e) => console.warn(`plugin ${p.id} failed`, e))), obsidian.mathReady])
  .then(() => { pluginsReady = true; if (current) void obsidian.openFile(byId.get(current)!.path); });

function syncNav() {
  document.querySelectorAll("[data-action=back]").forEach((b) => b.classList.toggle("is-disabled", hpos <= 0));
  document.querySelectorAll("[data-action=forward]").forEach((b) => b.classList.toggle("is-disabled", hpos >= history.length - 1));
}
// Notes as built; a note a plugin changed is re-rendered in the browser with the same renderer
const builtSrc = new Map(data.notes.map((n) => [n.id, n.src]));
let renderer: Promise<typeof import("./markdown-browser")> | null = null;
async function noteHtml(n: Note): Promise<string> {
  if (builtSrc.get(n.id) === n.src) return (document.getElementById(`note-${n.id}`) as HTMLTemplateElement).innerHTML;
  renderer ??= import("./markdown-browser");
  const { render } = await renderer;
  const asset = (name: string) => data.assets.find((a) => a.path === name || a.path.endsWith("/" + name))?.url ?? null;
  const resolve = (t: string) => { const id = resolveNote(t); return id ? byId.get(id)! : null; };
  return render(n.src, { ...data.icons, ...data.pluginIcons }, resolve, asset).html;
}
// ---------- source mode (the pencil button / ⌘E): the note's Markdown in CodeMirror ----------
let sourceMode = LIVE;
let source: SourceView | null = null;
let sourceTimer = 0;
function showSource(n: Note) {
  closeSource();
  const content = mdLeaf.querySelector<HTMLElement>(":scope > .view-content")!;
  const write = (text: string) => {
    const f = obsidian.app.vault.getAbstractFileByPath(n.path);
    if (f && text !== obsidian.source.get(n.path)) void obsidian.app.vault.modify(f as never, text);
  };
  const ws = obsidian.app.workspace as unknown as { trigger(name: string, ...a: unknown[]): void };
  const info = obsidian.mainLeaf.view;
  const mod = obsidian.module as unknown as Record<string, never>;
  source = createSourceView(n.src, (text) => {
    clearTimeout(sourceTimer);
    // live preview: plugins read the note through the vault right after their edits, so no delay
    write(text);
  }, {
    livePreviewField: mod.editorLivePreviewField, infoField: mod.editorInfoField, info,
    extensions: obsidian.editorExtensions.filter((x) => pluginsReady && data.plugins.some((p) => p.id === x.plugin && p.liveEditor)).map((x) => x.ext as never),
    onPaste: (e) => { ws.trigger("editor-paste", e, live, info); return e.defaultPrevented; },
    onDrop: (e) => { ws.trigger("editor-drop", e, live, info); return e.defaultPrevented; },
  });
  content.appendChild(source.el);
  const live = obsidian.setLiveEditor(source.view);
}
function closeSource() {
  if (!source) return;
  source.destroy(); source = null;
  obsidian.setLiveEditor(null);
}
// A plugin wrote the open note through the vault: the editor follows (only the changed part)
obsidian.app.vault.on("modify", (f: unknown) => {
  const n = current ? byId.get(current) : null;
  if (!source || !n || (f as { path: string }).path !== n.path) return;
  const text = obsidian.source.get(n.path) ?? "";
  const doc = source.view.state.doc.toString();
  if (text === doc) return;
  let a = 0; while (a < doc.length && a < text.length && doc[a] === text[a]) a++;
  let b = 0; while (b < doc.length - a && b < text.length - a && doc[doc.length - 1 - b] === text[text.length - 1 - b]) b++;
  source.view.dispatch({ changes: { from: a, to: doc.length - b, insert: text.slice(a, text.length - b) } });
});
function syncModeButton() {
  const b = mdLeaf.querySelector<HTMLElement>("[data-action=toggle-source]")!;
  b.innerHTML = sourceMode ? data.icons["book-open"] : data.icons.pencil;
  b.setAttribute("aria-label", EN ? (sourceMode ? "Switch to reading view (⌘E)" : "Switch to editing view (⌘E)") : (sourceMode ? "切换到阅读视图（⌘E）" : "切换到编辑视图（⌘E）"));
  mdLeaf.dataset.mode = sourceMode ? "source" : "preview";
}
function toggleSource() {
  const n = current ? byId.get(current) : null;
  if (!n || !mdLeaf.isConnected || mdLeaf.hidden) return;
  if (sourceMode && source) {
    // flush a pending edit before rendering
    clearTimeout(sourceTimer);
    const text = source.view.state.doc.toString();
    const f = obsidian.app.vault.getAbstractFileByPath(n.path);
    if (f && text !== n.src) void obsidian.app.vault.modify(f as never, text);
  }
  sourceMode = !sourceMode;
  syncModeButton();
  void showReading(n);
  if (sourceMode) source?.view.focus();
}
if (LIVE) syncModeButton();
document.addEventListener("keydown", (e) => {
  if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "e") { e.preventDefault(); toggleSource(); }
});

let readingSeq = 0;
async function showReading(n: Note) {
  if (sourceMode) {
    ++readingSeq;
    mdLeaf.querySelector<HTMLElement>(".markdown-reading-view")!.hidden = true;
    showSource(n);
    return;
  }
  closeSource();
  mdLeaf.querySelector<HTMLElement>(".markdown-reading-view")!.hidden = false;
  const seq = ++readingSeq;
  const html = await noteHtml(n);
  if (seq !== readingSeq) return;
  const fm = Object.keys(n.frontmatter).length ? `<div class="el-pre mod-frontmatter mod-ui"></div>` : "";
  $("#sizer").innerHTML = `<div class="markdown-preview-pusher" style="width: 1px; height: 0.1px; margin-bottom: 0px;"></div><div class="mod-header mod-ui"></div>${fm}${html}<div class="mod-footer mod-ui"></div>`;
  $("#preview").scrollTop = 0;
  runPlugins(n);
}

function tabHeader(): HTMLElement {
  const proto = document.querySelector<HTMLElement>(".mod-root .workspace-tab-header")!;
  const h = proto.cloneNode(true) as HTMLElement;
  h.classList.remove("is-active", "mod-active");
  h.dataset.type = "markdown";
  h.querySelector(".workspace-tab-header-inner-title")!.removeAttribute("id");
  h.querySelector(".workspace-tab-header-inner-icon")!.innerHTML = data.icons["file-text"];
  return h;
}
function showInTab(n: Note) {
  const at = openTabs.indexOf(n.id);
  if (at >= 0) activeTab = at;
  else if (openTabs.length) openTabs[activeTab] = n.id;
  else openTabs.push(n.id);
  renderTabs();
}
function renderTabs() {
  const inner = document.querySelector<HTMLElement>(".mod-root .workspace-tab-header-container-inner")!;
  let heads = [...inner.querySelectorAll<HTMLElement>(":scope > .workspace-tab-header")];
  while (heads.length < openTabs.length) { inner.appendChild(tabHeader()); heads = [...inner.querySelectorAll<HTMLElement>(":scope > .workspace-tab-header")]; }
  while (heads.length > openTabs.length) heads.pop()!.remove();
  heads.forEach((h, i) => {
    const id = openTabs[i];
    if (h.dataset.id !== id) {
      // another note in this tab: back to a Markdown tab until its view says otherwise
      if (h.dataset.id && h.dataset.type !== "markdown") { h.dataset.type = "markdown"; h.querySelector(".workspace-tab-header-inner-icon")!.innerHTML = data.icons["file-text"]; }
      h.dataset.id = id;
    }
    h.querySelector(".workspace-tab-header-inner-title")!.textContent = byId.get(id)?.title ?? "";
    h.classList.toggle("is-active", i === activeTab);
    h.classList.toggle("mod-active", i === activeTab);
  });
}
function closeTab(i: number) {
  if (openTabs.length <= 1) { notice("这是演示，标签页就不关啦。"); return; }
  openTabs.splice(i, 1);
  if (activeTab > i || activeTab === openTabs.length) activeTab--;
  if (activeTab < 0) activeTab = 0;
  renderTabs();
  if (byId.get(openTabs[activeTab])!.id !== current) openNote(openTabs[activeTab]);
}

function openNote(id: string, push = true) {
  const n = byId.get(id);
  if (!n) return;
  noteShown(n, push);
  if (pluginsReady) void obsidian.openFile(n.path); else void showReading(n);
}
/** Header, sidebars, history and list for the note now in the main leaf (however it got there). */
function noteShown(n: Note, push = true) {
  const id = n.id;
  current = id;
  if (window.parent !== window) window.parent.postMessage({ gogogaDemo: "note", path: n.path }, location.origin);
  showInTab(n);
  const parts = n.folder ? n.folder.split("/") : [];
  $("#view-parent").innerHTML = parts.map((p) => `<span class="view-header-breadcrumb">${esc(p)}</span><span class="view-header-breadcrumb-separator">/</span>`).join("");
  $("#view-title").textContent = n.title;
  const props = renderProps(n);
  const back = renderSide(n);
  $("#sb-backlinks").textContent = `${back} 条反向链接`;
  $("#sb-props").textContent = `${props} 个笔记属性`;
  $("#sb-words").textContent = `${n.words.toLocaleString()} 个词 ${n.chars.toLocaleString()} 个字符`;
  document.title = `${n.title} - gogoga 演示`;
  if (push) { history.splice(hpos + 1); history.push(id); hpos = history.length - 1; }
  syncNav();
  renderList();
  closeDrawer();
}

// ---------- folding in reading view ----------
function toggleFold(section: HTMLElement) {
  const h = section.querySelector("h1, h2, h3, h4, h5, h6");
  if (!h) return;
  const level = Number(h.tagName[1]);
  const fold = !section.classList.contains("is-collapsed");
  section.classList.toggle("is-collapsed", fold);
  let el = section.nextElementSibling as HTMLElement | null;
  while (el && !el.classList.contains("mod-footer")) {
    const hh = el.querySelector(":scope > h1, :scope > h2, :scope > h3, :scope > h4, :scope > h5, :scope > h6");
    if (hh && Number(hh.tagName[1]) <= level) break;
    el.classList.toggle("el-is-folded", fold);
    if (!fold) el.classList.remove("is-collapsed");
    el = el.nextElementSibling as HTMLElement | null;
  }
}

// ---------- sidebars / drawer ----------
const left = $(".mod-left-split");
const right = $(".mod-right-split");
const isMobile = () => matchMedia("(max-width: 820px)").matches;
function syncToggles() {
  document.querySelector<HTMLElement>(".mod-root .sidebar-toggle-button.mod-left")!.hidden = !left.classList.contains("is-collapsed") && !isMobile();
  document.querySelector<HTMLElement>(".mod-root .sidebar-toggle-button.mod-right")!.hidden = !right.classList.contains("is-collapsed");
}
function closeDrawer() {
  if (!isMobile()) return;
  left.classList.add("is-collapsed");
  document.querySelector(".workspace")!.classList.remove("is-left-drawer-open");
  syncToggles();
}
function toggleLeft() {
  const collapsed = left.classList.toggle("is-collapsed");
  document.querySelector(".workspace")!.classList.toggle("is-left-drawer-open", isMobile() && !collapsed);
  syncToggles();
}
function toggleRight() { right.classList.toggle("is-collapsed"); syncToggles(); }
if (isMobile()) left.classList.add("is-collapsed");
if (window.innerWidth < 1480) right.classList.add("is-collapsed");
// Debug params used for pixel comparisons with the real app: ?left=560&right=300&clean=1&note=<path>&scroll=<px>
const params = new URLSearchParams(location.search);
if (params.get("left")) { left.style.width = params.get("left") + "px"; left.classList.remove("is-collapsed"); }
if (params.get("right")) { right.style.width = params.get("right") + "px"; right.classList.remove("is-collapsed"); }
if (params.get("nav") === "0") left.classList.add("is-collapsed");
if (params.get("hint") === "0") $("#demo-hint").hidden = true;
if (params.get("clean")) { $("#demo-dock").hidden = true; $("#demo-hint").hidden = true; }
// Embedded on the English site: translate the demo's own controls (the notes stay Chinese).
if (params.get("lang") === "en") {
  const set = (sel: string, text: string) => { const el = document.querySelector(`#demo-dock ${sel}`); if (el && el.lastChild) el.lastChild.textContent = text; };
  set('[data-mode="light"]', "Light"); set('[data-mode="dark"]', "Dark");
  set('[data-toggle="marker"]', "Highlighter"); set('[data-toggle="gogoga-focus-mode"]', "Focus");
  set(".demo-get", "Get the theme");
  $("#demo-hint").textContent = "Try dark mode, the highlighter look, or click a note on the left";
  $(".demo-get").setAttribute("href", "/en/theme/");
}
syncToggles();

let noticeTimer = 0;
function notice(text: string) {
  const el = $("#demo-notice");
  el.textContent = text; el.classList.add("is-shown");
  clearTimeout(noticeTimer); noticeTimer = window.setTimeout(() => el.classList.remove("is-shown"), 2600);
}

// ---------- events ----------
document.addEventListener("click", (e) => {
  const t = e.target as HTMLElement;
  const act = t.closest<HTMLElement>("[data-action]")?.dataset.action;
  if (act === "toggle-source") return toggleSource();
  if (act === "toggle-left") return toggleLeft();
  if (act === "toggle-right") return toggleRight();
  if (act === "close-drawer") return closeDrawer();
  if (act === "back" && hpos > 0) return openNote(history[--hpos], false);
  if (act === "forward" && hpos < history.length - 1) return openNote(history[++hpos], false);
  if (act === "collapse-nav") { expanded.clear(); renderNav(); return; }

  const chev = t.closest<HTMLElement>("[data-chevron]");
  if (chev && chev.classList.contains("nn-navitem-chevron--has-children")) {
    const k = chev.dataset.chevron!;
    expanded.has(k) ? expanded.delete(k) : expanded.add(k);
    renderNav();
    return;
  }
  const nav = t.closest<HTMLElement>(".nn-navitem[data-key]");
  if (nav) {
    const k = nav.dataset.key!;
    if (k.startsWith("folder:")) { scope = { kind: "folder", path: k.slice(7) }; expanded.add(k); }
    else if (k.startsWith("tag:")) scope = { kind: "tag", name: k.slice(4) };
    else if (k.startsWith("note:")) return openNote(k.slice(5));
    else { expanded.has(k) ? expanded.delete(k) : expanded.add(k); }
    renderNav(); renderList();
    return;
  }
  const chip = t.closest<HTMLElement>(".nn-file-tag[data-tag], a.tag[data-tag]");
  if (chip) {
    e.preventDefault();
    scope = { kind: "tag", name: chip.dataset.tag! };
    expanded.add("tags");
    renderNav(); renderList();
    if (isMobile()) toggleLeft();
    return;
  }
  const file = t.closest<HTMLElement>(".nn-file[data-note]");
  if (file) return openNote(file.dataset.note!);

  const link = t.closest<HTMLAnchorElement>("a.internal-link");
  if (link) {
    e.preventDefault();
    if (link.dataset.note) openNote(link.dataset.note);
    else notice(`「${link.dataset.href}」还没有创建。在 Obsidian 里点击它会新建这篇笔记。`);
    return;
  }
  const fold = t.closest<HTMLElement>(".heading-collapse-indicator");
  if (fold) return toggleFold(fold.closest<HTMLElement>("[class^='el-h']")!);
  const listFold = t.closest<HTMLElement>(".list-collapse-indicator");
  if (listFold) { listFold.closest("li")!.classList.toggle("is-collapsed"); return; }

  const copy = t.closest<HTMLElement>(".copy-code-button");
  if (copy) {
    const code = copy.closest("pre")!.querySelector("code")!.innerText;
    navigator.clipboard?.writeText(code).then(() => { copy.innerHTML = I.check; setTimeout(() => (copy.innerHTML = I.copy), 1200); }).catch(() => {});
    return;
  }
  const fn = t.closest<HTMLAnchorElement>("a.footnote-link");
  if (fn) {
    e.preventDefault();
    document.getElementById(fn.getAttribute("href")!.slice(1))?.scrollIntoView({ behavior: "smooth", block: "center" });
    return;
  }
  const head = t.closest<HTMLElement>("#outline [data-heading]");
  if (head) {
    document.querySelector(`#sizer [data-heading-index="${head.dataset.heading}"]`)?.scrollIntoView({ behavior: "smooth", block: "start" });
    return;
  }
  const opener = t.closest<HTMLElement>("[data-open]");
  if (opener) return openNote(opener.dataset.open!);

  const pane = t.closest<HTMLElement>(".mod-right-split .workspace-tab-header[data-pane]");
  if (pane) {
    document.querySelectorAll(".mod-right-split .workspace-tab-header").forEach((h) => h.classList.toggle("is-active", h === pane));
    document.querySelectorAll<HTMLElement>(".mod-right-split [data-pane-view]").forEach((v) => (v.hidden = v.dataset.paneView !== pane.dataset.pane));
    return;
  }
  const modeBtn = t.closest<HTMLElement>(".demo-seg [data-mode]");
  if (modeBtn) { setMode(modeBtn.dataset.mode as "light" | "dark"); hideHint(); return; }
  const tog = t.closest<HTMLElement>("[data-toggle]");
  if (tog) { setToggle(tog.dataset.toggle!, tog.getAttribute("aria-pressed") !== "true"); hideHint(); return; }
  const acc = t.closest<HTMLElement>("[data-accent]");
  if (acc) { setAccent(acc.dataset.accent!); hideHint(); return; }
  const rootTab = t.closest<HTMLElement>(".mod-root .workspace-tab-header");
  if (rootTab) {
    const i = [...rootTab.parentElement!.children].indexOf(rootTab);
    if (t.closest(".workspace-tab-header-inner-close-button")) { closeTab(i); return; }
    if (i !== activeTab && openTabs[i]) { activeTab = i; openNote(openTabs[i]); }
    return;
  }
});

// Task checkboxes toggle in reading view, like in Obsidian.
document.addEventListener("change", (e) => {
  const box = e.target as HTMLInputElement;
  if (!box.classList.contains("task-list-item-checkbox")) return;
  const li = box.closest("li")!;
  li.classList.toggle("is-checked", box.checked);
  li.dataset.task = box.checked ? "x" : "";
});

// The hint disappears after the first interaction or a few seconds.
function hideHint() { $("#demo-hint").classList.add("is-hidden"); store.set("hinted", "1"); }
if (store.get("hinted")) $("#demo-hint").classList.add("is-hidden");
else setTimeout(hideHint, 9000);

window.addEventListener("resize", syncToggles);

renderNav();
for (const p of (params.get("tabs") ?? "").split("|")) {
  const n = p && data.notes.find((x) => x.path === p);
  if (n && !openTabs.includes(n.id)) openTabs.push(n.id);
}
const startPath = params.get("note");
openNote((startPath && data.notes.find((n) => n.path === startPath)?.id) || data.start);
if (params.get("scroll")) setTimeout(() => ($("#preview").scrollTop = Number(params.get("scroll"))), 0);
