// /api/news — يجمع أخبار الكورة العربية من عدة مصادر ويرجّعها JSON واحد.
// بيشتغل كـ Cloudflare Pages Function (أو أي runtime بيوفر fetch وResponse).

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const MONTHS = {
  'يناير': 0, 'فبراير': 1, 'مارس': 2, 'أبريل': 3, 'ابريل': 3, 'مايو': 4, 'يونيو': 5,
  'يوليو': 6, 'أغسطس': 7, 'اغسطس': 7, 'سبتمبر': 8, 'أكتوبر': 9, 'اكتوبر': 9, 'نوفمبر': 10, 'ديسمبر': 11
};

function decodeEntities(text) {
  return String(text || '')
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCharCode(parseInt(code, 16)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripCdata(value) {
  return String(value || '').replace(/^<!\[CDATA\[/, '').replace(/\]\]>$/, '');
}

function parseArabicDate(text) {
  const match = String(text || '').match(/(\d{1,2})\s+([^\s\d]+)\s+(\d{4})\s+(\d{1,2}):(\d{2})\s*(ص|م)?/);
  if (!match) return 0;
  const day = Number(match[1]);
  const month = MONTHS[match[2]];
  const year = Number(match[3]);
  let hour = Number(match[4]);
  const minute = Number(match[5]);
  if (month === undefined) return 0;
  if (match[6] === 'م' && hour < 12) hour += 12;
  if (match[6] === 'ص' && hour === 12) hour = 0;
  return Date.UTC(year, month, day, hour - 2, minute);
}

function textOf(html) {
  return decodeEntities(String(html || '').replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
}

const BOILERPLATE = /^(اقرأ|تابع|شاهد|موضوعات|الأكثر قراءة|اقرأ أيضاً|اقرأ أيضا|المصدر|إعلان|اضغط|شارك|تعليقات|newsletter)/i;

function extractParagraphs(html) {
  let body = String(html || '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<(nav|header|footer|aside|form|iframe|svg)[\s\S]*?<\/\1>/gi, ' ');
  const article = body.match(/<article[\s\S]*?<\/article>/i) || body.match(/<main[\s\S]*?<\/main>/i);
  const block = article ? article[0] : body;
  const paragraphs = [];
  const re = /<p[^>]*>([\s\S]*?)<\/p>/gi;
  let match;
  while ((match = re.exec(block)) !== null) {
    const text = textOf(match[1]);
    if (text.length < 60 || BOILERPLATE.test(text)) continue;
    if (paragraphs.indexOf(text) !== -1) continue;
    paragraphs.push(text);
    if (paragraphs.join(' ').length > 9000) break;
  }
  if (paragraphs.length >= 2) return paragraphs.slice(0, 14);

  // صفحات مش بتستخدم <p>: نقسّم النص الخام على الأسطر الطويلة.
  const raw = textOf(block.replace(/<br\s*\/?>/gi, '\n').replace(/<\/(div|li|h2|h3)>/gi, '\n'));
  const lines = raw.split(/\n|\u2022/).map((line) => line.trim())
    .filter((line) => line.length > 70 && !BOILERPLATE.test(line));
  return lines.slice(0, 12);
}

async function fetchArticle(url) {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 9000);
    const response = await fetch(url, {
      headers: { 'user-agent': UA, accept: 'text/html,application/xhtml+xml' },
      signal: controller.signal,
      redirect: 'follow'
    });
    clearTimeout(timer);
    if (!response.ok) return [];
    const html = await response.text();
    return extractParagraphs(html);
  } catch (error) {
    return [];
  }
}

function clean(text) {
  return decodeEntities(stripCdata(text).replace(/<[^>]*>/g, ' '));
}

async function fetchJson(url) {
  const response = await fetch(url, { headers: { 'user-agent': UA, accept: 'application/json' } });
  if (!response.ok) throw new Error(url + ' → ' + response.status);
  return response.json();
}

async function fetchText(url) {
  const response = await fetch(url, { headers: { 'user-agent': UA, accept: 'application/rss+xml, application/xml, text/xml, */*' } });
  if (!response.ok) throw new Error(url + ' → ' + response.status);
  return response.text();
}

// 365scores — مجلة الموقع بالعربي (WordPress REST)
async function from365Scores() {
  const posts = await fetchJson('https://www.365scores.com/ar/news/magazine/wp-json/wp/v2/posts?per_page=16&_fields=id,date_gmt,link,title,featured_media,excerpt');
  const mediaIds = posts.map((p) => p.featured_media).filter(Boolean).slice(0, 20);
  let media = {};
  if (mediaIds.length) {
    try {
      const rows = await fetchJson('https://www.365scores.com/ar/news/magazine/wp-json/wp/v2/media?per_page=20&_fields=id,source_url&include=' + mediaIds.join(','));
      rows.forEach((row) => { media[row.id] = row.source_url; });
    } catch (error) { /* الصور اختيارية */ }
  }
  return posts.map((post) => ({
    title: clean((post.title || {}).rendered),
    link: post.link,
    source: '365scores',
    date: Date.parse(post.date_gmt + 'Z') || 0,
    image: media[post.featured_media] || '',
    excerpt: textOf((post.excerpt || {}).rendered || '').slice(0, 220)
  }));
}

// اليوم السابع — أخبار الرياضة
async function fromYoum7() {
  const xml = await fetchText('https://www.youm7.com/rss/SectionRss?SectionID=298');
  const items = xml.match(/<item[\s\S]*?<\/item>/g) || [];
  return items.map((item) => {
    const title = (item.match(/<title>([\s\S]*?)<\/title>/) || [])[1];
    const link = (item.match(/<link>([\s\S]*?)<\/link>/) || [])[1];
    const date = (item.match(/<pubDate>([\s\S]*?)<\/pubDate>/) || [])[1];
    const image = (item.match(/<enclosure[^>]*url="([^"]+)"/) || [])[1];
    const description = (item.match(/<description>([\s\S]*?)<\/description>/) || [])[1];
    return {
      title: clean(title),
      link: decodeEntities(stripCdata(link)).trim(),
      source: 'اليوم السابع',
      date: parseArabicDate(clean(date)),
      image: image || '',
      excerpt: textOf(stripCdata(description || '')).replace(/\s*المصدر:.*$/, '').slice(0, 220)
    };
  });
}

// سبورت 360 عربية
async function fromSport360() {
  const xml = await fetchText('https://arabic.sport360.com/feed');
  const items = xml.match(/<item[\s\S]*?<\/item>/g) || [];
  return items.map((item) => {
    const title = (item.match(/<title>([\s\S]*?)<\/title>/) || [])[1];
    const link = (item.match(/<link>([\s\S]*?)<\/link>/) || [])[1];
    const date = (item.match(/<pubDate>([\s\S]*?)<\/pubDate>/) || [])[1];
    const image = (item.match(/<media:content[^>]*url="([^"]+)"/) || [])[1] ||
      (item.match(/<enclosure[^>]*url="([^"]+)"/) || [])[1] ||
      (item.match(/<img[^>]+src="([^"]+)"/) || [])[1] || '';
    const description = (item.match(/<description>([\s\S]*?)<\/description>/) || [])[1];
    return {
      title: clean(title),
      link: decodeEntities(stripCdata(link)).trim(),
      source: 'سبورت 360',
      date: Date.parse(clean(date)) || 0,
      image: image || '',
      excerpt: textOf(stripCdata(description || '')).slice(0, 220)
    };
  });
}

function hashId(value) {
  let hash = 5381;
  const text = String(value || '');
  for (let i = 0; i < text.length; i++) hash = ((hash << 5) + hash + text.charCodeAt(i)) >>> 0;
  return hash.toString(36);
}

export async function buildNews() {
  const results = await Promise.allSettled([from365Scores(), fromYoum7(), fromSport360()]);
  const merged = [];
  results.forEach((result) => {
    if (result.status === 'fulfilled' && Array.isArray(result.value)) merged.push(...result.value);
  });

  const seen = new Set();
  const cutoff = Date.now() - 8 * 24 * 60 * 60 * 1000;
  const items = merged
    .filter((item) => item.title && item.link && item.date >= cutoff)
    .sort((a, b) => b.date - a.date)
    .filter((item) => {
      const key = item.title.replace(/\s+/g, ' ').trim().slice(0, 60);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, 40);

  // نص الخبر كامل: بنجيبه من المصدر وننضفه، وبالتوازي عشان الوقت.
  const withBodies = items;
  let cursor = 0;
  async function worker() {
    while (cursor < withBodies.length) {
      const item = withBodies[cursor++];
      item.content = await fetchArticle(item.link);
    }
  }
  await Promise.all(Array.from({ length: 8 }, worker));

  return items.map((item) => ({
    id: hashId(item.link),
    title: item.title,
    link: item.link,
    source: item.source,
    date: new Date(item.date).toISOString(),
    image: item.image,
    excerpt: item.excerpt || '',
    content: item.content || []
  }));
}

export async function onRequestGet(context) {
  const cache = caches.default;
  const key = new Request('https://yalla-sport.internal/api/news');
  const hit = await cache.match(key);
  if (hit) return hit;

  let items = [];
  let failure = '';
  try {
    items = await buildNews();
  } catch (error) {
    failure = String((error && error.message) || error);
  }

  const body = JSON.stringify({ generatedAt: new Date().toISOString(), count: items.length, failure, items });
  const response = new Response(body, {
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'public, max-age=60, s-maxage=120',
      'access-control-allow-origin': '*'
    }
  });
  if (items.length) context.waitUntil(cache.put(key, response.clone()));
  return response;
}
