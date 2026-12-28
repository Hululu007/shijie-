// Iwara 站源模块
// 形态：官方公开 JSON API（api.iwara.tv），无需登录即可浏览与搜索
// 取流：/video/{id} → fileUrl → 带 X-Version 头请求 → 清晰度列表
//        X-Version = sha1("<fileId>_<expires>_mSvL05GfEmeEmsEYfGCnVpEjYgTJraJN")
// 移植自 iDuanJu idj1 插件 com.iduanju.hp.iwara，按视界模块契约改写为同步导出
"use strict";

const siteName = "Iwara";
const site = "https://www.iwara.tv";
const api = "https://api.iwara.tv";
const desktopUA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
  "(KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

const pageSize = 20;
const maxPages = 100;
const searchPageLimit = 50;
const mediaSecret = "mSvL05GfEmeEmsEYfGCnVpEjYgTJraJN";

// 分级：站点只认 general 与 ecchi 两档（其它值会回落到默认集）
const ratingTable = [
  { id: "general", name: "全年龄" },
  { id: "ecchi", name: "擦边" },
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

// ---------- 纯 JS SHA-1（视界 host 没有 sha1） ----------
function sha1Hex(text) {
  const utf8 = host.utf8Encode(text);
  const length = utf8.length;
  const words = [];
  for (let i = 0; i < length; i++) {
    words[i >> 2] = (words[i >> 2] || 0) | (utf8[i] << (24 - (i % 4) * 8));
  }
  words[length >> 2] = (words[length >> 2] || 0) | (0x80 << (24 - (length % 4) * 8));
  const totalWords = (((length + 8) >> 6) + 1) * 16;
  words[totalWords - 1] = length * 8;

  let h0 = 0x67452301;
  let h1 = 0xefcdab89;
  let h2 = 0x98badcfe;
  let h3 = 0x10325476;
  let h4 = 0xc3d2e1f0;
  const w = new Array(80);
  const rotate = (value, shift) => (value << shift) | (value >>> (32 - shift));

  for (let block = 0; block < totalWords; block += 16) {
    for (let i = 0; i < 16; i++) w[i] = words[block + i] || 0;
    for (let i = 16; i < 80; i++) {
      w[i] = rotate(w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16], 1);
    }
    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    for (let i = 0; i < 80; i++) {
      let f;
      let k;
      if (i < 20) {
        f = (b & c) | (~b & d);
        k = 0x5a827999;
      } else if (i < 40) {
        f = b ^ c ^ d;
        k = 0x6ed9eba1;
      } else if (i < 60) {
        f = (b & c) | (b & d) | (c & d);
        k = 0x8f1bbcdc;
      } else {
        f = b ^ c ^ d;
        k = 0xca62c1d6;
      }
      const temp = (rotate(a, 5) + f + e + k + w[i]) | 0;
      e = d;
      d = c;
      c = rotate(b, 30);
      b = a;
      a = temp;
    }
    h0 = (h0 + a) | 0;
    h1 = (h1 + b) | 0;
    h2 = (h2 + c) | 0;
    h3 = (h3 + d) | 0;
    h4 = (h4 + e) | 0;
  }
  const hex = (value) => {
    let out = (value >>> 0).toString(16);
    while (out.length < 8) out = "0" + out;
    return out;
  };
  return hex(h0) + hex(h1) + hex(h2) + hex(h3) + hex(h4);
}

