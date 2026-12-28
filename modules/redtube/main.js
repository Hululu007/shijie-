// RedTube 站源模块
// 形态：HTML 列表页（video_block_wrapper 卡片）+ JSON 里的 mediaDefinitions 播放源
// 取流：详情页 mediaDefinitions → /media/hls?s=… 二次请求 → 真实 m3u8 / mp4
// 移植自 iDuanJu idj1 插件 com.idj.bundled.redtube，按视界模块契约改写为同步导出
"use strict";

const siteName = "RedTube";
const site = "https://www.redtube.com";
const desktopUA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
  "(KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

const maxPages = 200;
const searchPageLimit = 100;

// 分类：站点公开列表入口
const categoryTable = [
  { id: "hot", name: "热门", path: "/hot", rank: true },
  { id: "viewed", name: "最多观看", path: "/mostviewed", rank: true },
  { id: "top", name: "高分", path: "/top", rank: true },
];

function unescapeHtml(text) {
  return String(text === null || text === undefined ? "" : text)
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&#x27;/gi, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .replace(/\\\//g, "/");
}

function clean(text) {
  return unescapeHtml(text).replace(/\s+/g, " ").trim();
}

function message(error) {
  const text = error && error.message ? String(error.message) : String(error);
  return text.length > 160 ? text.slice(0, 160) : text;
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

// 从页面里截出完整的 JSON 数组/对象文本（站点把播放源塞在 mediaDefinitions 里）
function balancedText(text, marker, open, close) {
  const at = text.indexOf(marker);
  if (at < 0) return "";
  const start = text.indexOf(open, at + marker.length);
  if (start < 0) return "";
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < text.length; i++) {
    const ch = text.charAt(i);
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === open) depth++;
    else if (ch === close) {
      depth--;
      if (depth === 0) return text.slice(start, i + 1);
    }
  }
  return "";
}

function absolute(base, value) {
  const text = clean(value);
  if (text === "") return "";
  if (text.indexOf("//") === 0) return "https:" + text;
  if (/^https?:\/\//i.test(text)) return text;
  return host.resolveUrl(base, text);
}

// 列表页卡片
function parseList(html, page) {
  const items = [];
  const seen = {};
  const chunks = html.split("video_block_wrapper").slice(1);
  for (const chunk of chunks) {
    const card = chunk.slice(0, 9000);
    const idMatched = /href="\/(\d{5,})"/.exec(card);
    if (!idMatched) continue;
    const id = idMatched[1];
    if (seen[id]) continue;

    const titleMatched = /<a[^>]*class="[^"]*video_link[^"]*"[^>]*>\s*<span class="video_title">([^<]{1,200})/i.exec(card) ||
      /title="([^"]{1,200})"/.exec(card);
    const title = titleMatched ? clean(titleMatched[1]) : "";
    if (title === "") continue;

    const coverMatched = /data-srcset="(https:\/\/[^"]+?)(\s+\d+x)?(?:"|,)/.exec(card) ||
      /data-src="(https:\/\/[^"]+?\.(?:jpg|jpeg|webp)[^"]*)"/i.exec(card);
    const durationMatched = /class="video-properties tm_video_duration">\s*([0-9:]+)/i.exec(card);

    seen[id] = true;
    const drama = {
      id: host.dramaId(id),
      source: host.source,
      sourceId: id,
      title: title,
    };
    if (coverMatched) {
      const cover = absolute(site + "/", coverMatched[1]);
      if (cover !== "") drama.cover = cover;
    }
    if (durationMatched) drama.badge = clean(durationMatched[1]);
    items.push(drama);
  }
  const hasMore = items.length > 0 && html.indexOf("page=" + (page + 1)) >= 0;
  return { items: items, hasMore: hasMore };
}

