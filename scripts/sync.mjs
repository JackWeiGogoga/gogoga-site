#!/usr/bin/env node
// Pull the latest GitHub Release of every catalog item and turn it into site data:
//   public/downloads/<id>/<version>/{assets, <id>-<version>.zip}   offline packages (immutable)
//   public/downloads/bundle/gogoga-bundle-<date>-<hash>.zip          theme + recommended plugins
//   public/media/<id>/*                                              README images mirrored off GitHub
//   public/api/latest.json                                           machine-readable index
//   src/generated/data.json                                          everything the pages render
// GitHub Releases stay the single source of truth; nothing here is edited by hand.
// Zips are byte-for-byte reproducible (fixed mtimes, zip -X), so a rebuild never changes the
// sha256 of a file a CDN or a user already has.

import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Marked } from "marked";
import GithubSlugger from "github-slugger";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CACHE = path.join(ROOT, ".cache");
const PUB = path.join(ROOT, "public");
const GEN = path.join(ROOT, "src/generated");
const catalog = JSON.parse(fs.readFileSync(path.join(ROOT, "catalog.json"), "utf8"));
const OWNER = catalog.owner;

// Sections that the site replaces with its own UI (install tabs, changelog, download box).
const DROP_SECTIONS = [
  /^(安装|install)/i, /^(开发|development)/i, /^(发布|release)$/i, /^(支持作者|support)/i, /^(交流|community)/i,
  /^(更新日志|changelog)/i, /^(许可|license)/i,
];

function token() {
  if (process.env.GITHUB_TOKEN) return process.env.GITHUB_TOKEN;
  try { return execFileSync("gh", ["auth", "token"], { encoding: "utf8" }).trim(); } catch { return ""; }
}
const TOKEN = token();

async function get(url, { json = false, optional = false } = {}) {
  const headers = { "User-Agent": "gogoga-site-sync" };
  if (TOKEN && url.startsWith("https://api.github.com/")) headers.Authorization = `Bearer ${TOKEN}`;
  for (let attempt = 1; ; attempt++) {
    let res;
    try {
      res = await fetch(url, { headers, redirect: "follow", signal: AbortSignal.timeout(60_000) });
      if (res.ok) return json ? await res.json() : Buffer.from(await res.arrayBuffer());
    } catch (err) {
      if (attempt >= 5) throw new Error(`${err.cause?.code || err.message} ${url}`);
      await new Promise((r) => setTimeout(r, 2000 * attempt));
      continue;
    }
    if (res.status === 404 && optional) return null;
    if (attempt >= 5 || res.status < 500) throw new Error(`${res.status} ${url}`);
    await new Promise((r) => setTimeout(r, 2000 * attempt));
  }
}

async function cached(file, url, opts) {
  if (fs.existsSync(file)) return fs.readFileSync(file);
  const buf = await get(url, opts);
  if (buf === null) return null;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, buf);
  return buf;
}

const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");

// Reproducible zip: <stage>/<folder>/files with every mtime pinned, extra attributes dropped.
function makeZip(zipPath, stageDir, entries, mtime) {
  const stamp = mtime.toISOString().replace(/[-:T]/g, "").slice(0, 12); // YYYYMMDDhhmm
  const all = [];
  const walk = (rel) => {
    const abs = path.join(stageDir, rel);
    all.push(rel);
    if (fs.statSync(abs).isDirectory()) for (const c of fs.readdirSync(abs).sort()) walk(path.join(rel, c));
  };
  entries.forEach(walk);
  // Same permissions and timestamps on every machine (macOS and Linux build identical zips).
  for (const rel of all) fs.chmodSync(path.join(stageDir, rel), fs.statSync(path.join(stageDir, rel)).isDirectory() ? 0o755 : 0o644);
  for (const rel of all) execFileSync("touch", ["-t", stamp, path.join(stageDir, rel)], { env: { ...process.env, TZ: "UTC" } });
  fs.rmSync(zipPath, { force: true });
  fs.mkdirSync(path.dirname(zipPath), { recursive: true });
  execFileSync("zip", ["-X", "-q", "-D", zipPath, ...all], { cwd: stageDir, env: { ...process.env, TZ: "UTC" } });
}

