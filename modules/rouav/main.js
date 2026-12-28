// rouAV 肉视频 站源模块
// 形态：苹果 CMS 改造版（自研模板），国内直连可用
//   分类  /vod/show/id/{tid}/page/{p}.html
//   剧集  /vodtype/{tid}.html
//   搜索  /vod/search.html?wd={关键词}
//   详情  /vodplay/{id}-{sid}-{nid}.html
// 取流（三跳）：
//   1. 详情页 player_aaaa.url 是 base64 密文，encrypt=2
//   2. 解密得到 {"ss":[[3,"/api/v/{key}"]]}
//   3. 请求 {站点}/api/v/{key} → {"video":{"videoUrl":"https://rou07.com/api/hls/{key}"}}
//   4. 拉 rou07 的清单与分片时 Referer 必须是 https://rou07.com/，否则 403
// 说明：rou07 的分片是 .png 图片序列（10 秒一片），单片体积较大，播放走 HLS 即可。
"use strict";

const siteName = "rouAV肉视频";
const site = "https://rou123.ws";
const mediaHost = "https://rou07.com";
const desktopUA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
  "(KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

const maxPages = 300;
const searchPageLimit = 50;

// 分类
const categoryTable = [
  { id: "7", name: "国产AV" },
  { id: "3", name: "日本" },
  { id: "5", name: "探花" },
  { id: "6", name: "自拍流出" },
  { id: "4", name: "OnlyFans" },
  { id: "1", name: "其他" },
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

// 站点响应很不稳（实测同一路径在 2 秒到 98 秒之间波动），这里加重试。
function fetchPage(url, referer, attempt) {
  const round = attempt || 0;
  const response = host.fetch({
    url: url,
    method: "GET",
    headers: {
      "User-Agent": desktopUA,
      Referer: referer || site + "/",
      Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      "Accept-Language": "zh-CN,zh;q=0.9",
    },
    timeoutMs: 45000,
    limit: 8 * 1024 * 1024,
    followRedirects: true,
    anyStatus: true,
  });
  if (response.status < 200 || response.status >= 300) {
    if (round < 1) return fetchPage(url, referer, round + 1);
    throw new Error(siteName + "页面返回 HTTP " + response.status);
  }
  const body = String(response.body || "");
  if (body.length < 500) {
    if (round < 1) return fetchPage(url, referer, round + 1);
    throw new Error(siteName + "页面内容异常，源可能已失效");
  }
  return { body: body, url: response.url || url };
}

function fetchJson(url, referer) {
  const response = host.fetch({
    url: url,
    method: "GET",
    headers: {
      "User-Agent": desktopUA,
      Referer: referer || site + "/",
      Accept: "application/json",
    },
    timeoutMs: 20000,
    limit: 1024 * 1024,
    followRedirects: true,
    anyStatus: true,
  });
  if (response.status < 200 || response.status >= 300) {
    throw new Error(siteName + "取流接口返回 HTTP " + response.status);
  }
  try {
    return JSON.parse(String(response.body || ""));
  } catch (error) {
    throw new Error(siteName + "取流接口响应不是合法 JSON");
  }
}

// 列表卡片：<div class="movie-item"><a href="/vodplay/{id}-{sid}-{nid}.html" class="movie-link">
function parseList(html) {
  const items = [];
  const seen = {};
  const linkRe = /<a href="(\/vodplay\/(\d+)-\d+-\d+\.html)" class="movie-link">([\s\S]{0,1400}?)<\/a>/g;
  let matched = linkRe.exec(html);
  while (matched !== null) {
    const id = matched[2];
    const block = matched[3];
    if (!seen[id]) {
      const titleMatched = /<h3 class="movie-title">([\s\S]{1,120}?)<\/h3>/.exec(block);
      const posterMatched = /<img[^>]*class="thumbnail-poster"[^>]*src="([^"]+)"/.exec(block);
      const durationMatched = /<span class="movie-duration-span">([^<]{1,20})</.exec(block);
      const infoMatched = /<p class="movie-info">([\s\S]{1,120}?)<\/p>/.exec(block);
      const title = titleMatched ? clean(unescapeHtml(titleMatched[1])) : "";
      if (title !== "") {
        seen[id] = true;
        const drama = {
          id: host.dramaId(id),
          source: host.source,
          sourceId: id,
          title: title,
        };
        if (posterMatched) {
          const cover = unescapeHtml(posterMatched[1]);
          if (/^https:\/\//i.test(cover)) drama.cover = cover;
        }
        if (durationMatched) drama.badge = clean(durationMatched[1]);
        if (infoMatched) {
          const info = clean(unescapeHtml(infoMatched[1]));
          // 形如「分类 | 3小时前」，分类进 categoryName，时间进副标题
          const parts = info.split("|").map(clean);
          if (parts.length > 1) {
            drama.categoryName = parts[0];
            drama.remark = parts[1];
          } else if (parts.length === 1) {
            drama.remark = parts[0];
          }
        }
        items.push(drama);
      }
    }
    matched = linkRe.exec(html);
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
  const url = site + "/vod/show/id/" + encodeURIComponent(key) + "/page/" + current + ".html";
  const loaded = fetchPage(url, site + "/");
  const items = parseList(loaded.body);
  return { items: items, hasMore: items.length > 0 };
}

function search(page, query) {
  const keyword = clean(query);
  if (keyword === "") return { items: [], hasMore: false };
  const current = Math.max(1, Math.floor(Number(page) || 1));
  if (current > searchPageLimit) return { items: [], hasMore: false };
  const url = site + "/vod/search.html?wd=" + encodeURIComponent(keyword);
  const loaded = fetchPage(url, site + "/");
  const items = parseList(loaded.body);
  // 站点的搜索只有一页
  return { items: items, hasMore: items.length > 0 && current === 1 };
}

// player_aaaa 是完整 JSON
function playerObject(html) {
  const at = html.indexOf("player_aaaa");
  if (at < 0) return null;
  const start = html.indexOf("{", at);
  if (start < 0) return null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < html.length; i++) {
    const ch = html.charAt(i);
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === "{") depth++;
    else if (ch === "}") {
      depth--;
      if (depth === 0) {
        try {
          return JSON.parse(html.slice(start, i + 1));
        } catch (error) {
          return null;
        }
      }
    }
  }
  return null;
}

