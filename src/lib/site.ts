import data from "../generated/data.json";

export type Lang = "zh" | "en";
export type Item = (typeof data.items)[number];
export const items: Item[] = data.items;
export const bundle = data.bundle;
export const generatedAt = data.generatedAt;

export const theme = items.find((i) => i.type === "theme")!;
export const plugins = items.filter((i) => i.type === "plugin");
export const marketPlugins = items.filter((i) => i.type === "plugin" && i.market);
export const otherPlugins = items.filter((i) => i.type === "plugin" && !i.market);
export const byId = (id: string) => items.find((i) => i.id === id)!;

export const SITE = "https://obsidian.gogoga.top";
export const GITHUB = "https://github.com/JackWeiGogoga";
export const AFDIAN = "https://afdian.com/a/jackweigogoga";

/** Prefix a site path with the language root. */
export const href = (lang: Lang, p: string) => (lang === "en" ? `/en${p}` : p);

/** The theme has its own page; plugins live under /plugins/<id>/. */
export const itemPath = (item: { id: string; type: string }) => (item.type === "theme" ? "/theme/" : `/plugins/${item.id}/`);

export function size(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10240 ? 1 : 0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export const date = (iso: string) => iso.slice(0, 10);

/** Total size of the bundle's packages, for the hero button. */
export const bundleItems = bundle.items.map((b) => byId(b.id));

const t = {
  zh: {
    siteTitle: "gogoga · Obsidian 主题与插件",
    siteDesc: "gogoga 是一套免费开源的 Obsidian 主题与插件：主题、思维导图、表格、大纲、图标。提供国内可直接访问的离线包下载和安装教程。",
    navTheme: "主题",
    navPlugins: "插件",
    navDownload: "下载",
    navInstall: "安装教程",
    navFaq: "常见问题",
    navCommunity: "交流群",
    tagline: "Obsidian 主题与插件",
    heroSub: "安静、好看、好用。主题、思维导图、表格、大纲，全部免费开源，持续更新。",
    downloadBundle: "下载合集",
    installGuide: "安装教程",
    heroNote: "本站提供离线包，不需要访问 GitHub 也能下载安装",
    themeSection: "主题",
    pluginsSection: "插件",
    pluginsSectionSub: "已上架 Obsidian 插件市场，也可以在本站下载离线包。",
    moreSection: "更多插件",
    moreSectionSub: "这几个插件没有上架插件市场，用离线包或 BRAT 安装。",
    howSection: "三种安装方式",
    howSectionSub: "能用插件市场就用插件市场，以后更新最省事；装不上再用离线包。",
    m1: "插件市场",
    m1d: "在 Obsidian 设置里搜索安装，以后自动提示更新。",
    m1w: "适合：能正常访问 GitHub 的网络",
    m2: "离线包",
    m2d: "在本站下载 zip，解压到库的 .obsidian 文件夹，重启后启用。",
    m2w: "适合：插件市场装不上、公司内网、想装指定版本",
    m3: "BRAT",
    m3d: "用 BRAT 插件填仓库地址安装，适合没上架插件市场的插件。",
    m3w: "适合：能访问 GitHub、想第一时间用上新版",
    readGuide: "看完整教程",
    market: "插件市场已上架",
    themeMarket: "主题市场已上架",
    notMarket: "未上架插件市场",
    themeBadge: "主题",
    version: "版本",
    updated: "更新于",
    minApp: "最低 Obsidian 版本",
    license: "许可证",
    source: "源代码",
    downloadZip: "下载离线包",
    files: "单独文件",
    sha: "SHA-256（点击复制）",
    copied: "已复制",
    installIt: "安装",
    tabMarket: "插件市场",
    tabZip: "离线包",
    tabBrat: "BRAT",
    tabManual: "手动放文件",
    intro: "介绍",
    changelog: "更新日志",
    showAll: (n: number) => `查看全部 ${n} 个版本`,
    allPlugins: "全部插件",
    dlTitle: "下载",
    dlSub: "所有文件都从 GitHub Release 自动同步，内容与插件市场完全相同。下载后可以对照 SHA-256 校验。",
    bundleTitle: "gogoga 合集",
    bundleDesc: "主题和插件市场上架的全部插件打成一个包。解压后把 themes 和 plugins 两个文件夹合并进库的 .obsidian 文件夹即可。",
    colName: "名称",
    colVersion: "版本",
    colDate: "发布日期",
    colSize: "大小",
    api: "给程序用的版本索引",
    footerNote: "gogoga 主题为 AGPL-3.0，插件为 MIT。与 Obsidian 官方无关。",
    support: "支持作者",
    feedback: "反馈问题",
    lastSync: "最后同步",
  },
  en: {
    siteTitle: "gogoga · Obsidian theme and plugins",
    siteDesc: "gogoga is a free, open-source Obsidian theme and plugin family: theme, mind map, table, outline, icons. Offline packages and install guides.",
    navTheme: "Theme",
    navPlugins: "Plugins",
    navDownload: "Download",
    navInstall: "Install guide",
    navFaq: "FAQ",
    navCommunity: "Community",
    tagline: "Obsidian theme and plugins",
    heroSub: "Calm, good-looking and useful. Theme, mind map, table and outline, all free and open source.",
    downloadBundle: "Download bundle",
    installGuide: "Install guide",
    heroNote: "Offline packages are hosted here, no GitHub access needed",
    themeSection: "Theme",
    pluginsSection: "Plugins",
    pluginsSectionSub: "Listed in the Obsidian community directory, with offline packages here.",
    moreSection: "More plugins",
    moreSectionSub: "Not in the community directory. Install from an offline package or with BRAT.",
    howSection: "Three ways to install",
    howSectionSub: "Use the community directory when you can, updates are easiest there. Fall back to an offline package.",
    m1: "Community directory",
    m1d: "Search and install from Obsidian settings; updates show up there too.",
    m1w: "Best when GitHub is reachable from your network",
    m2: "Offline package",
    m2d: "Download a zip here, unzip it into the vault's .obsidian folder, restart and enable.",
    m2w: "Best when the directory fails, on locked-down networks, or for a specific version",
    m3: "BRAT",
    m3d: "Install from a repository path with the BRAT plugin; works for unlisted plugins.",
    m3w: "Best when GitHub is reachable and you want new versions first",
    readGuide: "Read the full guide",
    market: "In community directory",
    themeMarket: "In community themes",
    notMarket: "Not in directory",
    themeBadge: "Theme",
    version: "Version",
    updated: "Updated",
    minApp: "Min. Obsidian",
    license: "License",
    source: "Source code",
    downloadZip: "Download package",
    files: "Individual files",
    sha: "SHA-256 (click to copy)",
    copied: "Copied",
    installIt: "Install",
    tabMarket: "Community directory",
    tabZip: "Offline package",
    tabBrat: "BRAT",
    tabManual: "Manual files",
    intro: "Overview",
    changelog: "Changelog",
    showAll: (n: number) => `Show all ${n} releases`,
    allPlugins: "All plugins",
    dlTitle: "Download",
    dlSub: "Every file is synced automatically from GitHub Releases and is identical to the community directory. Check the SHA-256 after downloading.",
    bundleTitle: "gogoga bundle",
    bundleDesc: "The theme and every listed plugin in one package. Unzip it and merge the themes and plugins folders into your vault's .obsidian folder.",
    colName: "Name",
    colVersion: "Version",
    colDate: "Released",
    colSize: "Size",
    api: "Version index for scripts",
    footerNote: "The gogoga theme is AGPL-3.0, the plugins are MIT. Not affiliated with Obsidian.",
    support: "Support",
    feedback: "Report an issue",
    lastSync: "Last synced",
  },
};

export const strings = (lang: Lang) => t[lang];
export type Strings = (typeof t)["zh"];
