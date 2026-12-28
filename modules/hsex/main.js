// 好色TV（片吧365）站源模块
// 形态：自研静态站（Bootstrap 主题），国内直连可用
//   分类  /{list}-1.htm（list = 5min / hot / list / long / top / top7）
//   排序  ?sort=new / ?sort=hot
//   详情  /video-{id}.htm
//   取流  详情页 player.centercdn.top/player.html?video_url=... 里带真实 m3u8
// 说明：站点把真实地址放在播放器的 video_url 参数里，需要从 HTML 实体中还原。
"use strict";

const siteName = "好色TV";
const site = "https://hsex02.cc";
const desktopUA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
  "(KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

const maxPages = 500;
const searchPageLimit = 50;

// 分类
const categoryTable = [
  { id: "5min", name: "最新短片" },
  { id: "hot", name: "热门" },
  { id: "list", name: "全部" },
  { id: "long", name: "长片" },
  { id: "top", name: "排行榜" },
  { id: "top7", name: "周榜" },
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
    .replace(/\\\//g, "/");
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
      "Accept-Language": "zh-CN,zh;q=0.9",
    },
    timeoutMs: 25000,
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

// 列表卡片：<a href="video-{id}.htm"><div class="image" style="background-image: url('封面')" title="片名">
// 卡片里背景图可能出现在链接之前，所以按 video-{id} 定位后再取附近的封面与标题。
function parseList(html) {
  const items = [];
  const seen = {};
  const linkRe = /href="video-(\d+)\.htm"/g;
  let matched = linkRe.exec(html);
  while (matched !== null) {
    const id = matched[1];
    if (!seen[id]) {
      const block = html.slice(Math.max(0, matched.index - 500), matched.index + 700);
      const coverMatched = /background-image:\s*url\('([^']+)'\)/.exec(block);
      const titleMatched = /title="([^"]{1,120})"/.exec(block);
      const title = titleMatched ? clean(unescapeHtml(titleMatched[1])) : "";
      if (title !== "") {
        seen[id] = true;
        const drama = {
          id: host.dramaId(id),
          source: host.source,
          sourceId: id,
          title: title,
        };
        if (coverMatched) {
          const cover = unescapeHtml(coverMatched[1]);
          if (/^https:\/\//i.test(cover)) drama.cover = cover;
        }
        items.push(drama);
      }
    }
    matched = linkRe.exec(html);
  }
  // 时长
  const durations = {};
  const durRe = /href="video-(\d+)\.htm"[\s\S]{0,400}?<var class="duration">\s*([0-9:]+)/g;
  let dur = durRe.exec(html);
  while (dur !== null) {
    durations[dur[1]] = clean(dur[2]);
    dur = durRe.exec(html);
  }
  for (const item of items) {
    if (durations[item.sourceId]) item.badge = durations[item.sourceId];
  }
  return items;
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
  try { host.cacheSet("categories", JSON.stringify(items), 24 * 3600 * 1000); }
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
  const key = clean(category) || categoryTable[0].id;
  if (!validCategory(key)) return { items: [], hasMore: false };
  const url = site + "/" + key + "_list-" + current + ".htm";
  const loaded = fetchPage(url, site + "/");
  const items = parseList(loaded.body);
  return { items: items, hasMore: items.length > 0 };
}

function search(page, query) {
  const keyword = clean(query);
  if (keyword === "") return { items: [], hasMore: false };
  const current = Math.max(1, Math.floor(Number(page) || 1));
  if (current > searchPageLimit) return { items: [], hasMore: false };
  const url = site + "/search/" + encodeURIComponent(keyword) + "/";
  const loaded = fetchPage(url, site + "/");
  const items = parseList(loaded.body);
  return { items: items, hasMore: items.length > 0 && current === 1 };
}

// 还原 URL 里的百分号编码
function decodeUrl(text) {
  const value = String(text || "");
  try {
    return decodeURIComponent(value);
  } catch (error) {
    return value.replace(/%3A/gi, ":").replace(/%2F/gi, "/").replace(/%3F/gi, "?").replace(/%26/gi, "&");
  }
}

function detail(sourceId) {
  const id = clean(sourceId);
  if (!/^\d+$/.test(id)) throw new Error(siteName + "影片 ID 无效");
  const loaded = fetchPage(site + "/video-" + id + ".htm", site + "/");
  const html = loaded.body;

  let title = "";
  const t = /<title>([^<]*)<\/title>/i.exec(html);
  if (t) title = clean(unescapeHtml(t[1]).split(" - ")[0]);
  if (title === "") {
    const h1 = /<h[12][^>]*>([\s\S]{0,120}?)<\/h[12]>/i.exec(html);
    if (h1) title = clean(unescapeHtml(h1[1]));
  }
  if (title === "") throw new Error(siteName + "详情页解析失败，可能已下架");

  const posterMatched = /poster_url=([^&"']+)/.exec(html);
  const poster = posterMatched ? decodeUrl(unescapeHtml(posterMatched[1])) : "";

  const descMatched = /<div class="panel-body[^>]*>([\s\S]{0,2000}?)<\/div>/i.exec(html);

  const drama = {
    id: host.dramaId(id),
    source: host.source,
    sourceId: id,
    title: title,
    totalEpisode: 1,
  };
  if (poster !== "" && /^https:\/\//i.test(poster)) drama.cover = poster;
  if (descMatched) drama.intro = clean(unescapeHtml(descMatched[1]));

  const chapters = [{
    id: host.chapterId(id, "main"),
    source: host.source,
    title: title,
    currentEpisode: 1,
    pageUrl: site + "/video-" + id + ".htm",
    referer: site + "/",
  }];
  return { drama: drama, chapters: chapters };
}

function resolveMedia(task) {
  const chapter = (task && task.chapter) || {};
  const parts = clean(chapter.id).split(":");
  const id = parts.length >= 2 ? clean(parts[1]) : "";
  if (!/^\d+$/.test(id)) throw new Error(siteName + "播放信息无效，请刷新详情");
  const pageUrl = clean(chapter.pageUrl) || site + "/video-" + id + ".htm";
  const loaded = fetchPage(pageUrl, site + "/");
  const html = loaded.body;

  // 真实地址在播放器的 video_url 参数里
  const matched = /video_url=([^&"']+)/.exec(html);
  if (!matched) throw new Error(siteName + "播放页没有解析到播放地址");
  const url = decodeUrl(unescapeHtml(matched[1]));
  if (!/^https:\/\//i.test(url)) throw new Error(siteName + "播放地址不是有效的 HTTPS 地址");

  const credentials = { referer: site + "/", userAgent: desktopUA };
  const variants = [{ url: url, quality: 0, referer: site + "/", credentials: credentials }];
  const posterMatched = /poster_url=([^&"']+)/.exec(html);
  if (posterMatched) {
    const poster = decodeUrl(unescapeHtml(posterMatched[1]));
    if (/^https:\/\//i.test(poster)) {
      variants.push({ url: poster, quality: 0, referer: site + "/", credentials: credentials });
    }
  }
  return Object.assign({}, variants[0], { variants: variants });
}

module.exports = {
  categories: categories,
  validCategory: validCategory,
  catalogPage: catalogPage,
  detail: detail,
  resolveMedia: resolveMedia,
  search: search,
};
