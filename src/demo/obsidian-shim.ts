// A small stand-in for Obsidian's plugin API, enough to run the released gogoga plugins (main.js from
// their GitHub Release, unchanged) inside the web demo. Notes live in memory; edits a plugin writes back
// stay in this browser tab.
import * as cmState from "@codemirror/state";
import * as cmView from "@codemirror/view";
import * as cmCommands from "@codemirror/commands";
import * as cmLanguage from "@codemirror/language";
import { renderLite } from "./md-lite";

export interface ShimNote { id: string; path: string; title: string; src: string; frontmatter?: Record<string, unknown> }
export interface ShimOptions {
  notes: ShimNote[];
  /** Images in the vault (path in the vault, URL they're served at). */
  assets?: { path: string; url: string }[];
  icons: Record<string, string>;
  lang: "zh" | "en";
  notice(message: string): void;
  /** Resolve [[target]] to a note id (for links rendered inside plugin UI). */
  resolve(target: string): string | null;
  /** A plugin wrote a note (its new text and frontmatter). */
  onFileChange(path: string, data: string, frontmatter: Record<string, unknown>): void;
  /** The main leaf switched to the built-in Markdown (reading) view for this note. */
  showMarkdown?(path: string): void;
  /** The main leaf now shows a plugin view (its containerEl), or null to go back to Markdown. */
  mountView?(el: HTMLElement | null): void;
  /** Add the demo's own items to a view's "More options" menu. */
  paneMenu?(menu: { addItem(cb: (item: { setTitle(t: string): unknown; setIcon(i: string): unknown; setSection(s: string): unknown; onClick(f: () => void): unknown }) => void): unknown }, path: string): void;
  /** The main leaf now shows this file (any view). */
  fileOpened?(path: string): void;
  /** A plugin asked to open a note (link click, new tab...). */
  openPath?(path: string): void;
  /** Per-plugin saved settings (stand-in for data.json). */
  pluginData?: Record<string, unknown>;
  /** Images were added, changed or removed (crop, annotate, paste). */
  onAssetsChange?(): void;
}

// ---------- Obsidian's DOM helpers ----------
type DomInfo = { cls?: string | string[]; text?: string; attr?: Record<string, string | number | boolean | null>; title?: string; parent?: Node; value?: string; type?: string; prepend?: boolean; href?: string };
function applyInfo(el: HTMLElement, o?: DomInfo | string, cb?: (el: HTMLElement) => void) {
  if (typeof o === "string") o = { cls: o };
  if (o) {
    if (o.cls) el.className = Array.isArray(o.cls) ? o.cls.join(" ") : o.cls;
    if (o.text !== undefined) el.textContent = o.text;
    if (o.title) el.title = o.title;
    if (o.value !== undefined) (el as HTMLInputElement).value = o.value;
    if (o.type) el.setAttribute("type", o.type);
    if (o.href) el.setAttribute("href", o.href);
    if (o.attr) for (const [k, v] of Object.entries(o.attr)) if (v !== null && v !== false) el.setAttribute(k, v === true ? "" : String(v));
    if (o.parent) o.prepend ? o.parent.insertBefore(el, o.parent.firstChild) : o.parent.appendChild(el);
  }
  cb?.(el);
  return el;
}
function installDomHelpers() {
  const P = HTMLElement.prototype as unknown as Record<string, unknown>;
  if (P.createDiv) return;
  const EP = Element.prototype as unknown as Record<string, unknown>;
  const NP = Node.prototype as unknown as Record<string, unknown>;
  // The demo has one window, so a node never moves to another: nothing to call back
  NP.onWindowMigrated = function () { return () => {}; };
  const make = (doc: Document, tag: string, o?: DomInfo | string, cb?: (el: HTMLElement) => void) => applyInfo(doc.createElement(tag), o, cb);
  NP.createEl = function (this: Node, tag: string, o?: DomInfo | string, cb?: (el: HTMLElement) => void) {
    const el = make(this.ownerDocument || document, tag, o, cb);
    if (!(typeof o === "object" && o?.parent)) (typeof o === "object" && o?.prepend) ? this.insertBefore(el, this.firstChild) : this.appendChild(el);
    return el;
  };
  const SVG_NS = "http://www.w3.org/2000/svg";
  const makeSvg = (doc: Document, tag: string, o?: DomInfo | string, cb?: (el: SVGElement) => void) => {
    const el = doc.createElementNS(SVG_NS, tag) as SVGElement;
    if (typeof o === "string") o = { cls: o };
    if (o?.cls) el.setAttribute("class", Array.isArray(o.cls) ? o.cls.join(" ") : o.cls);
    if (o?.text !== undefined) el.textContent = o.text;
    if (o?.attr) for (const [k, v] of Object.entries(o.attr)) if (v !== null && v !== false) el.setAttribute(k, v === true ? "" : String(v));
    if (o?.parent) o.prepend ? o.parent.insertBefore(el, o.parent.firstChild) : o.parent.appendChild(el);
    cb?.(el);
    return el;
  };
  NP.createSvg = function (this: Node, tag: string, o?: DomInfo | string, cb?: (el: SVGElement) => void) {
    const el = makeSvg(this.ownerDocument || document, tag, o, cb);
    if (!(typeof o === "object" && o?.parent)) (typeof o === "object" && o?.prepend) ? this.insertBefore(el, this.firstChild) : this.appendChild(el);
    return el;
  };
  NP.createDiv = function (this: Node, o?: DomInfo | string, cb?: (el: HTMLElement) => void) { return (this as unknown as { createEl: Function }).createEl("div", o, cb); };
  NP.createSpan = function (this: Node, o?: DomInfo | string, cb?: (el: HTMLElement) => void) { return (this as unknown as { createEl: Function }).createEl("span", o, cb); };
  NP.empty = function (this: Node) { while (this.firstChild) this.removeChild(this.firstChild); };
  NP.detach = function (this: Node) { this.parentNode?.removeChild(this); };
  NP.appendText = function (this: Node, t: string) { this.appendChild((this.ownerDocument || document).createTextNode(t)); };
  NP.setText = function (this: Node, t: string | DocumentFragment) { if (typeof t === "string") this.textContent = t; else { (this as unknown as { empty(): void }).empty(); this.appendChild(t); } };
  NP.instanceOf = function (this: Node, type: Function) { return this instanceof type; };
  NP.indexOf = function (this: Node, other: Node) { return Array.prototype.indexOf.call(this.childNodes, other); };
  Object.defineProperty(Node.prototype, "doc", { get() { return this.ownerDocument || document; }, configurable: true });
  Object.defineProperty(Node.prototype, "win", { get() { return (this.ownerDocument || document).defaultView || window; }, configurable: true });
  EP.addClass = function (this: Element, ...c: string[]) { this.classList.add(...c.flatMap((x) => x.split(" ").filter(Boolean))); };
  EP.addClasses = function (this: Element, c: string[]) { this.classList.add(...c); };
  EP.removeClass = function (this: Element, ...c: string[]) { this.classList.remove(...c.flatMap((x) => x.split(" ").filter(Boolean))); };
  EP.removeClasses = function (this: Element, c: string[]) { this.classList.remove(...c); };
  EP.toggleClass = function (this: Element, c: string | string[], on: boolean) { for (const x of Array.isArray(c) ? c : [c]) this.classList.toggle(x, on); };
  EP.hasClass = function (this: Element, c: string) { return this.classList.contains(c); };
  EP.setAttr = function (this: Element, k: string, v: string | number | boolean | null) { if (v === null || v === false) this.removeAttribute(k); else this.setAttribute(k, v === true ? "" : String(v)); };
  EP.setAttrs = function (this: Element, o: Record<string, string | number | boolean | null>) { for (const [k, v] of Object.entries(o)) (this as unknown as { setAttr: Function }).setAttr(k, v); };
  EP.getAttr = function (this: Element, k: string) { return this.getAttribute(k); };
  EP.find = function (this: Element, sel: string) { return this.querySelector(sel); };
  EP.findAll = function (this: Element, sel: string) { return Array.from(this.querySelectorAll(sel)); };
  EP.matchParent = function (this: Element, sel: string, last?: Element) { let e: Element | null = this; while (e && e !== last) { if (e.matches(sel)) return e; e = e.parentElement; } return null; };
  EP.getText = function (this: Element) { return this.textContent || ""; };
  EP.setCssStyles = function (this: HTMLElement, o: Record<string, string>) { Object.assign(this.style, o); };
  EP.setCssProps = function (this: HTMLElement, o: Record<string, string>) { for (const [k, v] of Object.entries(o)) this.style.setProperty(k, v); };
  EP.show = function (this: HTMLElement) { this.style.display = ""; };
  EP.hide = function (this: HTMLElement) { this.style.display = "none"; };
  EP.toggle = function (this: HTMLElement, on: boolean) { this.style.display = on ? "" : "none"; };
  EP.toggleVisibility = function (this: HTMLElement, on: boolean) { this.style.visibility = on ? "" : "hidden"; };
  EP.isShown = function (this: HTMLElement) { return !!this.offsetParent; };
  P.onClickEvent = function (this: HTMLElement, fn: (e: MouseEvent) => void, opts?: AddEventListenerOptions) { this.addEventListener("click", fn, opts); this.addEventListener("auxclick", fn, opts); };
  const AP = Array.prototype as unknown as Record<string, unknown>;
  if (!AP.contains) AP.contains = function (this: unknown[], x: unknown) { return this.includes(x); };
  if (!AP.remove) AP.remove = function (this: unknown[], x: unknown) { const i = this.indexOf(x); if (i >= 0) this.splice(i, 1); };
  if (!AP.first) AP.first = function (this: unknown[]) { return this[0]; };
  if (!AP.last) AP.last = function (this: unknown[]) { return this[this.length - 1]; };
  if (!AP.unique) AP.unique = function (this: unknown[]) { return [...new Set(this)]; };
  const W = window as unknown as Record<string, unknown>;
  W.activeDocument = document;
  W.activeWindow = window;
  W.createEl = (tag: string, o?: DomInfo | string, cb?: (el: HTMLElement) => void) => make(document, tag, o, cb);
  W.createDiv = (o?: DomInfo | string, cb?: (el: HTMLElement) => void) => make(document, "div", o, cb);
  W.createSpan = (o?: DomInfo | string, cb?: (el: HTMLElement) => void) => make(document, "span", o, cb);
  W.createSvg = (tag: string, o?: DomInfo | string, cb?: (el: SVGElement) => void) => makeSvg(document, tag, o, cb);
  W.createFragment = (cb?: (f: DocumentFragment) => void) => { const f = document.createDocumentFragment(); cb?.(f); return f; };
  W.sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  W.nextFrame = () => new Promise((r) => requestAnimationFrame(r));
  W.fish = (sel: string) => document.querySelector(sel);
  W.fishAll = (sel: string) => Array.from(document.querySelectorAll(sel));
}