// Same, written by Python's zipfile: it flags non-ASCII names as UTF-8, which Info-ZIP doesn't
// (macOS's build) or can't (the server's), so Chinese file names open right on Windows too.
const PY_ZIP = `
import os, sys, zipfile
out, stage, stamp, *entries = sys.argv[1:]
dt = (int(stamp[0:4]), int(stamp[4:6]), int(stamp[6:8]), int(stamp[8:10]), int(stamp[10:12]), 0)
names = []
for e in entries:
    names.append(e)
    for root, dirs, files in os.walk(os.path.join(stage, e)):
        dirs.sort()
        rel = os.path.relpath(root, stage)
        names += [os.path.join(rel, d) for d in dirs] + [os.path.join(rel, f) for f in sorted(files)]
with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
    for n in sorted(set(names)):
        full = os.path.join(stage, n)
        isdir = os.path.isdir(full)
        info = zipfile.ZipInfo(n + ("/" if isdir else ""), dt)
        info.external_attr = ((0o40755 if isdir else 0o100644) << 16) | (0x10 if isdir else 0)
        info.create_system = 3
        info.compress_type = zipfile.ZIP_STORED if isdir else zipfile.ZIP_DEFLATED
        z.writestr(info, b"" if isdir else open(full, "rb").read())
`;
function makeZipUtf8(zipPath, stageDir, entries, mtime) {
  const stamp = mtime.toISOString().replace(/[-:T]/g, "").slice(0, 12);
  fs.rmSync(zipPath, { force: true });
  fs.mkdirSync(path.dirname(zipPath), { recursive: true });
  execFileSync("python3", ["-c", PY_ZIP, zipPath, stageDir, stamp, ...entries]);
}

// ---------- Markdown ----------

// Site path of each repo: the theme has its own page, plugins live under /plugins/<id>/.
const repoToPath = Object.fromEntries(catalog.items.map((i) => [i.repo.toLowerCase(), i.type === "theme" ? "/theme/" : `/plugins/${i.id}/`]));

function stripReadme(md) {
  const lines = md.replace(/\r\n/g, "\n").split("\n");
  const out = [];
  let fence = null, dropping = false, sawTitle = false;
  for (const line of lines) {
    const f = line.match(/^\s*(```+|~~~+)/);
    if (f) {
      if (!fence) fence = f[1][0];
      else if (f[1][0] === fence) fence = null;
      if (!dropping) out.push(line);
      continue;
    }
    if (!fence) {
      if (!sawTitle && /^# /.test(line)) { sawTitle = true; continue; }
      if (/^\s*(\[English\]|\*\*English\*\*|\[简体中文\]).*(简体中文|English)/.test(line)) continue;
      const h2 = line.match(/^## +(.*)$/);
      if (h2) dropping = DROP_SECTIONS.some((re) => re.test(h2[1].trim()));
    }
    if (!dropping) out.push(line);
  }
  return out.join("\n").trim();
}

async function mirrorImages(md, item, tag) {
  const media = path.join(PUB, "media", item.id);
  const urls = new Set();
  const re = /!\[[^\]]*\]\(\s*<?([^)\s>]+)>?[^)]*\)|<img[^>]*?\ssrc=["']([^"']+)["']/g;
  // Image syntax shown inside code (examples in a README) is not an image.
  const prose = md.replace(/^(\s*)(```+|~~~+)[\s\S]*?^\1\2\s*$/gm, "").replace(/`[^`\n]*`/g, "");
  for (const m of prose.matchAll(re)) urls.add(m[1] || m[2]);
  for (const url of urls) {
    let src;
    const raw = url.match(/^https:\/\/raw\.githubusercontent\.com\/([^/]+)\/([^/]+)\/[^/]+\/(.+)$/i);
    const blob = url.match(/^https:\/\/github\.com\/([^/]+)\/([^/]+)\/(?:blob|raw)\/[^/]+\/(.+?)(\?raw=true)?$/i);
    const hit = raw || blob;
    if (hit && hit[1].toLowerCase() === OWNER.toLowerCase()) {
      src = `https://raw.githubusercontent.com/${hit[1]}/${hit[2]}/${tag}/${hit[3]}`;
    } else if (!/^[a-z]+:/i.test(url)) {
      src = `https://raw.githubusercontent.com/${OWNER}/${item.repo}/${tag}/${url.replace(/^\.?\//, "")}`;
    } else continue; // third-party image: leave as is
    const name = decodeURIComponent(src.split("/").slice(6).join("-"));
    const file = path.join(media, name);
    const rel = src.split("/").slice(6).join("/");
    const local = tag === "local" && path.join(LOCAL[item.id], decodeURIComponent(rel));
    const buf = local ? (fs.existsSync(local) ? fs.readFileSync(local) : null) : await cached(path.join(CACHE, item.id, tag, "media", name), src, { optional: true });
    if (!buf) { console.warn(`  ! image missing: ${src}`); continue; }
    fs.mkdirSync(media, { recursive: true });
    fs.writeFileSync(file, buf);
    md = md.split(url).join(`/media/${item.id}/${name}`);
  }
  return md;
}