function detail(sourceId) {
  const id = clean(sourceId);
  if (!/^\d+$/.test(id)) throw new Error(siteName + "影片 ID 无效");
  const loaded = fetchPage(site + "/vodplay/" + id + "-1-1.html", site + "/");
  const html = loaded.body;

  let title = "";
  const h1 = /<h1[^>]*>([\s\S]{0,120}?)<\/h1>/i.exec(html);
  if (h1) title = clean(unescapeHtml(h1[1]));
  if (title === "") {
    const t = /<title>([^<]*)<\/title>/i.exec(html);
    if (t) title = clean(unescapeHtml(t[1]).split("在线播放")[0].split("第")[0]);
  }
  if (title === "") throw new Error(siteName + "详情页解析失败，可能已下架");

  const posterMatched = /<video[^>]*poster="([^"]+)"/i.exec(html) ||
    /<meta[^>]+property="og:image"[^>]+content="([^"]+)"/i.exec(html);
  const cover = posterMatched ? unescapeHtml(posterMatched[1]) : "";

  const descMatched = /<meta[^>]+name="description"[^>]+content="([^"]*)"/i.exec(html);

  const drama = {
    id: host.dramaId(id),
    source: host.source,
    sourceId: id,
    title: title,
    totalEpisode: 1,
  };
  if (cover !== "" && /^https:\/\//i.test(cover)) drama.cover = cover;
  if (descMatched) drama.intro = clean(unescapeHtml(descMatched[1]));

  const chapters = [{
    id: host.chapterId(id, "main"),
    source: host.source,
    title: title,
    currentEpisode: 1,
    pageUrl: site + "/vodplay/" + id + "-1-1.html",
    referer: site + "/",
  }];
  return { drama: drama, chapters: chapters };
}

// base64 解码 + JS unescape 语义（站点密文里带 %uXXXX 转义）
// 视界有 host.base64Decode / host.utf8Decode，但没有 unescape，这里自己处理。
function decodeBase64(text) {
  const bytes = host.base64Decode(String(text || ""));
  const raw = host.utf8Decode(bytes);
  return String(raw).replace(/%u([0-9a-fA-F]{4})/g, function (all, code) {
    return String.fromCharCode(parseInt(code, 16));
  }).replace(/%([0-9a-fA-F]{2})/g, function (all, code) {
    return String.fromCharCode(parseInt(code, 16));
  });
}

function resolveMedia(task) {
  const chapter = (task && task.chapter) || {};
  const parts = clean(chapter.id).split(":");
  const id = parts.length >= 2 ? clean(parts[1]) : "";
  if (!/^\d+$/.test(id)) throw new Error(siteName + "播放信息无效，请刷新详情");
  const pageUrl = clean(chapter.pageUrl) || site + "/vodplay/" + id + "-1-1.html";
  const loaded = fetchPage(pageUrl, site + "/");
  const player = playerObject(loaded.body);
  if (!player) throw new Error(siteName + "播放页没有解析到播放源");

  const encrypted = clean(player.url);
  if (encrypted === "") throw new Error(siteName + "该影片没有播放地址");

  // 站点的 url 是 base64 密文（player_aaaa.encrypt 有时写 0 有时写 2），
  // 解开后形如 {"ss":[[3,"/api/v/{key}"]]}；个别片子直接是明文路径。
  let apiPath = "";
  const decoded = decodeBase64(encrypted);
  let inner = null;
  try {
    inner = JSON.parse(decoded);
  } catch (error) {
    inner = null;
  }
  if (inner && Array.isArray(inner.ss) && inner.ss.length > 0 &&
      Array.isArray(inner.ss[0]) && inner.ss[0].length > 1) {
    apiPath = String(inner.ss[0][1]);
  } else if (encrypted.charAt(0) === "/") {
    apiPath = encrypted;
  }
  if (apiPath === "") throw new Error(siteName + "播放地址格式无法识别");

  // 第二跳：站点自己的取流接口
  const payload = fetchJson(site + apiPath, pageUrl);
  const video = payload && payload.video ? payload.video : null;
  if (!video || !video.videoUrl) throw new Error(siteName + "取流接口没有返回播放地址");
  const url = String(video.videoUrl).trim();
  if (!/^https:\/\//i.test(url)) throw new Error(siteName + "播放地址不是有效的 HTTPS 地址");

  // 第三跳：rou07 的清单与分片。
  // 实测 Referer 用站点域或 rou07 都能取到，带不带 Origin 都不影响；
  // 宿主会从 Referer 派生 Origin，这里给站点域，避免跨源。
  const credentials = {
    referer: site + "/",
    userAgent: desktopUA,
  };
  const variants = [{ url: url, quality: 0, referer: site + "/", credentials: credentials }];
  if (video.vttUrl) {
    const vtt = String(video.vttUrl).trim();
    if (/^https:\/\//i.test(vtt)) variants.push({ url: vtt, quality: 0, referer: site + "/", credentials: credentials });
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
