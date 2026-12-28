// Eporner 站源模块
// 形态：官方公开 JSON API（/api/v2/video/search/），分类 = 排序 + 查询词组合
// 取流：详情页 html5player.hash → /xhr/video/<vid>?hash=... → HLS/MP4 多画质
// 移植自 iDuanJu idj1 插件 com.idj.bundled.eporner，按视界模块契约改写为同步导出
"use strict";

const siteName = "Eporner";
const site = "https://www.eporner.com";
const desktopUA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
  "(KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

const pageSize = 30;
const maxPages = 200;
const searchPageLimit = 100;

// 分类：id → 查询词 + 排序。id 一经发布不再改动。
const categoryTable = [
  { id: "latest", name: "最新上传", query: "all", order: "latest" },
  { id: "week", name: "本周热门", query: "all", order: "top-weekly", rank: true },
  { id: "month", name: "本月热门", query: "all", order: "top-monthly", rank: true },
  { id: "popular", name: "最受欢迎", query: "all", order: "most-popular", rank: true },
  { id: "rated", name: "好评最多", query: "all", order: "top-rated" },
  { id: "hd", name: "高清 1080P", query: "1080p", order: "latest" },
];

const categoriesCacheKey = "categories";
const categoriesCacheTTL = 12 * 3600 * 1000;

function clean(text) {
  return String(text === null || text === undefined ? "" : text).replace(/\s+/g, " ").trim();
}

function message(error) {
  const text = error && error.message ? String(error.message) : String(error);
  return text.length > 160 ? text.slice(0, 160) : text;
}

function fetchJson(url) {
  const response = host.fetch({
    url: url,
    method: "GET",
    headers: { "User-Agent": desktopUA, Referer: site + "/", Accept: "application/json" },
    timeoutMs: 18000,
    limit: 4 * 1024 * 1024,
    followRedirects: true,
    anyStatus: true,
  });
  if (response.status < 200 || response.status >= 300) {
    throw new Error(siteName + "接口返回 HTTP " + response.status);
  }
  const body = String(response.body || "");
  try {
    return JSON.parse(host.preserveIntegers(body));
  } catch (error) {
    throw new Error(siteName + "接口响应不是合法 JSON");
  }
}

function apiPath(query, order, page) {
  return site + "/api/v2/video/search/?query=" + encodeURIComponent(query) +
    "&order=" + encodeURIComponent(order) +
    "&per_page=" + pageSize + "&page=" + page +
    "&thumbsize=big&format=json";
}

// 站点条目 → 剧集对象。sourceId 用站点视频 id（不含冒号）。
function dramaOf(row) {
  if (!row) return null;
  const id = clean(row.id);
  const title = clean(row.title);
  if (id === "" || title === "") return null;
  const thumb = row.default_thumb || {};
  const cover = clean(thumb.src);
  const tags = clean(row.keywords).split(",").map(clean).filter(Boolean).slice(0, 8);
  const drama = {
    id: host.dramaId(id),
    source: host.source,
    sourceId: id,
    title: title,
    badge: clean(row.length_min),
  };
  if (cover !== "") drama.cover = cover;
  if (tags.length > 0) drama.tags = tags;
  return drama;
}

function listOf(data, current) {
  const rows = data && Array.isArray(data.videos) ? data.videos : [];
  const items = [];
  const seen = {};
  for (const row of rows) {
    const drama = dramaOf(row);
    if (!drama) continue;
    if (seen[drama.sourceId]) continue;
    seen[drama.sourceId] = true;
    items.push(drama);
  }
  const totalPages = Number(data && data.total_pages) || 0;
  let hasMore = totalPages > 0 ? current < totalPages : items.length > 0;
  if (items.length === 0) hasMore = false;
  return { items: items, hasMore: hasMore };
}

function categoryOf(id) {
  const key = clean(id);
  for (const entry of categoryTable) if (entry.id === key) return entry;
  return categoryTable[0];
}

function categories(force) {
  const cached = force === true ? null : host.cacheGet(categoriesCacheKey);
  if (cached !== null) {
    try {
      const parsed = JSON.parse(cached);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    } catch (error) { /* 缓存损坏时重建 */ }
  }
  const items = categoryTable.map((entry) => ({ id: entry.id, name: entry.name }));
  try { host.cacheSet(categoriesCacheKey, JSON.stringify(items), categoriesCacheTTL); }
  catch (error) { host.log(siteName + "分类缓存写入失败：" + message(error)); }
  return items;
}

function validCategory(category) {
  const key = clean(category);
  if (key === "") return true;
  for (const entry of categoryTable) if (entry.id === key) return true;
  return false;
}

function catalogPage(page, category) {
  const current = Math.max(1, Math.floor(Number(page) || 1));
  if (current > maxPages) return { items: [], hasMore: false };
  const entry = categoryOf(category);
  const data = fetchJson(apiPath(entry.query, entry.order, current));
  return listOf(data, current);
}