// ---------- 网络 ----------
function fetchJson(url, headers) {
  const response = host.fetch({
    url: url,
    method: "GET",
    headers: Object.assign({ "User-Agent": desktopUA, Accept: "application/json" }, headers || {}),
    timeoutMs: 25000,
    limit: 4 * 1024 * 1024,
    followRedirects: true,
    anyStatus: true,
  });
  if (response.status === 403) {
    throw new Error(siteName + "接口返回 403，站点可能需要浏览器验证");
  }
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

function apiUrl(path, params) {
  const parts = [];
  for (const key in params) {
    const value = params[key];
    if (value === undefined || value === null || value === "") continue;
    parts.push(encodeURIComponent(key) + "=" + encodeURIComponent(String(value)));
  }
  return api + path + (parts.length ? "?" + parts.join("&") : "");
}

// ---------- 条目 ----------
function coverOf(fileId) {
  if (fileId === "") return "";
  return "https://files.iwara.tv/image/thumbnail/" + encodeURIComponent(fileId) + "/thumbnail-00.jpg";
}

function dramaOf(row) {
  if (!row) return null;
  const id = clean(row.id);
  const title = clean(unescapeHtml(row.title));
  if (id === "" || title === "") return null;
  const file = row.file || {};
  const drama = {
    id: host.dramaId(id),
    source: host.source,
    sourceId: id,
    title: title,
  };
  const cover = coverOf(clean(file.id));
  if (cover !== "") drama.cover = cover;
  const user = row.user || {};
  const nickname = clean(user.name) || clean(user.username);
  if (nickname !== "") drama.remark = nickname;
  const rating = clean(row.rating);
  if (rating !== "") drama.categoryName = rating;
  const views = Number(row.numViews) || 0;
  if (views > 0) drama.views = String(views);
  const likes = Number(row.numLikes) || 0;
  if (likes > 0) drama.heat = String(likes);
  const tags = [];
  const list = Array.isArray(row.tags) ? row.tags : [];
  for (const tag of list) {
    if (!tag) continue;
    const name = clean(tag.name || tag.id);
    if (name !== "") tags.push(name);
    if (tags.length >= 8) break;
  }
  if (tags.length > 0) drama.tags = tags;
  return drama;
}

function listOf(data, current) {
  const rows = data && Array.isArray(data.results) ? data.results : [];
  const items = [];
  const seen = {};
  for (const row of rows) {
    const drama = dramaOf(row);
    if (!drama) continue;
    if (seen[drama.sourceId]) continue;
    seen[drama.sourceId] = true;
    items.push(drama);
  }
  const hasMore = items.length >= pageSize;
  return { items: items, hasMore: hasMore && current < maxPages };
}

// ---------- 分类 ----------
function categories(force) {
  const items = [
    { id: "popular", name: "热门" },
    { id: "latest", name: "最新" },
    { id: "trending", name: "本周热门" },
    { id: "likes", name: "最多点赞" },
  ];
  for (const entry of ratingTable) items.push({ id: "rating:" + entry.id, name: entry.name });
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
  for (const entry of categories(false)) if (entry.id === key) return true;
  return false;
}

function catalogPage(page, category) {
  const current = Math.max(1, Math.floor(Number(page) || 1));
  if (current > maxPages) return { items: [], hasMore: false };
  const key = clean(category) || "popular";
  let sort = "views";
  let rating = "";
  if (key === "latest") sort = "date";
  else if (key === "trending") sort = "trending";
  else if (key === "likes") sort = "likes";
  else if (key.indexOf("rating:") === 0) {
    sort = "views";
    rating = key.slice(7);
  }
  const url = apiUrl("/videos", { sort: sort, rating: rating, page: current - 1, limit: pageSize });
  return listOf(fetchJson(url), current);
}

function search(page, query) {
  const keyword = clean(query);
  if (keyword === "") return { items: [], hasMore: false };
  const current = Math.max(1, Math.floor(Number(page) || 1));
  if (current > searchPageLimit) return { items: [], hasMore: false };
  const url = apiUrl("/search", { type: "videos", query: keyword.slice(0, 100), page: current - 1, limit: pageSize });
  return listOf(fetchJson(url), current);
}

function suggestions(query) {
  const keyword = clean(query);
  if (keyword === "") return [];
  try {
    const data = fetchJson(apiUrl("/search", { type: "videos", query: keyword.slice(0, 100), page: 0, limit: 10 }));
    const rows = data && Array.isArray(data.results) ? data.results : [];
    const out = [];
    for (const row of rows) {
      const title = clean(unescapeHtml(row && row.title));
      if (title === "") continue;
      out.push(title);
      if (out.length >= 10) break;
    }
    return out;
  } catch (error) {
    return [];
  }
}

// ---------- 详情与取流 ----------
function detail(sourceId) {
  const id = clean(sourceId);
  if (!/^[A-Za-z0-9]{8,32}$/.test(id)) throw new Error(siteName + "影片 ID 无效");
  const data = fetchJson(api + "/video/" + encodeURIComponent(id));
  const drama = dramaOf(data);
  if (!drama) throw new Error(siteName + "找不到这部影片，可能已下架");
  const body = clean(unescapeHtml(data.body));
  if (body !== "") drama.intro = body;
  const views = Number(data.numViews) || 0;
  if (views > 0) drama.views = String(views);
  const chapters = [{
    id: host.chapterId(id, "main"),
    source: host.source,
    title: drama.title,
    currentEpisode: 1,
    pageUrl: site + "/video/" + id + "/" + clean(data.slug),
    referer: site + "/",
  }];
  drama.totalEpisode = 1;
  return { drama: drama, chapters: chapters };
}

// 从 fileUrl 里取 fileId 与 expires
function mediaParams(fileUrl) {
  const url = String(fileUrl || "");
  const path = url.split("?")[0];
  const segment = path.replace(/\/+$/, "").split("/").pop() || "";
  const matched = /[?&]expires=(\d+)/.exec(url);
  const expires = matched ? matched[1] : "";
  if (segment === "" || expires === "") return null;
  return { segment: segment, expires: expires };
}

function resolveMedia(task) {
  const chapter = (task && task.chapter) || {};
  const parts = clean(chapter.id).split(":");
  const id = parts.length >= 2 ? clean(parts[1]) : "";
  if (!/^[A-Za-z0-9]{8,32}$/.test(id)) throw new Error(siteName + "播放信息无效，请刷新详情");

  const data = fetchJson(api + "/video/" + encodeURIComponent(id));
  const fileUrl = clean(data.fileUrl);
  if (fileUrl === "") throw new Error(siteName + "该影片没有可播放地址");

  const params = mediaParams(fileUrl);
  if (params === null) throw new Error(siteName + "播放地址格式异常");

  const version = sha1Hex(params.segment + "_" + params.expires + "_" + mediaSecret);
  const listing = fetchJson(fileUrl, { "X-Version": version });
  const rows = Array.isArray(listing) ? listing : [listing];

  const variants = [];
  const seen = {};
  for (const row of rows) {
    if (!row) continue;
    const src = row.src || {};
    const raw = clean(src.view) || clean(src.download) || clean(row.url);
    if (raw === "") continue;
    const url = raw.indexOf("//") === 0 ? "https:" + raw : raw;
    if (!/^https:\/\//i.test(url) || seen[url]) continue;
    seen[url] = true;
    const label = clean(row.name) || clean(row.quality);
    const matched = /(\d{2,4})/.exec(label);
    variants.push({
      url: url,
      quality: matched ? parseInt(matched[1], 10) : 0,
      label: label,
    });
  }
  if (variants.length === 0) throw new Error(siteName + "没有解析到可播放地址");

  variants.sort((a, b) => b.quality - a.quality);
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
  suggestions: suggestions,
};