// ---------- events / components ----------
class Events {
  private _h = new Map<string, Set<(...a: unknown[]) => unknown>>();
  on(name: string, cb: (...a: unknown[]) => unknown) {
    if (!this._h.has(name)) this._h.set(name, new Set());
    this._h.get(name)!.add(cb);
    return { e: this, name, fn: cb, off: () => this._h.get(name)?.delete(cb) };
  }
  off(name: string, cb: (...a: unknown[]) => unknown) { this._h.get(name)?.delete(cb); }
  offref(ref: { off(): void }) { ref.off(); }
  trigger(name: string, ...a: unknown[]) { for (const f of this._h.get(name) ?? []) f(...a); }
  tryTrigger(evt: { fn: Function }, args: unknown[]) { evt.fn(...args); }
}
export class Component {
  _loaded = false;
  _children: Component[] = [];
  _cleanups: (() => void)[] = [];
  load() {
    if (this._loaded) return;
    this._loaded = true;
    this.onload();
    for (const c of this._children) c.load();
  }
  onload(): void | Promise<void> {}
  unload() {
    if (!this._loaded) return;
    this._loaded = false;
    for (const c of this._children.splice(0)) c.unload();
    for (const f of this._cleanups.splice(0)) { try { f(); } catch (e) { console.warn(e); } }
    this.onunload();
  }
  onunload() {}
  addChild<T extends Component>(c: T): T { this._children.push(c); if (this._loaded) c.load(); return c; }
  removeChild<T extends Component>(c: T): T { const i = this._children.indexOf(c); if (i >= 0) this._children.splice(i, 1); c.unload(); return c; }
  register(fn: () => void) { this._cleanups.push(fn); }
  registerEvent(ref: { off?: () => void }) { this.register(() => ref.off?.()); }
  registerDomEvent(el: EventTarget, type: string, cb: EventListener, opts?: AddEventListenerOptions) { el.addEventListener(type, cb, opts); this.register(() => el.removeEventListener(type, cb, opts)); }
  registerInterval(id: number) { this.register(() => clearInterval(id)); return id; }
}
class MarkdownRenderChild extends Component { constructor(public containerEl: HTMLElement) { super(); } }
class MarkdownRenderer extends MarkdownRenderChild {
  static app: unknown;
  static render(_app: unknown, md: string, el: HTMLElement, _sourcePath: string, _component?: Component) { el.insertAdjacentHTML("beforeend", renderLite(md)); return Promise.resolve(); }
  static renderMarkdown(md: string, el: HTMLElement, sourcePath: string, component?: Component) { return MarkdownRenderer.render(null, md, el, sourcePath, component); }
}

// ---------- files ----------
class TAbstractFile { vault: unknown; name = ""; parent: TFolder | null = null; constructor(public path: string) { this.name = path.split("/").pop()!; } }
class TFile extends TAbstractFile {
  basename: string; extension: string; stat = { ctime: 0, mtime: 0, size: 0 };
  constructor(path: string) { super(path); this.extension = path.includes(".") ? path.split(".").pop()! : ""; this.basename = this.name.replace(/\.[^.]+$/, ""); }
}
class TFolder extends TAbstractFile { children: TAbstractFile[] = []; isRoot() { return this.path === "/"; } }

// ---------- misc API ----------
/** Obsidian's notices: a stack in the top right, click to dismiss, duration 0 stays until hidden.
    Messages can be fragments with buttons (an "Undo" in a saved notice). */
class Notice {
  noticeEl: HTMLElement; messageEl: HTMLElement; private timer = 0;
  constructor(msg: string | DocumentFragment, duration = 4500) {
    let box = document.querySelector<HTMLElement>("body > .notice-container");
    if (!box) { box = document.createElement("div"); box.className = "notice-container"; document.body.appendChild(box); }
    this.noticeEl = document.createElement("div"); this.noticeEl.className = "notice";
    this.messageEl = this.noticeEl.appendChild(document.createElement("div")); this.messageEl.className = "notice-message";
    this.setMessage(msg);
    this.noticeEl.addEventListener("click", () => this.hide());
    box.appendChild(this.noticeEl);
    if (duration) this.timer = window.setTimeout(() => this.hide(), duration);
  }
  get containerEl() { return this.noticeEl; }
  setMessage(msg: string | DocumentFragment) { this.messageEl.replaceChildren(msg); return this; }
  hide() { clearTimeout(this.timer); this.noticeEl.remove(); }
}
class Scope { keys: { mods: string[]; key: string | null; fn: (e: KeyboardEvent, ctx: unknown) => unknown }[] = []; constructor(public parent?: Scope) {}
  register(mods: string[] | null, key: string | null, fn: (e: KeyboardEvent, ctx: unknown) => unknown) { const h = { mods: mods ?? [], key, fn }; this.keys.push(h); return h; }
  unregister(h: unknown) { this.keys = this.keys.filter((k) => k !== h); } }