function rewriteLinks(md, lang) {
  // Links to sibling repos point at their page on this site instead of GitHub.
  return md.replace(/https:\/\/github\.com\/([^/\s)]+)\/([^/\s)#?]+)\/?(?=[)\s"'])/gi, (all, owner, repo) => {
    const p = owner.toLowerCase() === OWNER.toLowerCase() && repoToPath[repo.toLowerCase()];
    return p ? `${lang === "en" ? "/en" : ""}${p}` : all;
  });
}

function render(md, lang = "en") {
  const slugger = new GithubSlugger();
  const marked = new Marked({ gfm: true });
  marked.use({
    renderer: {
      heading({ tokens, depth, text }) {
        const id = slugger.slug(text.replace(/<[^>]+>/g, ""));
        return `<h${depth} id="${id}">${this.parser.parseInline(tokens)}</h${depth}>\n`;
      },
      link({ href, title, tokens }) {
        const inner = this.parser.parseInline(tokens);
        const ext = /^https?:/.test(href) ? ' target="_blank" rel="noopener"' : "";
        return `<a href="${href}"${title ? ` title="${title}"` : ""}${ext}>${inner}</a>`;
      },
    },
  });
  // GitHub alerts: `> [!TIP]` on the first line of a quote becomes a labelled box, like on GitHub.
  const ALERT = { note: ["说明", "Note"], tip: ["提示", "Tip"], important: ["重要", "Important"], warning: ["注意", "Warning"], caution: ["小心", "Caution"] };
  return marked.parse(md).replace(/<blockquote>\s*<p>\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*(?:<br>)?\s*/gi, (_, t) => {
    const k = t.toLowerCase();
    return `<blockquote class="alert alert-${k}"><p class="alert-title">${ALERT[k][lang === "zh" ? 0 : 1]}</p><p>`;
  });
}