function categoryOf(id) {
  const key = clean(id);
  for (const entry of categoryTable) if (entry.id === key) return entry;
  return categoryTable[0];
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

function catalogPage(page, category) {
  const current = Math.max(1, Math.floor(Number(page) || 1));
  if (current > maxPages) return { items: [], hasMore: false };
  const entry = categoryOf(category);
  const url = site + entry.path + (current > 1 ? "?page=" + current : "");
  const loaded = fetchPage(url, site + entry.path);
  return parseList(loaded.body, current);
}

function search(page, query) {
  const keyword = clean(query);
  if (keyword === "") return { items: [], hasMore: false };
  const current = Math.max(1, Math.floor(Number(page) || 1));
  if (current > searchPageLimit) return { items: [], hasMore: false };
  const url = site + "/?search=" + encodeURIComponent(keyword) + (current > 1 ? "&page=" + current : "");
  const loaded = fetchPage(url, site + "/");
  return parseList(loaded.body, current);
}

function detail(sourceId) {
  const id = clean(sourceId);
  if (id === "") throw new Error(siteName + "影片 ID 为空");
  const loaded = fetchPage(site + "/" + encodeURIComponent(id), site + "/");
  const html = loaded.body;
  const titleMatched = /property="og:title"[^>]*content="([^"]*)"/i.exec(html);
  const coverMatched = /property="og:image"[^>]*content="([^"]*)"/i.exec(html);
  const descMatched = /property="og:description"[^>]*content="([^"]*)"/i.exec(html);
  const title = titleMatched ? clean(titleMatched[1]) : id;
  const drama = {
    id: host.dramaId(id),
    source: host.source,
    sourceId: id,
    title: title,
    totalEpisode: 1,
  };
  if (coverMatched) {
    const cover = absolute(loaded.url, coverMatched[1]);
    if (cover !== "") drama.cover = cover;
  }
  if (descMatched) drama.intro = clean(descMatched[1]);
  const chapters = [{
    id: host.chapterId(id, "main"),
    source: host.source,
    title: title,
    currentEpisode: 1,
    pageUrl: loaded.url,
    referer: site + "/",
  }];
  return { drama: drama, chapters: chapters };
}

// 站点的 height 字段不可信（恒为 404），真实清晰度在 quality 字段（720/1080…）
function qualityOf(entry) {
  const text = clean(entry && entry.quality);
  const matched = /(\d{3,4})/.exec(text);
  if (matched) return parseInt(matched[1], 10);
  const height = Number(entry && entry.height) || 0;
  return height >= 100 && height < 5000 ? height : 0;
}

// mediaDefinitions 里的 remote 项要先请求一次拿到真实地址
function resolveDefinition(entry, referer) {
  const raw = clean(entry && entry.videoUrl);
  if (raw === "") return [];
  const direct = absolute(referer, raw);
  const isRemote = entry.remote === true || (direct.indexOf(".m3u8") < 0 && direct.indexOf(".mp4") < 0);
  if (!isRemote) {
    if (!/^https:\/\//i.test(direct)) return [];
    return [{
      url: direct,
      quality: qualityOf(entry),
      format: entry.format === "hls" || direct.indexOf(".m3u8") >= 0 ? "hls" : "mp4",
    }];
  }
  let payload;
  try {
    const response = host.fetch({
      url: direct,
      method: "GET",
      headers: { "User-Agent": desktopUA, Referer: site + "/", Accept: "application/json" },
      timeoutMs: 12000,
      limit: 2 * 1024 * 1024,
      followRedirects: true,
      anyStatus: true,
    });
    if (response.status < 200 || response.status >= 300) return [];
    payload = JSON.parse(String(response.body || ""));
  } catch (error) {
    return [];
  }
  const rows = Array.isArray(payload) ? payload : [payload];
  const out = [];
  for (const row of rows) {
    if (!row || (row.format !== "hls" && row.format !== "mp4")) continue;
    const url = absolute(referer, row.videoUrl);
    if (!/^https:\/\//i.test(url)) continue;
    out.push({
      url: url,
      quality: qualityOf(row),
      format: row.format === "hls" || url.indexOf(".m3u8") >= 0 ? "hls" : "mp4",
    });
  }
  return out;
}

function resolveMedia(task) {
  const chapter = (task && task.chapter) || {};
  const parts = clean(chapter.id).split(":");
  const sourceId = parts.length >= 2 ? clean(parts[1]) : "";
  if (sourceId === "") throw new Error(siteName + "播放信息无效，请刷新详情");
  const pageUrl = clean(chapter.pageUrl) || site + "/" + encodeURIComponent(sourceId);
  const loaded = fetchPage(pageUrl, site + "/");

  const raw = balancedText(loaded.body, '"mediaDefinitions"', "[", "]");
  if (raw === "") throw new Error(siteName + "页面里没有播放源（可能需要验证或地区受限）");
  let definitions;
  try {
    definitions = JSON.parse(raw);
  } catch (error) {
    throw new Error(siteName + "播放源解析失败");
  }
  const rows = Array.isArray(definitions) ? definitions : [definitions];

  const variants = [];
  const seen = {};
  for (const entry of rows) {
    if (!entry) continue;
    if (entry.format !== "hls" && entry.format !== "mp4") continue;
    if (clean(entry.videoUrl).indexOf("premium") >= 0) continue;
    for (const line of resolveDefinition(entry, loaded.url)) {
      if (seen[line.url]) continue;
      seen[line.url] = true;
      variants.push(line);
    }
  }
  if (variants.length === 0) throw new Error(siteName + "没有解析到可播放的地址");

  variants.sort((a, b) => {
    const hlsFirst = (b.format === "hls" ? 1 : 0) - (a.format === "hls" ? 1 : 0);
    if (hlsFirst !== 0) return hlsFirst;
    return (b.quality || 0) - (a.quality || 0);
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