const isMac = /Mac|iPhone|iPad/.test(navigator.platform);
const Keymap = { isModEvent: (e: MouseEvent | KeyboardEvent) => (isMac ? e.metaKey : e.ctrlKey), isModifier: (e: KeyboardEvent, m: string) => ({ Mod: isMac ? e.metaKey : e.ctrlKey, Ctrl: e.ctrlKey, Meta: e.metaKey, Shift: e.shiftKey, Alt: e.altKey } as Record<string, boolean>)[m] };
function matches(e: KeyboardEvent, mods: string[], key: string | null) {
  if (key && e.key.toLowerCase() !== key.toLowerCase()) return false;
  const want = { Mod: false, Ctrl: false, Meta: false, Shift: false, Alt: false } as Record<string, boolean>;
  for (const m of mods) want[m] = true;
  const mod = isMac ? e.metaKey : e.ctrlKey;
  return mod === (want.Mod || (isMac ? want.Meta : want.Ctrl)) && e.shiftKey === want.Shift && e.altKey === want.Alt;
}
class SettingStub {
  constructor(public settingEl: HTMLElement = document.createElement("div")) {
    return new Proxy(this, { get: (t, p) => (p in t ? (t as Record<string | symbol, unknown>)[p] : (...a: unknown[]) => { const cb = a.find((x) => typeof x === "function") as Function | undefined; if (cb) cb(chain()); return t; }) });
  }
}
const chain = (): unknown => new Proxy(() => {}, { get: () => () => chain(), apply: () => chain() });
/** The keymap's scope stack (set up by createObsidian), so modals take the keys while open. */
let shimKeymap: { pushScope(s: Scope): void; popScope(s: Scope): void } | null = null;
class Modal {
  containerEl = document.createElement("div"); modalEl = document.createElement("div"); titleEl = document.createElement("div"); contentEl = document.createElement("div"); scope = new Scope();
  headerEl = document.createElement("div"); bgEl = document.createElement("div"); shouldRestoreSelection = false; private shown = false;
  constructor(public app: unknown) {
    this.containerEl.className = "modal-container mod-dim demo-modal";
    this.bgEl.className = "modal-bg";
    this.modalEl.className = "modal"; this.headerEl.className = "modal-header"; this.titleEl.className = "modal-title"; this.contentEl.className = "modal-content";
    const closeBtn = document.createElement("div");
    closeBtn.className = "modal-close-button";
    shimSetIcon?.(closeBtn, "x");
    closeBtn.addEventListener("click", () => this.close());
    this.headerEl.appendChild(this.titleEl);
    this.containerEl.append(this.bgEl, this.modalEl); this.modalEl.append(closeBtn, this.headerEl, this.contentEl);
    this.bgEl.addEventListener("click", () => this.close());
    this.containerEl.addEventListener("click", (e) => { if (e.target === this.containerEl) this.close(); });
    // Like Obsidian: Esc closes unless a handler the modal registered itself took the key first
    this.scope.register([], "Escape", () => { this.close(); return false; });
  }
  open() {
    if (this.shown) return;
    this.shown = true;
    // Obsidian's own Escape handler is the last resort: move it behind any the modal adds later
    const esc = this.scope.keys.shift(); if (esc) this.scope.keys.push(esc);
    document.body.appendChild(this.containerEl); shimKeymap?.pushScope(this.scope); this.onOpen();
  }
  close() { if (!this.shown) return; this.shown = false; shimKeymap?.popScope(this.scope); this.containerEl.remove(); this.onClose(); }
  setTitle(t: string) { this.titleEl.textContent = t; return this; }
  setContent(c: string | DocumentFragment) { this.contentEl.replaceChildren(c); return this; }
  onOpen() {} onClose() {}
}
class PluginSettingTab { containerEl = document.createElement("div"); constructor(public app: unknown, public plugin: unknown) {} display() {} hide() {} }
class FuzzySuggestModal extends Modal {
  inputEl = document.createElement("input"); resultContainerEl = document.createElement("div");
  setPlaceholder() {} setInstructions() {} getItems(): unknown[] { return []; } getItemText(i: unknown) { return String(i); } onChooseItem() {}
  open() { say("演示里没有这个弹窗", "This dialog isn't available in the demo"); }
}
class AbstractInputSuggest { constructor(public app: unknown, public inputEl: HTMLElement) {} setValue() {} close() {} open() {} onSelect() { return this; } limit = 100; }
// The few moment() calls plugins make: formatting "now" or a date
function momentLite(d?: Date | string | number) {
  const t = d === undefined ? new Date() : new Date(d);
  const p = (n: number) => String(n).padStart(2, "0");
  return {
    format: (f = "YYYY-MM-DDTHH:mm:ss") => f.replace(/YYYY|MM|DD|HH|mm|ss/g, (k) => ({ YYYY: String(t.getFullYear()), MM: p(t.getMonth() + 1), DD: p(t.getDate()), HH: p(t.getHours()), mm: p(t.getMinutes()), ss: p(t.getSeconds()) })[k]!),
    valueOf: () => t.getTime(), toDate: () => t, isValid: () => !isNaN(t.getTime()),
  };
}
momentLite.locale = () => "zh-cn";
function debounce<T extends (...a: unknown[]) => unknown>(fn: T, ms = 0, resetTimer = false) {
  let t: number | undefined; let last: unknown[] = [];
  const d = (...a: unknown[]) => { last = a; if (t !== undefined && !resetTimer) return d; clearTimeout(t); t = window.setTimeout(() => { t = undefined; fn(...last); }, ms); return d; };
  d.cancel = () => { clearTimeout(t); t = undefined; return d; };
  d.run = () => { if (t !== undefined) { clearTimeout(t); t = undefined; fn(...last); } };
  return d;
}

// ---------- menus / tooltips (Obsidian's DOM, styled by obsidian.css + the theme) ----------
let openMenus: Menu[] = [];
class MenuItem {
  dom: HTMLElement; iconEl: HTMLElement; titleEl: HTMLElement; submenu: Menu | null = null;
  private _click: ((e: MouseEvent | KeyboardEvent) => unknown) | null = null; disabled = false; section = "";
  constructor(public menu: Menu) {
    this.dom = createDiv({ cls: "menu-item tappable" });
    this.iconEl = this.dom.createDiv({ cls: "menu-item-icon" });
    this.titleEl = this.dom.createDiv({ cls: "menu-item-title" });
    this.dom.addEventListener("click", (e) => {
      if (this.disabled) return;
      if (this.submenu) { this.openSub(); return; }
      e.preventDefault();
      this.menu.hideAll();
      this._click?.(e);
    });
    this.dom.addEventListener("mouseenter", () => { this.menu.select(this); if (this.submenu) this.openSub(); else this.menu.closeSub(); });
  }
  setTitle(t: string | DocumentFragment) { this.titleEl.setText(t); return this; }
  setIcon(id: string | null) { this.iconEl.empty(); if (id) shimSetIcon(this.iconEl, id); return this; }
  setChecked(on: boolean | null) {
    this.dom.querySelector(".menu-item-icon.mod-checked")?.remove();
    this.dom.toggleClass("mod-checked", !!on);
    if (on) { const c = this.dom.createDiv({ cls: "menu-item-icon mod-checked" }); shimSetIcon(c, "check"); }
    return this;
  }
  setDisabled(on: boolean) { this.disabled = on; this.dom.toggleClass("is-disabled", on); return this; }
  setWarning(on: boolean) { this.dom.toggleClass("is-warning", on); return this; }
  setIsLabel(on: boolean) { this.dom.toggleClass("is-label", on); return this; }
  setSection(s: string) { this.section = s; return this; }
  setActive(on: boolean) { this.dom.toggleClass("is-active", on); return this; }
  onClick(fn: (e: MouseEvent | KeyboardEvent) => unknown) { this._click = fn; return this; }
  setSubmenu() {
    if (!this.submenu) {
      this.submenu = new Menu(); this.submenu.parent = this.menu;
      this.dom.addClass("has-submenu");
      const ch = this.dom.createDiv({ cls: "menu-item-icon mod-submenu" }); shimSetIcon(ch, "chevron-right");
    }
    return this.submenu;
  }
  openSub() {
    if (!this.submenu || this.menu.sub === this.submenu) return;
    this.menu.closeSub();
    this.menu.sub = this.submenu;
    const r = this.dom.getBoundingClientRect();
    this.submenu.showAtPosition({ x: r.right - 2, y: r.top - 6, left: r.left + 2 });
  }
}
class Menu extends Component {
  dom: HTMLElement; scrollEl: HTMLElement; items: (MenuItem | "sep")[] = []; parent: Menu | null = null; sub: Menu | null = null;
  private hideCbs: (() => void)[] = []; private shown = false; private selected: MenuItem | null = null;
  constructor() { super(); this.dom = createDiv({ cls: "menu" }); this.scrollEl = this.dom.createDiv({ cls: "menu-scroll" }); }
  addItem(cb: (item: MenuItem) => unknown) { const it = new MenuItem(this); this.items.push(it); cb(it); return this; }
  addSeparator() { this.items.push("sep"); return this; }
  setNoIcon() { this.dom.addClass("mod-no-icon"); return this; }
  setUseNativeMenu() { return this; }
  onHide(cb: () => void) { this.hideCbs.push(cb); }
  select(it: MenuItem | null) { this.selected?.dom.removeClass("selected"); this.selected = it; it?.dom.addClass("selected"); }
  closeSub() { this.sub?.hide(); this.sub = null; }
  private build() {
    this.scrollEl.empty();
    // Obsidian groups items by section and draws a separator between groups
    const groups: (MenuItem | "sep")[] = [];
    let lastSection: string | null = null;
    for (const it of this.items) {
      if (it === "sep") { if (groups.length && groups[groups.length - 1] !== "sep") groups.push("sep"); lastSection = null; continue; }
      if (lastSection !== null && it.section !== lastSection && groups[groups.length - 1] !== "sep") groups.push("sep");
      lastSection = it.section; groups.push(it);
    }
    while (groups[groups.length - 1] === "sep") groups.pop();
    let group: HTMLElement | null = null;
    for (const g of groups) {
      if (g === "sep") { this.scrollEl.appendChild(createDiv({ cls: "menu-separator" })); group = null; continue; }
      if (!group) group = this.scrollEl.createDiv({ cls: "menu-group" });
      group.appendChild(g.dom);
    }
  }
  showAtPosition(pos: { x: number; y: number; left?: number; width?: number; overlap?: boolean }) {
    if (!this.parent) for (const m of openMenus.splice(0)) m.hide();
    this.build();
    document.body.appendChild(this.dom);
    this.shown = true;
    openMenus.push(this);
    const w = this.dom.offsetWidth, h = this.dom.offsetHeight;
    let x = pos.x, y = pos.y;
    if (x + w > innerWidth - 4) x = Math.max(4, (pos.left ?? innerWidth) - w);
    if (y + h > innerHeight - 4) y = Math.max(4, innerHeight - h - 4);
    this.dom.style.left = x + "px"; this.dom.style.top = y + "px";
    if (!this.parent) setTimeout(() => {
      const away = (e: Event) => { if (!openMenus.some((m) => m.dom.contains(e.target as Node))) this.hideAll(); };
      const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); this.hideAll(); } };
      document.addEventListener("pointerdown", away, true); document.addEventListener("keydown", esc, true); window.addEventListener("blur", away as EventListener);
      this.register(() => { document.removeEventListener("pointerdown", away, true); document.removeEventListener("keydown", esc, true); window.removeEventListener("blur", away as EventListener); });
    });
    return this;
  }
  showAtMouseEvent(e: MouseEvent) { e.preventDefault?.(); return this.showAtPosition({ x: e.clientX, y: e.clientY }); }
  hideAll() { let m: Menu = this; while (m.parent) m = m.parent; m.hide(); }
  hide() {
    if (!this.shown) return this;
    this.shown = false;
    this.closeSub();
    this.dom.remove();
    openMenus = openMenus.filter((m) => m !== this);
    this.unload(); this._loaded = false;
    for (const cb of this.hideCbs) cb();
    return this;
  }
  close() { return this.hide(); }
}
let tipEl: HTMLElement | null = null; let tipTimer = 0;
function hideTip() { clearTimeout(tipTimer); tipEl?.remove(); tipEl = null; }
function showTip(el: HTMLElement) {
  const text = el.getAttribute("aria-label"); if (!text || !el.isConnected) return;
  hideTip();
  const place = el.dataset.tooltipPosition || "top";
  tipEl = createDiv({ cls: `tooltip mod-${place}`, text });
  tipEl.createDiv({ cls: "tooltip-arrow" });
  document.body.appendChild(tipEl);
  const r = el.getBoundingClientRect(), t = tipEl.getBoundingClientRect();
  let x = r.left + r.width / 2 - t.width / 2, y = r.top - t.height - 8;
  if (place === "bottom" || y < 4) { y = r.bottom + 8; tipEl.classList.replace(`mod-${place}`, "mod-bottom"); }
  if (place === "left") { x = r.left - t.width - 8; y = r.top + r.height / 2 - t.height / 2; }
  if (place === "right") { x = r.right + 8; y = r.top + r.height / 2 - t.height / 2; }
  tipEl.style.left = Math.max(4, Math.min(innerWidth - t.width - 4, x)) + "px"; tipEl.style.top = y + "px";
}
function setTooltip(el: HTMLElement, text: string, opts?: { placement?: string; delay?: number }) {
  if (text) el.setAttribute("aria-label", text); else el.removeAttribute("aria-label");
  if (opts?.placement) el.dataset.tooltipPosition = opts.placement;
  if (opts?.delay !== undefined) el.dataset.tooltipDelay = String(opts.delay);
}
// Obsidian shows a tooltip for any element with aria-label (after a short delay)
function installTooltips() {
  document.addEventListener("mouseover", (e) => {
    const el = (e.target as Element).closest?.<HTMLElement>("[aria-label]");
    if (!el || el.closest(".notebook-navigator, .demo-dock, .menu") || el.classList.contains("demo-btn")) return;
    if (!el.closest("[data-plugin-ui], .workspace-leaf-content:not([data-type=markdown])")) return;
    clearTimeout(tipTimer);
    tipTimer = window.setTimeout(() => showTip(el), Number(el.dataset.tooltipDelay ?? 300));
    el.addEventListener("mouseleave", hideTip, { once: true });
  });
  document.addEventListener("pointerdown", hideTip, true);
}
let shimSetIcon: (el: HTMLElement, id: string) => void = () => {};
/** A notice from the demo itself, in the demo's language. */
const say = (zh: string, en: string) => shimOptions?.notice(shimOptions.lang === "en" ? en : zh);