function search(page, query) {
  const keyword = clean(query);
  if (keyword === "") return { items: [], hasMore: false };
  const current = Math.max(1, Math.floor(Number(page) || 1));
  if (current > searchPageLimit) return { items: [], hasMore: false };
  const data = fetchJson(apiPath(keyword, "latest", current));
  return listOf(data, current);
}

function detail(sourceId) {
  const id = clean(sourceId);
  if (id === "") throw new Error(siteName + "影片 ID 为空");
  const data = fetchJson(site + "/api/v2/video/id/?id=" + encodeURIComponent(id) + "&thumbsize=big&format=json");
  const drama = dramaOf(data);
  if (!drama) throw new Error(siteName + "找不到这部影片，可能已下架");
  const pageUrl = clean(data.url) || site + "/video-" + id + "/";
  const chapters = [{
    id: host.chapterId(id, "main"),
    source: host.source,
    title: drama.title,
    currentEpisode: 1,
    pageUrl: pageUrl,
    referer: site + "/",
  }];
  drama.totalEpisode = 1;
  drama.intro = clean(data.description);
  return { drama: drama, chapters: chapters };
}

// 播放页里的 hash → base36 摘要，作为 /xhr/video 的鉴权参数
function hashToken(hash) {
  const value = clean(hash);
  if (value.length !== 32) return "";
  let out = "";
  for (let i = 0; i < 32; i += 8) {
    let number = 0;
    for (let k = 0; k < 8; k++) number = number * 16 + parseInt(value.charAt(i + k), 16);
    let text = "";
    while (number > 0) {
      text = "0123456789abcdefghijklmnopqrstuvwxyz".charAt(number % 36) + text;
      number = Math.floor(number / 36);
    }
    out += text === "" ? "0" : text;
  }
  return out;
}

function resolveMedia(task) {
  const chapter = (task && task.chapter) || {};
  const parts = clean(chapter.id).split(":");
  const sourceId = parts.length >= 2 ? clean(parts[1]) : "";
  if (sourceId === "") throw new Error(siteName + "播放信息无效，请刷新详情");
  const pageUrl = clean(chapter.pageUrl) || site + "/video-" + encodeURIComponent(sourceId) + "/";

  const page = host.fetch({
    url: pageUrl,
    method: "GET",
    headers: { "User-Agent": desktopUA, Referer: site + "/" },
    timeoutMs: 20000,
    limit: 4 * 1024 * 1024,
    followRedirects: true,
    anyStatus: true,
  });
  if (page.status < 200 || page.status >= 300) {
    throw new Error(siteName + "播放页返回 HTTP " + page.status);
  }
  const html = String(page.body || "");
  const hash = /EP\.video\.player\.hash\s*=\s*'([0-9a-f]{32})'/i.exec(html);
  if (!hash) throw new Error(siteName + "播放页里没有播放器 hash，源可能已失效");
  const token = hashToken(hash[1]);
  const vidMatch = /EP\.video\.player\.vid\s*=\s*'([^']+)'/i.exec(html);
  const vid = vidMatch ? vidMatch[1] : sourceId;

  const xhr = site + "/xhr/video/" + encodeURIComponent(vid) +
    "?hash=" + encodeURIComponent(token) +
    "&device=generic&domain=www.eporner.com&fallback=false&embed=false" +
    "&supportedFormats=hls,mp4&tech=Html5";
  const payload = fetchJson(xhr);
  const sources = payload && payload.sources ? payload.sources : {};
  const credentials = { referer: site + "/", origin: site, userAgent: desktopUA };

  const variants = [];
  const seen = {};
  const push = (url, height) => {
    const value = clean(url);
    if (value === "" || !/^https:\/\//i.test(value) || seen[value]) return;
    seen[value] = true;
    variants.push({ url: value, quality: Number(height) || 0 });
  };

  const hls = sources.hls || {};
  for (const key in hls) {
    const entry = hls[key] || {};
    push(entry.src, entry.height || 0);
  }
  const mp4 = sources.mp4 || {};
  for (const key in mp4) {
    const entry = mp4[key] || {};
    const matched = /(\d{3,4})p/i.exec(key);
    const height = matched ? parseInt(matched[1], 10) : Number(entry.height) || 0;
    push(entry.src, height);
  }
  if (variants.length === 0) throw new Error(siteName + "未返回可用播放源");

  variants.sort((a, b) => b.quality - a.quality);
  const lines = variants.map((variant) => ({
    url: variant.url,
    quality: variant.quality,
    referer: site + "/",
    credentials: credentials,
  }));
  const media = Object.assign({}, lines[0], { variants: lines });
  const duration = Number(payload.duration) || 0;
  if (duration > 0) media.durationMs = Math.round(duration * 1000);
  return media;
}

module.exports = {
  categories: categories,
  validCategory: validCategory,
  catalogPage: catalogPage,
  detail: detail,
  resolveMedia: resolveMedia,
  search: search,
};

\n