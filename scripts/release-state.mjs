#!/usr/bin/env node
// Print "<id> <tag>" for the latest GitHub Release of every catalog item: a cheap fingerprint
// that tells the timer whether a full sync is needed (one API call per repo, plus the branch head).
import fs from "node:fs";
import { execFileSync } from "node:child_process";
const catalog = JSON.parse(fs.readFileSync(new URL("../catalog.json", import.meta.url), "utf8"));
const headers = { "User-Agent": "gogoga-site-sync", Accept: "application/vnd.github+json" };
if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
const lines = [];
for (const item of catalog.items) {
  const res = await fetch(`https://api.github.com/repos/${catalog.owner}/${item.repo}/releases/latest`, { headers, signal: AbortSignal.timeout(30_000) });
  if (!res.ok) { console.error(`${res.status} ${item.repo}`); process.exit(1); }
  // The default branch's head too (git, not the rate-limited API): docs pushed after a release
  // (README screenshots, example notes) go live without a new release, see docsRef() in sync.mjs.
  let head = "";
  try { head = execFileSync("git", ["ls-remote", `https://github.com/${catalog.owner}/${item.repo}`, "HEAD"], { encoding: "utf8", timeout: 60_000 }).split("\t")[0]; } catch {}
  lines.push(`${item.id} ${(await res.json()).tag_name} ${head.slice(0, 12)}`.trim());
}
console.log(lines.join("\n"));
