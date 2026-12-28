// XVideos 站源模块
// 形态：HTML 列表页（thumb-block 卡片）+ 播放页 html5player.setVideoHLS 变量
// 分页：/new/{n}/（n 从 1 起）、/tags/{tag}/、/?k={关键词}&p={n}
// 移植自 iDuanJu idj1 插件 com.idj.bundled.xvideos，按视界模块契约改写为同步导出
"use strict";

const siteName = "XVideos";
const site = "https://www.xvideos.com";
const desktopUA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
  "(KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

const maxPages = 300;
const searchPageLimit = 100;

const categoryTable = [
  { id: "new", name: "最新", path: "/new/{p}/" },
  { id: "best", name: "月度最佳", path: "/best/{ym}/" },
  { id: "tags", name: "热门标签", path: "/tags/milf/" },
];

function clean(text) {
  return String(text === null || text === undefined ? "" : text).replace(/\s+/g, " ").trim();
}

function unescapeHtml(text) {
  return String(text === null || text === undefined ? "" : text)
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&#x27;/gi, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .replace(/&period;/g, ".")
    .replace(/&quest;/g, "?")
    .replace(/&excl;/g, "!")
    .replace(/&apos;/g, "'")
    .replace(/&comma;/g, ",")
    .replace(/&colon;/g, ":")
    .replace(/&semi;/g, ";")
    .replace(/&amp39;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/&hellip;/g, "…")
    .replace(/&mdash;/g, "—")
    .replace(/&ndash;/g, "–")
    .replace(/\\\//g, "/");
}

function message(error) {
  const text = error && error.message ? String(error.message) : String(error);
  return text.length > 160 ? text.slice(0, 160) : text;
}

function lastMonth() {
  const now = new Date();
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth();
  const previous = month === 0 ? new Date(Date.UTC(year - 1, 11, 1)) : new Date(Date.UTC(year, month - 1, 1));
  const label = String(previous.getUTCMonth() + 1);
  return previous.getUTCFullYear() + "-" + (label.length < 2 ? "0" + label : label);
}
function fetchPage(url, referer) {
  const response = host.fetch({
    url: url,
    method: "GET",
    headers: {
      "User-Agent": desktopUA,
      Referer: referer || site + "/",
      Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      "Accept-Language": "en-US,en;q=0.9",
    },
    timeoutMs: 20000,
    limit: 8 * 1024 * 1024,
    followRedirects: true,
    anyStatus: true,
  });
  if (response.status < 200 || response.status >= 300) {
    throw new Error(siteName + "页面返回 HTTP " + response.status);
  }
  const body = String(response.body || "");
  if (body.length < 500) throw new Error(siteName + "页面内容异常，源可能已失效");
  return { body: body, url: response.url || url };
}

// 列表页卡片有两种结构：
//   首页/最新：<div id="video_xxx" class="thumb-block"> … <p class="title"><a title="…">
//   榜单/标签：<div id="video-thumb-xxx" class="thumb-block video" data-video='{…}'> … <a aria-label><img alt="…">
function parseList(html, page) {
  const items = [];
  const seen = {};
  const chunks = html.split("thumb-block").slice(1);
  for (const chunk of chunks) {
    const card = chunk.slice(0, 9000);
    const linkMatched = /href="(\/video[.\-][a-z0-9]+\/[^"]*)"/i.exec(card);
    if (!linkMatched) continue;
    const href = linkMatched[1];
    const keyMatched = /\/video[.\-]([a-z0-9]+)\//i.exec(href);
    const key = keyMatched ? keyMatched[1] : "";
    if (key === "" || seen[key]) continue;

    const titleMatched = /<p class="title">[\s\S]{0,300}?title="([^"]+)"/i.exec(card) ||
      /<a[^>]*href="\/video[.\-][a-z0-9]+\/[^"]*"[^>]*title="([^"]+)"/i.exec(card) ||
      /<img[^>]*\salt="([^"]{1,200})"/i.exec(card);
    const title = titleMatched ? clean(unescapeHtml(titleMatched[1])) : "";
    if (title === "") continue;

    const coverMatched = /data-src="(https:\/\/[^"]+\.(?:jpg|jpeg|webp)[^"]*)"/i.exec(card) ||
      /sfwThumbUrl":"(https:[^"]+)"/i.exec(card);
    const durationMatched = /class="duration">([^<]{1,20})</i.exec(card);

    seen[key] = true;
    const drama = {
      id: host.dramaId(href),
      source: host.source,
      sourceId: href,
      title: title,
    };
    if (coverMatched) drama.cover = unescapeHtml(coverMatched[1]);
    if (durationMatched) drama.badge = clean(durationMatched[1]);
    items.push(drama);
  }
  return { items: items, hasMore: items.length > 0 };
}

function categories(force) {
  const items = categoryTable.map((entry) => ({ id: entry.id, name: entry.name }));
  if (force !== true) {
    const cached = host.cacheGet("categories");
    if (cached !== null) {
      try {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      } catch (error) { /* 缓存损坏时重建 */ }
    }
  }
  try { host.cacheSet("categories", JSON.stringify(items), 12 * 3600 * 1000); }
  catch (error) { host.log(siteName + "分类缓存写入失败：" + message(error)); }
  return items;
}

function validCategory(category) {
  const key = clean(category);
  if (key === "") return true;
  for (const entry of categoryTable) if (entry.id === key) return true;
  return false;
}

// 分页状态：按分类隔离，记录上一页签名用于识别重复页
const pageStatePrefix = "page-";

function pageKey(category) {
  return pageStatePrefix + (clean(category) || "new");
}

function readPageState(key) {
  try {
    const raw = host.loadState(key);
    if (!raw) return null;
    const value = JSON.parse(raw);
    return value && typeof value.page === "number" ? value : null;
  } catch (error) {
    return null;
  }
}

function writePageState(key, page, signature) {
  try {
    host.saveState(key, JSON.stringify({ page: page, signature: signature }));
  } catch (error) {
    host.log(siteName + "分页状态写入失败：" + message(error));
  }
}

function signatureOf(items) {
  return items.map((item) => item.sourceId).join("|").slice(0, 4000);
}

// 榜单（/best/）与标签页（/tags/…）没有分页入口，每页内容相同。
// 靠上一页签名识别重复页，避免无限滚动。
function catalogPage(page, category) {
  const current = Math.max(1, Math.floor(Number(page) || 1));
  if (current > maxPages) return { items: [], hasMore: false };
  const key = clean(category) || categoryTable[0].id;
  let path;
  if (key === "best") path = "/best/" + lastMonth() + "/";
  else if (key === "tags") path = "/tags/milf/";
  else path = "/new/" + current + "/";

  const stateKey = pageKey(key);
  const previous = readPageState(stateKey);
  const loaded = fetchPage(site + path, site + "/");
  const parsed = parseList(loaded.body, current);
  const signature = signatureOf(parsed.items);

  const repeated = previous !== null && previous.page === current - 1 && previous.signature === signature;
  writePageState(stateKey, current, signature);
  if (repeated) return { items: [], hasMore: false };
  return parsed;
}

function search(page, query) {
  const keyword = clean(query);
  if (keyword === "") return { items: [], hasMore: false };
  const current = Math.max(1, Math.floor(Number(page) || 1));
  if (current > searchPageLimit) return { items: [], hasMore: false };
  const url = site + "/?k=" + encodeURIComponent(keyword) + (current > 1 ? "&p=" + current : "");
  const loaded = fetchPage(url, site + "/");
  return parseList(loaded.body, current);
}

// 播放页的 html5player.setXxx('...') 变量
function playerValue(html, name) {
  const matched = new RegExp("html5player\\." + name + "\\('([^']*)'\\)").exec(html);
  return matched ? unescapeHtml(matched[1]) : "";
}

// 详情页的 JSON-LD 结构化数据（所有页面都有，HLS 变量只在部分页面出现）
function ldJson(html) {
  const matched = /<script type="application\/ld\+json">([\s\S]*?)<\/script>/i.exec(html);
  if (!matched) return null;
  try {
    const parsed = JSON.parse(matched[1]);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch (error) {
    return null;
  }
}

function firstImage(value) {
  if (typeof value === "string") return value;
  if (Array.isArray(value) && value.length > 0) return firstImage(value[0]);
  if (value && typeof value === "object") {
    if (typeof value.url === "string") return value.url;
  }
  return "";
}

// ISO8601 时长（PT16M13S）→ 秒
function durationSeconds(text) {
  const matched = /PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/i.exec(String(text || ""));
  if (!matched) return 0;
  return (Number(matched[1]) || 0) * 3600 + (Number(matched[2]) || 0) * 60 + (Number(matched[3]) || 0);
}

function detail(sourceId) {
  const path = clean(sourceId);
  if (path === "") throw new Error(siteName + "影片 ID 为空");
  const url = path.indexOf("/") === 0 ? site + path : site + "/video." + path + "/";
  const loaded = fetchPage(url, site + "/");
  const structured = ldJson(loaded.body);
  const key = (/\/video[.\-]([a-z0-9]+)\//i.exec(path) || [])[1] || path;

  const title = clean(unescapeHtml((structured && structured.name) || playerValue(loaded.body, "setVideoTitle"))) || key;
  const cover = clean(unescapeHtml(firstImage(structured && structured.thumbnailUrl))) ||
    playerValue(loaded.body, "setThumbUrl169");
  const drama = {
    id: host.dramaId(path),
    source: host.source,
    sourceId: path,
    title: title,
    totalEpisode: 1,
  };
  if (cover !== "") drama.cover = cover;
  if (structured && structured.description) drama.intro = clean(unescapeHtml(structured.description));
  const seconds = durationSeconds(structured && structured.duration);
  if (seconds > 0) drama.duration = Math.round(seconds * 1000);
  const chapters = [{
    id: host.chapterId(path, "main"),
    source: host.source,
    title: title,
    currentEpisode: 1,
    pageUrl: loaded.url,
    referer: site + "/",
  }];
  return { drama: drama, chapters: chapters };
}

function resolveMedia(task) {
  const chapter = (task && task.chapter) || {};
  const parts = clean(chapter.id).split(":");
  const path = parts.length >= 2 ? clean(parts[1]) : "";
  if (path === "") throw new Error(siteName + "播放信息无效，请刷新详情");
  const pageUrl = clean(chapter.pageUrl) || (path.indexOf("/") === 0 ? site + path : site + "/video." + path + "/");
  const loaded = fetchPage(pageUrl, site + "/");

  const variants = [];
  const seen = {};
  const push = (raw, format, quality) => {
    const url = clean(raw);
    if (url === "" || !/^https:\/\//i.test(url) || seen[url]) return;
    seen[url] = true;
    variants.push({ url: url, quality: quality, format: format });
  };

  push(playerValue(loaded.body, "setVideoHLS"), "hls", 0);
  push(playerValue(loaded.body, "setVideoUrlHigh"), "mp4", 1080);
  push(playerValue(loaded.body, "setVideoUrlLow"), "mp4", 480);

  // 部分页面不下发播放器变量，改从 JSON-LD 的 contentUrl 取直链
  const structured = ldJson(loaded.body);
  if (structured && structured.contentUrl) push(structured.contentUrl, "mp4", 0);

  if (variants.length === 0) throw new Error(siteName + "页面里没有播放地址");

  variants.sort((a, b) => {
    const hlsFirst = (b.format === "hls" ? 1 : 0) - (a.format === "hls" ? 1 : 0);
    if (hlsFirst !== 0) return hlsFirst;
    return b.quality - a.quality;
  });
  const credentials = { referer: site + "/", origin: site, userAgent: desktopUA };
  const lines = variants.map((variant) => ({
    url: variant.url,
    quality: variant.quality,
    referer: site + "/",
    credentials: credentials,
  }));
  return Object.assign({}, lines[0], { variants: lines });
}

module.exports = {
  categories: categories,
  validCategory: validCategory,
  catalogPage: catalogPage,
  detail: detail,
  resolveMedia: resolveMedia,
  search: search,
};