function parseChangelog(md) {
  if (!md) return [];
  const versions = [];
  let cur = null, fence = false;
  for (const line of md.replace(/\r\n/g, "\n").split("\n")) {
    if (/^\s*```/.test(line)) fence = !fence;
    const h = !fence && line.match(/^## +\[?([^\]\s]+)\]?(?:\s*[-–]\s*(\d{4}-\d{2}-\d{2}))?/);
    if (h) {
      cur = /unreleased/i.test(h[1]) ? null : { version: h[1], date: h[2] || "", md: [] };
      if (cur) versions.push(cur);
      continue;
    }
    if (!fence && /^\[[^\]]+\]:\s*https?:/.test(line)) continue; // compare-link footer
    if (cur) cur.md.push(line);
  }
  return versions.map((v) => ({ version: v.version, date: v.date, html: render(v.md.join("\n").replace(/^### /gm, "#### ").trim()) }));
}

// Docs (README, its images, examples/) normally come from the release tag, since they describe the
// released version. When everything pushed after the tag only touches docs, the latest commit is
// used instead, so screenshots and example notes can go live without a plugin release.
const DOCS_ONLY = /^(README(\.zh-CN)?\.md|CHANGELOG(\.zh-CN)?\.md|docs\/|examples\/)/;
// Local preview of docs not pushed yet: DOCS_FROM=gogoga-table=../plugins/gogoga-table,... reads
// README, its images and examples/ from that working tree (never used on the server).
const LOCAL = Object.fromEntries((process.env.DOCS_FROM || "").split(",").filter(Boolean).map((x) => {
  const [id, dir] = x.split("=");
  return [id, path.resolve(dir)];
}));
function localDocs(item) {
  const src = LOCAL[item.id];
  const ddir = path.join(CACHE, item.id, "ref-local");
  fs.rmSync(ddir, { recursive: true, force: true });
  fs.mkdirSync(path.join(ddir, "docs"), { recursive: true });
  for (const f of ["README.md", "README.zh-CN.md"]) if (fs.existsSync(path.join(src, f))) fs.copyFileSync(path.join(src, f), path.join(ddir, "docs", f));
  const ex = path.join(src, "examples");
  const list = fs.existsSync(ex) ? fs.readdirSync(ex, { withFileTypes: true }).filter((e) => e.isFile() && !e.name.startsWith(".")).map((e) => e.name).sort() : [];
  if (list.length) fs.cpSync(ex, path.join(ddir, "examples"), { recursive: true });
  fs.writeFileSync(path.join(ddir, "examples.json"), JSON.stringify(list));
  return ddir;
}
async function docsRef(item, tag) {
  if (LOCAL[item.id]) return "local";
  let out = "";
  try {
    out = execFileSync("git", ["ls-remote", `https://github.com/${OWNER}/${item.repo}`, "HEAD", `refs/tags/${tag}`, `refs/tags/${tag}^{}`], { encoding: "utf8", timeout: 60_000 });
  } catch { return tag; }
  const refs = Object.fromEntries(out.trim().split("\n").filter(Boolean).map((l) => l.split("\t").reverse()));
  const head = refs.HEAD, at = refs[`refs/tags/${tag}^{}`] || refs[`refs/tags/${tag}`];
  if (!head || !at || head === at) return tag;
  const file = path.join(CACHE, item.id, `compare-${at.slice(0, 12)}-${head.slice(0, 12)}.json`);
  let files;
  if (fs.existsSync(file)) files = JSON.parse(fs.readFileSync(file, "utf8"));
  else {
    const cmp = await get(`https://api.github.com/repos/${OWNER}/${item.repo}/compare/${at}...${head}`, { json: true, optional: true });
    if (!cmp || cmp.status !== "ahead" || !Array.isArray(cmp.files) || cmp.files.length >= 300) return tag;
    files = cmp.files.map((f) => f.filename);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(files));
  }
  return files.every((f) => DOCS_ONLY.test(f)) ? head : tag;
}

// ---------- main ----------