// Headings with their source position, like Obsidian's CachedMetadata (lines count from the top of
// the file; frontmatter and fenced code are skipped)
function headingsOf(src: string) {
  const out: { heading: string; level: number; position: { start: { line: number; col: number; offset: number }; end: { line: number; col: number; offset: number } } }[] = [];
  const lines = src.split("\n");
  let i = 0, offset = 0, fence: string | null = null;
  if (lines[0] === "---") { const end = lines.indexOf("---", 1); if (end > 0) { for (; i <= end; i++) offset += lines[i].length + 1; } }
  for (; i < lines.length; i++) {
    const line = lines[i];
    const f = line.match(/^\s*(```+|~~~+)/);
    if (f) { if (!fence) fence = f[1][0]; else if (f[1][0] === fence) fence = null; }
    else if (!fence) {
      const m = line.match(/^(#{1,6})[ \t]+(.+?)[ \t#]*$/);
      if (m) out.push({ heading: m[2].replace(/%%.*?%%/g, "").trim(), level: m[1].length, position: { start: { line: i, col: 0, offset }, end: { line: i, col: line.length, offset: offset + line.length } } });
    }
    offset += line.length + 1;
  }
  return out;
}

// ---------- frontmatter (the simple YAML notes use: scalars, [a, b] and "- item" lists) ----------
function fmScalar(v: string): unknown {
  v = v.trim();
  if (v === "") return null;
  if (/^\[.*\]$/.test(v)) return v.slice(1, -1).split(",").map((x) => fmScalar(x)).filter((x) => x !== null);
  if (v === "true" || v === "false") return v === "true";
  if (/^-?\d+(\.\d+)?$/.test(v)) return Number(v);
  if (/^(["']).*\1$/.test(v)) return v.slice(1, -1);
  return v;
}
export function parseFrontmatter(src: string): Record<string, unknown> {
  const m = src.match(/^---\n([\s\S]*?)\n---/);
  const out: Record<string, unknown> = {};
  if (!m) return out;
  let last: string | null = null;
  for (const line of m[1].split("\n")) {
    const kv = line.match(/^([^\s:#][^:]*):(?:\s+(.*))?$/);
    if (kv) { last = kv[1].trim(); out[last] = fmScalar(kv[2] ?? ""); continue; }
    const li = line.match(/^\s+-\s+(.*)$/);
    if (li && last) { if (!Array.isArray(out[last])) out[last] = []; (out[last] as unknown[]).push(fmScalar(li[1])); }
  }
  return out;
}
function fmValue(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(fmValue).join(", ")}]`;
  if (typeof v === "string") return /^[\w一-鿿][^:#\[\]{}]*$/.test(v) && v.trim() === v ? v : JSON.stringify(v);
  return String(v);
}
function writeFrontmatter(src: string, fm: Record<string, unknown>): string {
  const body = src.replace(/^---\n[\s\S]*?\n---\n?/, "");
  const keys = Object.keys(fm).filter((k) => fm[k] !== undefined);
  if (!keys.length) return body;
  return `---\n${keys.map((k) => `${k}:${fm[k] === null ? "" : " " + fmValue(fm[k])}`).join("\n")}\n---\n${body}`;
}

let shimOptions: ShimOptions | null = null;

export function createObsidian(opts: ShimOptions) {
  shimOptions = opts;
  installDomHelpers();
  installTooltips();
  const files = new Map<string, TFile>(opts.notes.map((n) => [n.path, new TFile(n.path)]));
  // Images: served from their URL until a plugin writes one (crop, annotate, paste); then from memory.
  // A blob URL ends in "#" so a "?v=…" a plugin appends for cache busting lands in the fragment.
  const assetUrl = new Map((opts.assets ?? []).map((a) => [a.path, a.url]));
  for (const a of opts.assets ?? []) files.set(a.path, new TFile(a.path));
  const blobs = new Map<string, string>();
  const encPath = (p: string) => "/demo/vault/" + p.split("/").map(encodeURIComponent).join("/");
  const resourceOf = (p: string) => blobs.get(p) ?? assetUrl.get(p) ?? encPath(p);
  const putBlob = (p: string, data: ArrayBuffer | Blob) => {
    const old = blobs.get(p);
    if (old) URL.revokeObjectURL(old.replace(/#.*$/, ""));
    const ext = p.split(".").pop()!.toLowerCase();
    const type = ({ svg: "image/svg+xml", jpg: "image/jpeg", jpeg: "image/jpeg" } as Record<string, string>)[ext] ?? `image/${ext}`;
    const blob = data instanceof Blob ? data : new Blob([data], { type });
    blobs.set(p, URL.createObjectURL(blob) + "#");
    const f = files.get(p); if (f) { f.stat = { ctime: f.stat.ctime || Date.now(), mtime: Date.now(), size: blob.size }; }
  };
  const readBlob = (p: string) => fetch(resourceOf(p)).then((r) => r.arrayBuffer());
  /** Files plugins keep for themselves (settings caches, backups) under .obsidian: memory only */
  const mem = new Map<string, string | ArrayBuffer>();
  const IMAGE_FILE = /\.(png|jpe?g|gif|webp|svg|bmp|avif)$/i;
  const source = new Map(opts.notes.map((n) => [n.path, n.src]));
  const postProcessors: { fn: (el: HTMLElement, ctx: unknown) => unknown; order: number }[] = [];
  const codeBlocks = new Map<string, (src: string, el: HTMLElement, ctx: unknown) => unknown>();
  const views = new Map<string, (leaf: unknown) => unknown>();
  const commands: Record<string, unknown> = {};
  const scopes: Scope[] = [];
  const editorExtensions: { plugin: string; ext: unknown }[] = [];

  const iconFor = (id: string) => opts.icons[id.replace(/^lucide-/, "")] ?? null;
  const shimIcon = (id: string) => iconFor(id) ?? "";
  shimSetIcon = (el: HTMLElement, id: string) => { el.replaceChildren(); const svg = iconFor(id); if (svg) el.insertAdjacentHTML("beforeend", svg); };
  const leaves: WorkspaceLeaf[] = [];
  let activeLeaf: WorkspaceLeaf | null = null;
  const workspace = Object.assign(new Events(), {
    layoutReady: true,
    containerEl: document.querySelector(".workspace") ?? document.body,
    onLayoutReady: (cb: () => void) => setTimeout(cb, 0),
    iterateAllLeaves: (cb: (l: WorkspaceLeaf) => unknown) => { for (const l of [...leaves]) cb(l); },
    iterateRootLeaves: (cb: (l: WorkspaceLeaf) => unknown) => { for (const l of [...leaves]) cb(l); },
    getLeavesOfType: (type: string) => leaves.filter((l) => l.view?.getViewType() === type),
    getActiveViewOfType: (cls: Function) => (activeLeaf?.view instanceof cls ? activeLeaf.view : null),
    getActiveFile: () => (activeLeaf?.view as { file?: TFile } | undefined)?.file ?? null,
    getMostRecentLeaf: () => activeLeaf,
    setActiveLeaf: (l: WorkspaceLeaf) => { if (activeLeaf !== l) { activeLeaf = l; workspace.trigger("active-leaf-change", l); } },
    getLeaf: () => activeLeaf ?? leaves[0] ?? null,
    getLeafById: () => null,
    revealLeaf: () => Promise.resolve(),
    updateOptions: () => {}, requestSaveLayout: () => {},
    openLinkText: (link: string, sourcePath: string) => {
      const f = metadataCache.getFirstLinkpathDest(link.split("#")[0], sourcePath);
      if (f) opts.openPath?.(f.path); else say("演示里没有这篇笔记", "This note isn't in the demo");
      return Promise.resolve();
    },
  });
  Object.defineProperty(workspace, "activeLeaf", { get: () => activeLeaf });
  const vault = Object.assign(new Events(), {
    getAbstractFileByPath: (p: string) => files.get(p) ?? null,
    getFileByPath: (p: string) => files.get(p) ?? null,
    getFiles: () => [...files.values()],
    getMarkdownFiles: () => [...files.values()].filter((f) => f.extension === "md"),
    cachedRead: (f: TFile) => Promise.resolve(source.get(f.path) ?? ""),
    read: (f: TFile) => Promise.resolve(source.get(f.path) ?? ""),
    modify: (f: TFile, data: string) => { writeSource(f, data); return Promise.resolve(); },
    process: (f: TFile, fn: (d: string) => string) => { const next = fn(source.get(f.path) ?? ""); writeSource(f, next); return Promise.resolve(next); },
    getResourcePath: (f: TFile) => resourceOf(f.path),
    getConfig: () => undefined,
    configDir: ".obsidian",
    adapter: {
      exists: (p: string) => Promise.resolve(source.has(p) || files.has(p) || mem.has(p)),
      read: (p: string) => Promise.resolve(source.get(p) ?? (typeof mem.get(p) === "string" ? (mem.get(p) as string) : "")),
      write: (p: string, d: string) => { if (source.has(p)) source.set(p, d); else mem.set(p, d); return Promise.resolve(); },
      writeBinary: (p: string, d: ArrayBuffer) => { mem.set(p, d); return Promise.resolve(); },
      readBinary: (p: string) => { const m = mem.get(p); return m instanceof ArrayBuffer ? Promise.resolve(m) : readBlob(p); },
      remove: (p: string) => { mem.delete(p); return Promise.resolve(); },
      rmdir: (p: string) => { for (const k of [...mem.keys()]) if (k.startsWith(p + "/")) mem.delete(k); return Promise.resolve(); },
      mkdir: () => Promise.resolve(),
      list: (dir: string) => {
        const under = [...mem.keys()].filter((k) => k.startsWith(dir + "/"));
        const filesIn = under.filter((k) => !k.slice(dir.length + 1).includes("/"));
        const folders = [...new Set(under.filter((k) => k.slice(dir.length + 1).includes("/")).map((k) => dir + "/" + k.slice(dir.length + 1).split("/")[0]))];
        return Promise.resolve({ files: filesIn, folders });
      },
      stat: (p: string) => Promise.resolve(source.has(p) ? { type: "file", ctime: 0, mtime: 0, size: (source.get(p) ?? "").length } : files.has(p) ? { type: "file", ...files.get(p)!.stat } : mem.has(p) ? { type: "file", ctime: 0, mtime: 0, size: 0 } : null),
      getResourcePath: (p: string) => { const m = mem.get(p); return m instanceof ArrayBuffer ? URL.createObjectURL(new Blob([m])) + "#" : resourceOf(p); },
    },
    create: (p: string, d: string) => { const f = new TFile(p); files.set(p, f); source.set(p, d); fmOf.set(p, parseFrontmatter(d)); vault.trigger("create", f); return Promise.resolve(f); },
    createBinary: (p: string, d: ArrayBuffer) => {
      if (files.has(p)) return Promise.reject(new Error("File already exists."));
      const f = new TFile(p); files.set(p, f); putBlob(p, d); f.stat.ctime = Date.now();
      opts.onAssetsChange?.(); vault.trigger("create", f); return Promise.resolve(f);
    },
    modifyBinary: (f: TFile, d: ArrayBuffer) => { putBlob(f.path, d); opts.onAssetsChange?.(); vault.trigger("modify", f); return Promise.resolve(); },
    createFolder: () => Promise.resolve(),
    readBinary: (f: TFile) => readBlob(f.path),
    delete: (f: TFile) => removeFile(f),
    trash: (f: TFile) => removeFile(f),
    rename: (f: TFile, to: string) => {
      if (!IMAGE_FILE.test(f.path)) { say("演示里不能重命名笔记", "Renaming notes isn't available in the demo"); return Promise.reject(new Error("demo")); }
      const old = f.path; const b = blobs.get(old); const u = assetUrl.get(old);
      files.delete(old); blobs.delete(old); assetUrl.delete(old);
      Object.assign(f, new TFile(to)); files.set(to, f);
      if (b) blobs.set(to, b); else if (u) assetUrl.set(to, u);
      opts.onAssetsChange?.(); vault.trigger("rename", f, old); return Promise.resolve();
    },
  });
  function removeFile(f: TFile) {
    if (!IMAGE_FILE.test(f.path)) { say("演示里不能删除笔记", "Notes can't be deleted in the demo"); return Promise.reject(new Error("demo")); }
    files.delete(f.path); blobs.delete(f.path); assetUrl.delete(f.path);
    opts.onAssetsChange?.(); vault.trigger("delete", f); return Promise.resolve();
  }
  /** Image path for a link target written in a note (name, or path from the vault root) */
  const imageFor = (link: string) => {
    const t = decodeURIComponent(link.split("#")[0].split("|")[0]).replace(/^\.?\//, "");
    if (!IMAGE_FILE.test(t)) return null;
    if (files.has(t)) return files.get(t)!;
    const name = t.split("/").pop()!;
    for (const [p, f] of files) if (p === name || p.endsWith("/" + name)) return f;
    return null;
  };
  const metadataCache = Object.assign(new Events(), {
    fileToLinktext: (f: TFile) => f.basename,
    getFirstLinkpathDest: (link: string) => {
      const img = imageFor(link); if (img) return img;
      const id = opts.resolve(link); const n = opts.notes.find((x) => x.id === id); return n ? files.get(n.path) ?? null : null;
    },
    getFileCache: (f: TFile) => cacheOf(f?.path), getCache: (p: string) => cacheOf(p),
    getFirstLinkpathDestOrNull: () => null,
    getTags: () => { const out: Record<string, number> = {}; for (const s of source.values()) for (const m of s.matchAll(/(?:^|\s)#([\p{L}\p{N}_\-/]+)/gu)) out["#" + m[1]] = (out["#" + m[1]] || 0) + 1; return out; },
    resolvedLinks: {}, unresolvedLinks: {},
  });
  // Like Obsidian's metadata cache: derived from the note text, refreshed whenever it changes
  const fmOf = new Map(opts.notes.map((n) => [n.path, n.frontmatter ?? parseFrontmatter(n.src)]));
  function cacheOf(p?: string) {
    if (!p || !files.has(p)) return null;
    const src = source.get(p) ?? "";
    return { frontmatter: fmOf.get(p), headings: headingsOf(src) };
  }
  /** Every write to a note goes through here: text, metadata, then the events Obsidian fires. */
  function writeSource(f: TFile, data: string) {
    const before = source.get(f.path) ?? "";
    source.set(f.path, data);
    const fmText = (t: string) => t.match(/^---\n[\s\S]*?\n---/)?.[0] ?? "";
    if (fmText(before) !== fmText(data)) fmOf.set(f.path, parseFrontmatter(data));
    opts.onFileChange(f.path, data, fmOf.get(f.path) ?? {});
    vault.trigger("modify", f);
    metadataCache.trigger("changed", f, data, cacheOf(f.path));
  }
  const pageStore = new Map<string, unknown>();
  let katexLib: typeof import("katex").default | null = null;
  const mathReady = import("katex").then((m) => { katexLib = m.default; }).catch(() => undefined);
  const rootScope = new Scope();
  const keymap = { pushScope: (s: Scope) => { scopes.push(s); }, popScope: (s: Scope) => { const i = scopes.lastIndexOf(s); if (i >= 0) scopes.splice(i, 1); } };
  shimKeymap = keymap;
  const app = {
    vault, workspace, metadataCache,
    scope: rootScope,
    keymap,
    commands: { commands, executeCommandById: (id: string) => { const c = commands[id] as { callback?: () => void } | undefined; c?.callback?.(); return !!c; } },
    // per page load, like the notes themselves: a reload starts the demo fresh
    loadLocalStorage: (k: string) => pageStore.get(k) ?? null,
    saveLocalStorage: (k: string, v: unknown) => { if (v === null || v === undefined) pageStore.delete(k); else pageStore.set(k, v); },
    isMobile: false,
    fileManager: {
      processFrontMatter: (f: TFile, fn: (fm: Record<string, unknown>) => void) => {
        const src = source.get(f.path) ?? "";
        const fm = parseFrontmatter(src); fn(fm);
        writeSource(f, writeFrontmatter(src, fm));
        return Promise.resolve();
      },
      renameFile: () => { say("演示里不能重命名笔记", "Renaming notes isn't available in the demo"); return Promise.reject(new Error("demo")); },
      // Obsidian's default: next to the note; " 1", " 2" … when the name is taken
      getAvailablePathForAttachment: (name: string, sourcePath?: string) => {
        const dir = sourcePath?.includes("/") ? sourcePath.slice(0, sourcePath.lastIndexOf("/") + 1) : "";
        const dot = name.lastIndexOf("."); const base = dot > 0 ? name.slice(0, dot) : name; const ext = dot > 0 ? name.slice(dot) : "";
        let p = dir + name;
        for (let i = 1; files.has(p); i++) p = `${dir}${base} ${i}${ext}`;
        return Promise.resolve(p);
      },
      getNewFileParentFolder: () => ({ path: "" }),
      generateMarkdownLink: (f: TFile) => `[[${f.extension === "md" ? f.basename : f.name}]]`,
      trashFile: (f: TFile) => removeFile(f),
    },
    dragManager: { draggable: null },
    internalPlugins: { getPluginById: () => null, getEnabledPluginById: () => null },
    plugins: { plugins: {}, getPlugin: () => null, enabledPlugins: new Set() },
    setting: { open: () => {}, openTabById: () => {} },
    getTheme: () => (document.body.classList.contains("theme-dark") ? "obsidian" : "moonstone"),
    vault_config: {},
  };

  // ---------- leaves and views ----------
  const VIEW_HEADER = (title: string) => `<div class="view-header"><div class="view-header-left"><div class="view-header-nav-buttons">` +
    `<button class="clickable-icon" aria-label="返回" data-action="back">${shimIcon("arrow-left")}</button>` +
    `<button class="clickable-icon" aria-label="前进" data-action="forward">${shimIcon("arrow-right")}</button></div></div>` +
    `<div class="view-header-title-container"><div class="view-header-title-parent"></div><div class="view-header-title">${title}</div></div>` +
    `<div class="view-actions"><button class="clickable-icon view-action mod-keep" aria-label="更多选项" data-pane-menu>${shimIcon("more-horizontal")}</button></div></div>`;
  class View extends Component {
    app = app; containerEl: HTMLElement; contentEl: HTMLElement; headerEl: HTMLElement; titleEl: HTMLElement; titleParentEl: HTMLElement; actionsEl: HTMLElement;
    navigation = true; icon = "file"; scope: Scope | null = null; leaf: WorkspaceLeaf;
    constructor(leaf: WorkspaceLeaf) {
      super(); this.leaf = leaf;
      this.containerEl = createDiv({ cls: "workspace-leaf-content" });
      this.containerEl.innerHTML = VIEW_HEADER("") + `<div class="view-content"></div>`;
      this.headerEl = this.containerEl.querySelector(".view-header")!;
      this.titleEl = this.containerEl.querySelector(".view-header-title")!;
      this.titleParentEl = this.containerEl.querySelector(".view-header-title-parent")!;
      this.actionsEl = this.containerEl.querySelector(".view-actions")!;
      this.contentEl = this.containerEl.querySelector(".view-content")!;
      this.actionsEl.querySelector("[data-pane-menu]")!.addEventListener("click", (e) => {
        const m = new Menu();
        const file = (this as unknown as { file?: TFile }).file;
        if (file) opts.paneMenu?.(m, file.path);
        this.onPaneMenu(m, "more-options");
        m.showAtMouseEvent(e as MouseEvent);
      });
    }
    getViewType() { return ""; }
    getDisplayText() { return ""; }
    getIcon() { return this.icon; }
    getState() { return {}; }
    setState(_s: unknown, _r?: unknown) { return Promise.resolve(); }
    getEphemeralState() { return {}; }
    setEphemeralState() {}
    onOpen(): Promise<void> | void {}
    onClose(): Promise<void> | void {}
    onResize() {}
    onPaneMenu(menu: Menu, _source: string) { void menu; }
    addAction(iconId: string, title: string, cb: (e: MouseEvent) => unknown) {
      const b = createEl("button", { cls: "clickable-icon view-action", attr: { "aria-label": title } });
      shimSetIcon(b, iconId);
      b.addEventListener("click", (e) => cb(e));
      this.actionsEl.prepend(b);
      return b;
    }
    updateHeader() {
      const file = (this as unknown as { file?: TFile }).file;
      this.titleEl.textContent = this.getDisplayText();
      const parts = file?.path.includes("/") ? file.path.split("/").slice(0, -1) : [];
      this.titleParentEl.innerHTML = parts.map((x) => `<span class="view-header-breadcrumb">${x}</span><span class="view-header-breadcrumb-separator">/</span>`).join("");
    }
  }
  class ItemView extends View {}
  class FileView extends ItemView {
    file: TFile | null = null; allowNoFile = false;
    getDisplayText() { return this.file?.basename ?? ""; }
    getState() { return { file: this.file?.path ?? null }; }
    async setState(st: { file?: string }, r?: unknown) { const f = st?.file ? files.get(st.file) ?? null : null; if (f && f !== this.file) await this.loadFile(f); void r; }
    async loadFile(f: TFile | null) {
      if (this.file) await this.onUnloadFile(this.file);
      this.file = f;
      if (f) await this.onLoadFile(f);
      this.updateHeader();
    }
    onLoadFile(_f: TFile): Promise<void> | void {}
    onUnloadFile(_f: TFile): Promise<void> | void {}
    onRename(_f: TFile): Promise<void> | void {}
    canAcceptExtension(ext: string) { return ext === "md"; }
    async onClose() { await this.loadFile(null); }
  }
  class TextFileView extends FileView {
    data = ""; lastSavedData: string | null = null; requestSave: ReturnType<typeof debounce>;
    constructor(leaf: WorkspaceLeaf) { super(leaf); this.requestSave = debounce(() => void this.save(), 1000, true); }
    async onLoadFile(f: TFile) { this.data = source.get(f.path) ?? ""; this.setViewData(this.data, true); }
    // Obsidian reloads a text view when its file changes underneath it (not for its own saves)
    onload() {
      this.registerEvent(vault.on("modify", (f: unknown) => {
        const file = f as TFile;
        if (file !== this.file) return;
        const d = source.get(file.path) ?? "";
        if (d === this.lastSavedData || d === this.data) return;
        this.data = d; this.setViewData(d, false);
      }));
    }
    async onUnloadFile(_f: TFile) { this.requestSave.cancel(); await this.save(true); }
    async save(clear?: boolean) {
      const f = this.file; if (!f) return;
      const data = this.getViewData();
      if (data === source.get(f.path)) { this.lastSavedData = null; if (clear) this.clear(); return; }
      this.lastSavedData = data;
      writeSource(f, data);
      await Promise.resolve();
      if (clear) this.clear();
    }
    getViewData() { return this.data; }
    setViewData(_d: string, _clear: boolean) {}
    clear() {}
  }
  const mdContainer = document.querySelector<HTMLElement>('.mod-root .workspace-leaf-content[data-type="markdown"]');
  class MarkdownViewShim extends TextFileView {
    constructor(leaf: WorkspaceLeaf) {
      super(leaf);
      if (mdContainer && leaf.mounted) {
        this.containerEl = mdContainer;
        this.contentEl = mdContainer.querySelector(".view-content") ?? this.contentEl;
        this.headerEl = mdContainer.querySelector(".view-header") ?? this.headerEl;
        this.actionsEl = mdContainer.querySelector(".view-actions") ?? this.actionsEl;
      }
    }
    getViewType() { return "markdown"; }
    updateHeader() {}
    get editor() { return liveEditor ?? this.readingEditor; }
    // Plugins read the note through view.editor; the demo shows the reading view, so the editor's
    // CodeMirror geometry maps lines onto the rendered sections (data-line-start / -end).
    readingEditor = (() => {
      const text = () => source.get(this.file?.path ?? "") ?? "";
      const doc = () => cmState.Text.of(text().split("\n"));
      const scroller = () => document.querySelector<HTMLElement>("#preview")!;
      const sizer = () => document.querySelector<HTMLElement>("#sizer")!;
      const blockOf = (line: number) => {
        const secs = [...sizer().querySelectorAll<HTMLElement>(":scope > [data-line-start]")];
        const el = secs.filter((e) => Number(e.dataset.lineStart) <= line).pop() ?? secs[0];
        if (!el) return { top: 0, height: 0, from: 0 };
        const r = el.getBoundingClientRect();
        return { top: r.top - sizer().getBoundingClientRect().top, height: r.height, from: 0 };
      };
      let cursor = { line: 0, ch: 0 };
      const cm = {
        get dom() { return scroller(); }, get scrollDOM() { return scroller(); }, get contentDOM() { return sizer(); },
        get state() { return { doc: doc() }; },
        get documentTop() { return sizer().getBoundingClientRect().top; },
        lineBlockAt: (pos: number) => blockOf(doc().lineAt(pos).number - 1),
        lineBlockAtHeight: () => ({ top: 0, height: 0, from: 0 }),
        coordsAtPos: () => null, dispatch: () => {}, focus: () => {}, hasFocus: false,
      };
      return {
        cm,
        getValue: text, getLine: (n: number) => (n + 1 <= doc().lines ? doc().line(n + 1).text : ""), lineCount: () => doc().lines,
        lastLine: () => doc().lines - 1,
        getCursor: () => cursor, setCursor: (p: { line: number; ch: number }) => { cursor = p; },
        getSelection: () => "", setSelection: () => {}, listSelections: () => [], somethingSelected: () => false,
        hasFocus: () => false, focus: () => {}, blur: () => {}, scrollIntoView: () => {}, refresh: () => {},
        posToOffset: (p: { line: number; ch: number }) => doc().line(Math.min(p.line + 1, doc().lines)).from + p.ch,
        offsetToPos: (o: number) => { const l = doc().lineAt(o); return { line: l.number - 1, ch: o - l.from }; },
        replaceRange: () => {}, setValue: () => {}, transaction: () => {},
      };
    })();
    getMode() { return liveEditor ? "source" : "preview"; }
    // Reading view scroll in source lines, through the sections' data-line-start / -end
    previewMode = {
      rerender: () => {},
      containerEl: document.querySelector<HTMLElement>(".markdown-reading-view"),
      getScroll: () => {
        const sc = document.querySelector<HTMLElement>("#preview"); if (!sc) return 0;
        const top = sc.getBoundingClientRect().top;
        let first = true;
        for (const el of document.querySelectorAll<HTMLElement>("#sizer > [data-line-start]")) {
          const r = el.getBoundingClientRect();
          // the top of the file (frontmatter, title) is still in view: line 0, as in Obsidian
          if (first && r.top > top + 1) return 0;
          first = false;
          if (r.bottom > top + 1) {
            const a = Number(el.dataset.lineStart), b = Number(el.dataset.lineEnd);
            return a + Math.max(0, Math.min(1, (top - r.top) / Math.max(1, r.height))) * (b - a + 1);
          }
        }
        return 0;
      },
      applyScroll: (line: number) => {
        const sc = document.querySelector<HTMLElement>("#preview"); if (!sc) return;
        const secs = [...document.querySelectorAll<HTMLElement>("#sizer > [data-line-start]")];
        const el = secs.filter((e) => Number(e.dataset.lineStart) <= line).pop();
        sc.scrollTop = el ? el.getBoundingClientRect().top - sc.getBoundingClientRect().top + sc.scrollTop : 0;
      },
    };
    get currentMode() { return liveEditor ? { getScroll: () => 0, applyScroll: () => {} } : this.previewMode; }
  }
  class WorkspaceLeaf extends Events {
    /** false for leaves the demo has no room for (splits, new windows): their views stay off-page */
    constructor(public mounted = true) { super(); }
    app = app; view: View | null = null; containerEl = document.createElement("div"); parent = null; tabHeaderEl = document.createElement("div"); tabHeaderInnerTitleEl = document.createElement("div");
    working = false; pinned = false;
    getViewState() { return { type: this.view?.getViewType() ?? "empty", state: this.view?.getState() ?? {} }; }
    async setViewState(vs: { type: string; state?: { file?: string; mode?: string }; active?: boolean }, eState?: unknown) {
      const factory = views.get(vs.type);
      const path = vs.state?.file;
      if (factory) {
        if (this.view?.getViewType() !== vs.type) {
          await this.closeView();
          const v = factory(this) as View;
          v.containerEl.dataset.type = vs.type;
          this.view = v;
          if (this.mounted) opts.mountView?.(v.containerEl);
          v.load();
          await v.onOpen();
        }
        await this.view!.setState(vs.state ?? {}, { history: false });
        this.view!.updateHeader();
        if (path && this.mounted) opts.fileOpened?.(path);
      } else {
        // Built-in Markdown view: the demo's own reading view
        if (!(this.view instanceof MarkdownViewShim)) { await this.closeView(); this.view = new MarkdownViewShim(this); }
        (this.view as MarkdownViewShim).file = path ? files.get(path) ?? null : null;
        if (this.mounted) { opts.mountView?.(null); if (path) opts.showMarkdown?.(path); }
      }
      void eState;
      if (!this.mounted) return;
      if (vs.active !== false) workspace.setActiveLeaf(this);
      workspace.trigger("file-open", (this.view as FileView | null)?.file ?? null);
      workspace.trigger("layout-change");
    }
    private async closeView() {
      const v = this.view; if (!v) return;
      this.view = null;
      if (!(v instanceof MarkdownViewShim)) { await v.onClose(); v.unload(); v.containerEl.remove(); }
    }
    openFile(f: TFile, st?: { active?: boolean }) { return this.setViewState({ type: "markdown", state: { file: f.path }, active: st?.active }); }
    getDisplayText() { return this.view?.getDisplayText() ?? ""; }
    getIcon() { return this.view?.getIcon() ?? "file"; }
    setPinned(p: boolean) { this.pinned = p; }
    togglePinned() { this.pinned = !this.pinned; }
    setGroup() {} setGroupMember() {} updateHeader() { this.view?.updateHeader(); }
    detach() {}
    isDeferred = false; loadIfDeferred() { return Promise.resolve(); }
    getRoot() { return workspace; } getContainer() { return workspace; }
  }
  let liveEditor: ReturnType<typeof editorFor> | null = null;
  /** The live preview editor now open on the main leaf's note (null: back to the reading view). */
  function setLiveEditor(cm: cmView.EditorView | null) { liveEditor = cm ? editorFor(cm) : null; return liveEditor; }
  const mainLeaf = new WorkspaceLeaf();
  mainLeaf.containerEl = (mdContainer?.closest(".workspace-leaf") as HTMLDivElement) ?? mainLeaf.containerEl;
  mainLeaf.view = new MarkdownViewShim(mainLeaf);
  leaves.push(mainLeaf); activeLeaf = mainLeaf;
  (workspace as Record<string, unknown>).getLeaf = (where?: unknown) => {
    if (where === "split" || where === "window") { say("在线体验只有一个窗格，分屏请在 Obsidian 里试", "The demo has a single pane; try split view in Obsidian"); return new WorkspaceLeaf(false); }
    return mainLeaf;
  };
  (workspace as Record<string, unknown>).rootSplit = { containerEl: workspace.containerEl };
  /** Open a note in the main leaf the way Obsidian does (plugins may redirect it to their view). */
  function openFile(path: string) { const f = files.get(path); return f ? mainLeaf.setViewState({ type: "markdown", state: { file: path }, active: true }) : Promise.resolve(); }

  // Keyboard scopes: the top one sees keys first, like Obsidian's keymap
  document.addEventListener("keydown", (e) => {
    const top = scopes[scopes.length - 1];
    if (!top) return;
    for (const h of top.keys) {
      if (matches(e, h.mods, h.key) && h.fn(e, { modifiers: "", key: e.key }) === false) { e.preventDefault(); e.stopPropagation(); return; }
    }
  }, true);

  class Plugin extends Component {
    manifest: Record<string, unknown>; app = app;
    constructor(_app: unknown, manifest: Record<string, unknown>) { super(); this.manifest = manifest; }
    loadData() { return Promise.resolve(opts.pluginData?.[this.manifest.id as string] ?? null); }
    saveData() { return Promise.resolve(); }
    registerEditorExtension(ext: unknown) { editorExtensions.push({ plugin: this.manifest.id as string, ext }); }
    registerMarkdownPostProcessor(fn: (el: HTMLElement, ctx: unknown) => unknown, order = 0) { postProcessors.push({ fn, order }); postProcessors.sort((a, b) => a.order - b.order); return fn; }
    registerMarkdownCodeBlockProcessor(lang: string, fn: (src: string, el: HTMLElement, ctx: unknown) => unknown) { codeBlocks.set(lang, fn); }
    registerView(type: string, factory: (leaf: unknown) => unknown) { views.set(type, factory); }
    registerExtensions() {} registerHoverLinkSource() {} registerObsidianProtocolHandler() {}
    addSettingTab() {} addRibbonIcon() { return document.createElement("div"); } addStatusBarItem() { return document.createElement("div"); }
    addCommand(c: { id: string }) { commands[`${this.manifest.id}:${c.id}`] = c; return c; }
  }

  const module = {
    Plugin, Component, MarkdownRenderChild, MarkdownRenderer, PluginSettingTab, Setting: SettingStub, Modal, Notice, Scope, Keymap,
    TFile, TFolder, TAbstractFile, Events, Platform: { isDesktop: true, isMobile: false, isDesktopApp: false, isMobileApp: false, isMacOS: isMac, isWin: !isMac, isIosApp: false, isAndroidApp: false, isPhone: false, isTablet: false },
    setIcon: (el: HTMLElement, id: string) => shimSetIcon(el, id), setTooltip, Menu, MenuItem,
    View, ItemView, FileView, TextFileView, WorkspaceLeaf, MarkdownView: MarkdownViewShim,
    FuzzySuggestModal, SuggestModal: FuzzySuggestModal, AbstractInputSuggest,
    moment: momentLite, requestUrl: (r: string | { url: string }) => fetch(typeof r === "string" ? r : r.url).then(async (x) => { const text = await x.text(); return { status: x.status, text, get json() { return JSON.parse(text); }, arrayBuffer: new TextEncoder().encode(text).buffer }; }),
    parseLinktext: (l: string) => { const i = l.indexOf("#"); return i < 0 ? { path: l, subpath: "" } : { path: l.slice(0, i), subpath: l.slice(i) }; },
    loadPrism: () => Promise.resolve((window as unknown as { Prism?: unknown }).Prism ?? { highlight: (c: string) => c.replace(/[&<>]/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[m]!), languages: {} }),
    // Obsidian typesets with MathJax; the demo uses KaTeX (its CSS is already on the page), loaded once
    loadMathJax: () => mathReady, finishRenderMath: () => Promise.resolve(),
    renderMath: (src: string, display: boolean) => {
      const el = createEl(display ? "div" : "span", { cls: `math ${display ? "math-block" : "math-inline"} is-loaded` });
      if (katexLib) el.innerHTML = katexLib.renderToString(src, { throwOnError: false, displayMode: display });
      else el.textContent = src;
      return el;
    },
    htmlToMarkdown: (h: string) => h, stringifyYaml: (o: unknown) => JSON.stringify(o), parseYaml: (y: string) => { try { return JSON.parse(y); } catch { return {}; } },
    Vault: Object, App: Object, Workspace: Object, MetadataCache: Object, Editor: Object, FileManager: Object,
    getIcon: (id: string) => { const svg = iconFor(id); if (!svg) return null; const t = document.createElement("template"); t.innerHTML = svg; return t.content.firstElementChild; },
    getIconIds: () => Object.keys(opts.icons),
    addIcon: (id: string, svg: string) => { opts.icons[id] = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" fill="currentColor" class="svg-icon ${id}">${svg}</svg>`; },
    getLanguage: () => opts.lang,
    editorLivePreviewField: cmState.StateField.define({ create: () => false, update: (v: boolean) => v }),
    editorInfoField: cmState.StateField.define({ create: () => null, update: (v: unknown) => v }),
    editorEditorField: cmState.StateField.define({ create: () => null, update: (v: unknown) => v }),
    editorViewField: cmState.StateField.define({ create: () => null, update: (v: unknown) => v }),
    debounce, normalizePath: (p: string) => p.replace(/\\/g, "/").replace(/\/+/g, "/").replace(/^\/|\/$/g, ""),
    sanitizeHTMLToDom: (html: string) => { const t = document.createElement("template"); t.innerHTML = html; return t.content; },
    requireApiVersion: () => true, apiVersion: "1.12.0",
  };
  const requireFn = (name: string) => {
    switch (name) {
      case "obsidian": return module;
      case "@codemirror/state": return cmState;
      case "@codemirror/view": return cmView;
      case "@codemirror/commands": return cmCommands;
      case "@codemirror/language": return cmLanguage;
      default: return {};
    }
  };

  /** Load a plugin release (main.js + styles.css) exactly as Obsidian would. */
  async function loadPlugin(p: { id: string; main: string; css?: string; manifest: Record<string, unknown> }) {
    if (p.css) {
      const link = document.createElement("link");
      link.rel = "stylesheet"; link.href = p.css; link.dataset.plugin = p.id;
      // Obsidian loads plugin styles before the theme, so the theme can restyle them
      const theme = document.querySelector('link[data-theme-css]');
      theme ? theme.before(link) : document.head.appendChild(link);
    }
    const code = await (await fetch(p.main)).text();
    const mod = { exports: {} as Record<string, unknown> };
    new Function("module", "exports", "require", code)(mod, mod.exports, requireFn);
    const PluginClass = (mod.exports.default ?? mod.exports) as new (app: unknown, manifest: Record<string, unknown>) => Plugin;
    const plugin = new PluginClass(app, p.manifest);
    plugin._loaded = true;
    await plugin.onload();
    return plugin;
  }

  /** Run every registered post processor over freshly rendered reading-view sections. */
  function postProcess(sections: HTMLElement[], path: string, owner: Component) {
    const ctx = (el: HTMLElement) => ({
      sourcePath: path,
      frontmatter: null,
      docId: path,
      promises: [] as Promise<unknown>[],
      addChild: (c: Component) => owner.addChild(c),
      getSectionInfo: (target: HTMLElement) => {
        const sec = (target.closest("[data-line-start]") ?? el) as HTMLElement;
        if (!sec.dataset.lineStart) return null;
        return { text: source.get(path) ?? "", lineStart: Number(sec.dataset.lineStart), lineEnd: Number(sec.dataset.lineEnd) };
      },
    });
    for (const el of sections) {
      // Code blocks in a language a plugin claimed (```mindmap...): the plugin renders them instead
      const pre = el.querySelector<HTMLElement>(":scope > pre[class*='language-']");
      const lang = pre?.className.match(/language-(\S+)/)?.[1];
      const fn = lang ? codeBlocks.get(lang) : undefined;
      if (pre && lang && fn) {
        const a = Number(el.dataset.lineStart), b = Number(el.dataset.lineEnd);
        const lines = (source.get(path) ?? "").split("\n").slice(a + 1, b);
        const block = createDiv({ cls: `block-language-${lang}` });
        pre.replaceWith(block);
        try { void fn(lines.join("\n"), block, ctx(el)); } catch (e) { console.warn("code block processor failed", e); }
        continue;
      }
      for (const p of postProcessors) {
        try { void p.fn(el, ctx(el)); } catch (e) { console.warn("post processor failed", e); }
      }
    }
  }

  return { app, module, loadPlugin, postProcess, codeBlocks, views, Component, source, openFile, mainLeaf, mathReady, editorExtensions, setLiveEditor, files };
}

/** Obsidian's Editor interface over a CodeMirror view (the subset plugins use). */
type Pos = { line: number; ch: number };
function editorFor(cm: cmView.EditorView) {
  const doc = () => cm.state.doc;
  const off = (p: Pos) => { const d = doc(); const l = d.line(Math.max(1, Math.min(p.line + 1, d.lines))); return Math.min(l.from + p.ch, l.to); };
  const pos = (o: number): Pos => { const l = doc().lineAt(o); return { line: l.number - 1, ch: o - l.from }; };
  return {
    cm,
    getValue: () => doc().toString(),
    setValue: (t: string) => cm.dispatch({ changes: { from: 0, to: doc().length, insert: t } }),
    getLine: (n: number) => (n + 1 <= doc().lines ? doc().line(n + 1).text : ""),
    lineCount: () => doc().lines, lastLine: () => doc().lines - 1,
    getCursor: (which?: "from" | "to" | "head" | "anchor") => {
      const r = cm.state.selection.main;
      return pos(which === "from" ? r.from : which === "to" ? r.to : which === "anchor" ? r.anchor : r.head);
    },
    setCursor: (p: Pos | number, ch?: number) => { const o = typeof p === "number" ? off({ line: p, ch: ch ?? 0 }) : off(p); cm.dispatch({ selection: { anchor: o } }); },
    setSelection: (a: Pos, h?: Pos) => cm.dispatch({ selection: { anchor: off(a), head: off(h ?? a) } }),
    getSelection: () => { const r = cm.state.selection.main; return cm.state.sliceDoc(r.from, r.to); },
    somethingSelected: () => !cm.state.selection.main.empty,
    listSelections: () => cm.state.selection.ranges.map((r) => ({ anchor: pos(r.anchor), head: pos(r.head) })),
    replaceSelection: (t: string) => cm.dispatch(cm.state.replaceSelection(t)),
    replaceRange: (t: string, from: Pos, to?: Pos) => cm.dispatch({ changes: { from: off(from), to: to ? off(to) : off(from), insert: t } }),
    getRange: (from: Pos, to: Pos) => cm.state.sliceDoc(off(from), off(to)),
    posToOffset: off, offsetToPos: pos,
    transaction: (tx: { changes?: { from: Pos; to?: Pos; text: string }[]; selection?: { from: Pos; to?: Pos } }) => cm.dispatch({
      changes: tx.changes?.map((c) => ({ from: off(c.from), to: c.to ? off(c.to) : off(c.from), insert: c.text })),
      selection: tx.selection ? { anchor: off(tx.selection.from), head: off(tx.selection.to ?? tx.selection.from) } : undefined,
    }),
    hasFocus: () => cm.hasFocus, focus: () => cm.focus(), blur: () => cm.contentDOM.blur(),
    scrollIntoView: () => {}, refresh: () => {}, exec: () => {},
  };
}
