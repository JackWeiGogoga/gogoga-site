// Loads the demo vault (public/demo/vault) and renders every note at build time.
import fs from "node:fs";
import path from "node:path";
import loadLanguages from "prismjs/components/index.js";
import { renderNote, previewText, splitFrontmatter, setIconRenderer, PRISM_LANGUAGES, type NoteRef, type Rendered } from "./markdown";
import { icon } from "./icons";

loadLanguages(PRISM_LANGUAGES);
setIconRenderer((id) => icon(id));

const ROOT = path.join(process.cwd(), "public", "demo", "vault");
const URL_BASE = "/demo/vault/";
const IMAGE_EXT = /\.(png|jpe?g|gif|webp|svg)$/i;

export interface Note extends NoteRef, Rendered {
  src: string;              // the note's Markdown, for plugins that read the file
  folder: string;           // "" for the vault root
  preview: string;
  tags: string[];
  date: string;             // YYYY-MM-DD (frontmatter `created`)
  image: string | null;     // first embedded image, for the list thumbnail
}
export interface Folder { path: string; name: string; children: Folder[]; files: string[] }

const walk = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    if (e.name.startsWith(".")) return [];
    const p = path.join(dir, e.name);
    return e.isDirectory() ? walk(p) : [p];
  });

const encode = (rel: string) => URL_BASE + rel.split("/").map(encodeURIComponent).join("/");

// Plugins' example notes (synced from their repos' examples/ by scripts/sync.mjs) join the vault in
// a folder of their own, e.g. 脑图示例/, so a plugin page can open them in the demo.
function exampleFiles(taken: Set<string>, only?: string): Map<string, string> {
  const out = new Map<string, string>();
  const dataFile = path.join(process.cwd(), "src", "generated", "data.json");
  if (!fs.existsSync(dataFile)) return out;
  const data = JSON.parse(fs.readFileSync(dataFile, "utf8")) as { items: { id: string; version: string; examples?: { folder: string; files: { name: string; url: string }[] } | null }[] };
  for (const it of data.items) {
    if (!it.examples || (only && it.id !== only)) continue;
    for (const f of it.examples.files) {
      if (f.name === "README.md" || !(/\.md$/.test(f.name) || IMAGE_EXT.test(f.name))) continue;
      if (taken.has(path.basename(f.name, ".md"))) continue; // the demo vault already has a note by that name
      out.set(`${it.examples.folder}/${f.name}`, path.join(process.cwd(), "public", decodeURIComponent(f.url)));
    }
  }
  return out;
}

/** The example notes of one plugin that are in the demo vault (paths in the vault), for its page's tabs. */
export function demoExamples(itemId: string): { path: string; title: string }[] {
  const own = walk(ROOT).map((f) => path.relative(ROOT, f).split(path.sep).join("/"));
  const taken = new Set(own.filter((f) => f.endsWith(".md")).map((f) => path.basename(f, ".md")));
  return [...exampleFiles(taken, itemId).keys()].filter((p) => p.endsWith(".md")).map((p) => ({ path: p, title: path.basename(p, ".md") }));
}

export function loadVault() {
  const own = walk(ROOT).map((f) => path.relative(ROOT, f).split(path.sep).join("/"));
  const extra = exampleFiles(new Set(own.filter((f) => f.endsWith(".md")).map((f) => path.basename(f, ".md"))));
  const abs = (rel: string) => extra.get(rel) ?? path.join(ROOT, rel);
  const PUBLIC = path.join(process.cwd(), "public");
  const urlOf = (rel: string) => {
    const x = extra.get(rel);
    return x ? "/" + path.relative(PUBLIC, x).split(path.sep).map(encodeURIComponent).join("/") : encode(rel);
  };
  const files = [...own, ...extra.keys()].sort((a, b) => a.localeCompare(b, "zh"));
  const mdFiles = files.filter((f) => f.endsWith(".md"));
  const assets = files.filter((f) => IMAGE_EXT.test(f));

  const refs: NoteRef[] = mdFiles.map((f, i) => ({ id: `n${i}`, path: f, title: path.basename(f, ".md") }));
  const resolve = (target: string) => {
    const t = target.replace(/\.md$/, "");
    return refs.find((r) => r.path.replace(/\.md$/, "") === t) || refs.find((r) => r.title === t.split("/").pop()) || null;
  };
  const asset = (name: string) => {
    const hit = assets.find((a) => a === name || a.endsWith("/" + name));
    return hit ? urlOf(hit) : null;
  };

  const notes: Note[] = refs.map((r) => {
    const src = fs.readFileSync(abs(r.path), "utf8");
    const rendered = renderNote(src, resolve, asset);
    const fm = rendered.frontmatter;
    const fmTags = Array.isArray(fm.tags) ? (fm.tags as string[]).map(String) : fm.tags ? [String(fm.tags)] : [];
    const img = splitFrontmatter(src)[1].match(/!\[\[([^\]|]+\.(?:png|jpe?g|gif|webp))(?:\|[^\]]*)?\]\]/i);
    const created = fm.created ? String(fm.created instanceof Date ? (fm.created as Date).toISOString().slice(0, 10) : fm.created).slice(0, 10) : "2026-10-15";
    return {
      ...r,
      ...rendered,
      src,
      folder: r.path.includes("/") ? r.path.slice(0, r.path.lastIndexOf("/")) : "",
      preview: previewText(src),
      tags: [...new Set([...fmTags, ...rendered.inlineTags])],
      date: created,
      image: img ? asset(img[1]) : null,
    };
  });

  // Folder tree (folders that hold notes or assets), Obsidian's alphabetical order.
  const root: Folder = { path: "", name: "", children: [], files: [] };
  const folderOf = (p: string): Folder => {
    if (!p) return root;
    const parent = folderOf(p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "");
    let f = parent.children.find((c) => c.path === p);
    if (!f) { f = { path: p, name: p.split("/").pop()!, children: [], files: [] }; parent.children.push(f); }
    return f;
  };
  for (const f of files) folderOf(f.includes("/") ? f.slice(0, f.lastIndexOf("/")) : "").files.push(f);

  const tagCounts = new Map<string, number>();
  for (const n of notes) for (const t of n.tags) tagCounts.set(t, (tagCounts.get(t) || 0) + 1);

  return { notes, root, assets: assets.map((a) => ({ path: a, url: urlOf(a) })), tags: [...tagCounts].sort((a, b) => a[0].localeCompare(b[0], "zh")) };
}