const items = [];
for (const item of catalog.items) {
  process.stdout.write(`${item.id} … `);
  const rel = await get(`https://api.github.com/repos/${OWNER}/${item.repo}/releases/latest`, { json: true });
  const tag = rel.tag_name;
  const dir = path.join(CACHE, item.id, tag);
  const assets = {};
  for (const a of rel.assets.filter((a) => /^(main\.js|manifest\.json|styles\.css|theme\.css)$/.test(a.name))) {
    assets[a.name] = await cached(path.join(dir, "assets", a.name), a.browser_download_url);
  }
  const manifest = JSON.parse(assets["manifest.json"].toString("utf8"));
  const version = manifest.version;
  const raw = (f, ref = tag) => `https://raw.githubusercontent.com/${OWNER}/${item.repo}/${ref}/${f}`;
  const license = await cached(path.join(dir, "LICENSE"), raw("LICENSE"), { optional: true });
  const dref = await docsRef(item, tag);
  const ddir = dref === tag ? dir : dref === "local" ? localDocs(item) : path.join(CACHE, item.id, `ref-${dref}`);
  if (dref !== tag) process.stdout.write(`docs @${dref.slice(0, 7)} … `);
  const docs = {};
  // READMEs describe the released version, so they come from the tag. Changelogs come from the
  // default branch: some repos only gained one after their last tag, and "Unreleased" is skipped.
  for (const f of ["README.md", "README.zh-CN.md"]) {
    const b = await cached(path.join(ddir, "docs", f), raw(f, dref), { optional: true });
    docs[f] = b ? b.toString("utf8") : "";
  }
  for (const f of ["CHANGELOG.md", "CHANGELOG.zh-CN.md"]) {
    const b = await get(`https://raw.githubusercontent.com/${OWNER}/${item.repo}/HEAD/${f}`, { optional: true });
    docs[f] = b ? b.toString("utf8") : "";
  }

  // Offline package.
  const folder = item.type === "theme" ? manifest.name : manifest.id;
  const stage = path.join(dir, "stage");
  fs.rmSync(stage, { recursive: true, force: true });
  fs.mkdirSync(path.join(stage, folder), { recursive: true });
  for (const [name, buf] of Object.entries(assets)) fs.writeFileSync(path.join(stage, folder, name), buf);
  if (license) fs.writeFileSync(path.join(stage, folder, "LICENSE"), license);
  const outDir = path.join(PUB, "downloads", item.id, version);
  fs.mkdirSync(outDir, { recursive: true });
  for (const [name, buf] of Object.entries(assets)) fs.writeFileSync(path.join(outDir, name), buf);
  const zipName = `${item.id}-${version}.zip`;
  const published = new Date(rel.published_at);
  makeZip(path.join(outDir, zipName), stage, [folder], published);
  const zipBuf = fs.readFileSync(path.join(outDir, zipName));

  // Example notes (the repo's examples/ folder at the released tag): shown in the demo vault on
  // the plugin page, downloadable one by one and as a zip that drops straight into a vault.
  let examples = null;
  const listFile = path.join(ddir, "examples.json");
  let list = fs.existsSync(listFile) ? JSON.parse(fs.readFileSync(listFile, "utf8")) : null;
  if (!list) {
    list = await get(`https://api.github.com/repos/${OWNER}/${item.repo}/contents/examples?ref=${encodeURIComponent(dref)}`, { json: true, optional: true });
    list = Array.isArray(list) ? list.filter((f) => f.type === "file").map((f) => f.name).sort() : [];
    fs.writeFileSync(listFile, JSON.stringify(list));
  }
  if (list.length) {
    const exFolder = item.examplesFolder || `${manifest.name} 示例`;
    const exStage = path.join(dir, "examples-stage");
    fs.rmSync(exStage, { recursive: true, force: true });
    fs.mkdirSync(path.join(exStage, exFolder), { recursive: true });
    // Downloads are never overwritten on the server, so examples taken from a later commit get their own folder.
    const sfx = dref === tag ? "" : `-${dref.slice(0, 7)}`;
    const exOut = path.join(outDir, `examples${sfx}`);
    fs.rmSync(exOut, { recursive: true, force: true });
    fs.mkdirSync(exOut, { recursive: true });
    const files = [];
    for (const name of list) {
      const buf = await cached(path.join(ddir, "examples", name), raw(`examples/${encodeURIComponent(name)}`, dref));
      fs.writeFileSync(path.join(exStage, exFolder, name), buf);
      fs.writeFileSync(path.join(exOut, name), buf);
      files.push({ name, url: `/downloads/${item.id}/${version}/examples${sfx}/${encodeURIComponent(name)}`, size: buf.length });
    }
    const exZip = `${item.id}-examples-${version}${sfx}.zip`;
    makeZipUtf8(path.join(outDir, exZip), exStage, [exFolder], published);
    const exBuf = fs.readFileSync(path.join(outDir, exZip));
    examples = { folder: exFolder, files, zip: { url: `/downloads/${item.id}/${version}/${exZip}`, name: exZip, size: exBuf.length, sha256: sha256(exBuf) } };
  }

  const readme = {};
  for (const [lang, f] of [["zh", "README.zh-CN.md"], ["en", "README.md"]]) {
    let md = stripReadme(docs[f] || docs["README.md"]);
    md = await mirrorImages(md, item, dref);
    readme[lang] = render(rewriteLinks(md, lang), lang);
  }

  const base = `/downloads/${item.id}/${version}`;
  items.push({
    ...item,
    name: manifest.name,
    version,
    tag,
    published: rel.published_at,
    minAppVersion: manifest.minAppVersion || "",
    description: manifest.description || "",
    folder,
    installPath: item.type === "theme" ? `.obsidian/themes/${folder}/` : `.obsidian/plugins/${folder}/`,
    github: `https://github.com/${OWNER}/${item.repo}`,
    zip: { url: `${base}/${zipName}`, name: zipName, size: zipBuf.length, sha256: sha256(zipBuf) },
    files: Object.keys(assets).sort().map((name) => ({
      name, url: `${base}/${name}`, size: assets[name].length, sha256: sha256(assets[name]),
    })),
    readme,
    examples,
    changelog: { zh: parseChangelog(docs["CHANGELOG.zh-CN.md"]), en: parseChangelog(docs["CHANGELOG.md"]) },
  });
  console.log(version);
}

// Bundle: theme + recommended plugins laid out like the inside of .obsidian/.
const picked = catalog.bundle.map((id) => items.find((i) => i.id === id));
const bundleReadme = [
  "gogoga 主题与插件合集",
  "",
  "1. 打开你的库（vault）文件夹里的 .obsidian 文件夹（隐藏文件夹：macOS 在访达按 Cmd+Shift+. 显示，Windows 在「查看」里勾选「隐藏的项目」）。",
  "2. 把这里的 themes 和 plugins 两个文件夹拖进 .obsidian，选择「合并」。",
  "3. 重启 Obsidian：设置 → 外观 → 主题 选 gogoga；设置 → 第三方插件 关闭安全模式，再逐个启用插件。",
  "",
  "详细图文教程：https://obsidian.gogoga.top/install/",
  "",
  "gogoga theme and plugins bundle",
  "1. Open the .obsidian folder inside your vault (it is hidden).",
  "2. Drag the themes and plugins folders into it and merge.",
  "3. Restart Obsidian, pick gogoga under Settings → Appearance → Themes, and enable the plugins under Community plugins.",
  "Guide: https://obsidian.gogoga.top/en/install/",
  "",
  ...picked.map((i) => `${i.id} ${i.version}`),
  "",
].join("\n");
// The name changes whenever the content does (versions or this text), so a cached copy is never stale.
const bundleKey = sha256(Buffer.from(bundleReadme)).slice(0, 8);
const newest = new Date(Math.max(...picked.map((i) => +new Date(i.published))));
const bundleName = `gogoga-bundle-${newest.toISOString().slice(0, 10).replace(/-/g, "")}-${bundleKey}.zip`;
const bstage = path.join(CACHE, "bundle", bundleKey);
fs.rmSync(bstage, { recursive: true, force: true });
for (const i of picked) {
  const dest = path.join(bstage, i.type === "theme" ? "themes" : "plugins", i.folder);
  fs.cpSync(path.join(CACHE, i.id, i.tag, "stage", i.folder), dest, { recursive: true });
}
fs.writeFileSync(path.join(bstage, "README.txt"), bundleReadme);
const bundlePath = path.join(PUB, "downloads", "bundle", bundleName);
makeZip(bundlePath, bstage, ["README.txt", "plugins", "themes"], newest);
const bundleBuf = fs.readFileSync(bundlePath);
const bundle = {
  url: `/downloads/bundle/${bundleName}`, name: bundleName, size: bundleBuf.length, sha256: sha256(bundleBuf),
  items: picked.map((i) => ({ id: i.id, version: i.version })),
};
console.log(`bundle ${bundleName}`);

const generatedAt = new Date().toISOString();
fs.mkdirSync(GEN, { recursive: true });
fs.writeFileSync(path.join(GEN, "data.json"), JSON.stringify({ generatedAt, bundle, items }, null, 2));
fs.mkdirSync(path.join(PUB, "api"), { recursive: true });
fs.writeFileSync(path.join(PUB, "api", "latest.json"), JSON.stringify({
  schema: 1,
  generatedAt,
  bundle,
  items: items.map(({ id, type, name, version, published, minAppVersion, market, folder, installPath, github, zip, files }) => ({
    id, type, name, version, published, minAppVersion, market, folder, installPath, github, zip, files,
  })),
}, null, 2) + "\n");
console.log("done");
