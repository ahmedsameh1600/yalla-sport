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


// الجزيرة نت — رياضة (RSS)
async function fromAlJazeera() {
  const xml = await fetchText('https://www.aljazeera.net/aljazeerarss/ar/sport');
  return parseRss(xml, 'الجزيرة');
}

// BBC عربي — رياضة (RSS)
async function fromBbcArabic() {
  const xml = await fetchText('https://feeds.bbci.co.uk/arabic/sport/rss.xml');
  return parseRss(xml, 'BBC عربي');
}

function parseRss(xml, source) {
  const items = String(xml || '').match(/<item[\s\S]*?<\/item>/g) || [];
  return items.map((item) => {
    const title = (item.match(/<title>([\s\S]*?)<\/title>/) || [])[1];
    const link = (item.match(/<link>([\s\S]*?)<\/link>/) || [])[1];
    const date = (item.match(/<pubDate>([\s\S]*?)<\/pubDate>/) || [])[1];
    const image = (item.match(/<media:content[^>]*url="([^"]+)"/) || [])[1] ||
      (item.match(/<media:thumbnail[^>]*url="([^"]+)"/) || [])[1] ||
      (item.match(/<enclosure[^>]*url="([^"]+)"/) || [])[1] ||
      (item.match(/<img[^>]+src="([^"]+)"/) || [])[1] || '';
    const description = (item.match(/<description>([\s\S]*?)<\/description>/) || [])[1];
    const parsed = Date.parse(clean(date)) || parseArabicDate(clean(date));
    return {
      title: clean(title),
      link: decodeEntities(stripCdata(link)).trim(),
      source,
      date: parsed,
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

const SOURCES = [
  { id: '365scores', name: '365scores', load: from365Scores },
  { id: 'aljazeera', name: 'الجزيرة', load: fromAlJazeera },
  { id: 'bbc', name: 'BBC عربي', load: fromBbcArabic },
  { id: 'youm7', name: 'اليوم السابع', load: fromYoum7 },
  { id: 'sport360', name: 'سبورت 360', load: fromSport360 }
];

const CUTOFF_MS = 8 * 24 * 60 * 60 * 1000;
const PER_SOURCE_CAP = 15;
const TOTAL_CAP = 40;

// يرجّع { items, sources } — sources بيقول كل مصدر جاب كام خبر وليه فشل.
export async function buildNewsDetailed() {
  const results = await Promise.allSettled(SOURCES.map((s) => s.load()));
  const cutoff = Date.now() - CUTOFF_MS;
  const merged = [];
  const sources = [];

  results.forEach((result, i) => {
    const meta = SOURCES[i];
    if (result.status !== 'fulfilled') {
      sources.push({ id: meta.id, name: meta.name, ok: false, count: 0, fresh: 0, error: String((result.reason && result.reason.message) || result.reason || 'failed') });
      return;
    }
    const rows = Array.isArray(result.value) ? result.value : [];
    const fresh = rows.filter((r) => r && r.title && r.link && r.date >= cutoff);
    sources.push({
      id: meta.id,
      name: meta.name,
      ok: fresh.length > 0,
      count: rows.length,
      fresh: fresh.length,
      error: fresh.length ? '' : (rows.length ? 'no items newer than 8 days' : 'empty feed')
    });
    merged.push(...rows);
  });

  const seen = new Set();
  const candidates = merged
    .filter((item) => item.title && item.link && item.date >= cutoff)
    .sort((a, b) => b.date - a.date)
    .filter((item) => {
      const key = item.title.replace(/\s+/g, ' ').trim().slice(0, 60);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });

  // حصة لكل مصدر: 15 خبر كحد أقصى، وبعدين نكمّل من الباقي بالأحدث — عشان مصدر واحد
  // ما يبلعش القايمة كلها لما يكون بيجيب أخبار أكتر من غيره.
  const perSource = {};
  const picked = [];
  const spare = [];
  candidates.forEach((item) => {
    const used = perSource[item.source] || 0;
    if (used < PER_SOURCE_CAP && picked.length < TOTAL_CAP) {
      perSource[item.source] = used + 1;
      picked.push(item);
    } else {
      spare.push(item);
    }
  });
  const items = picked.concat(spare).slice(0, TOTAL_CAP).sort((a, b) => b.date - a.date);

  let cursor = 0;
  async function worker() {
    while (cursor < items.length) {
      const item = items[cursor++];
      item.content = await fetchArticle(item.link);
    }
  }
  await Promise.all(Array.from({ length: 8 }, worker));

  return {
    sources,
    caps: { perSource: PER_SOURCE_CAP, total: TOTAL_CAP },
    items: items.map((item) => ({
      id: hashId(item.link),
      title: item.title,
      link: item.link,
      source: item.source,
      date: new Date(item.date).toISOString(),
      image: item.image,
      excerpt: item.excerpt || '',
      content: item.content || []
    }))
  };
}

export async function buildNews() {
  const result = await buildNewsDetailed();
  return result.items;
}

export async function onRequestGet(context) {
  const env = (context && context.env) || {};

  // النسخة اللي بيجددها الـ Worker كل ربع ساعة في KV هي المصدر الأساسي.
  if (env.STATS) {
    try {
      const cached = await env.STATS.get('news');
      if (cached) {
        return new Response(cached, {
          headers: {
            'content-type': 'application/json; charset=utf-8',
            'cache-control': 'public, max-age=60, s-maxage=120',
            'access-control-allow-origin': '*',
            'x-news-source': 'kv'
          }
        });
      }
    } catch (error) { /* نكمّل ونبني بنفسنا */ }
  }

  let payload;
  try {
    const built = await buildNewsDetailed();
    payload = { generatedAt: new Date().toISOString(), count: built.items.length, sources: built.sources, items: built.items };
  } catch (error) {
    payload = { generatedAt: new Date().toISOString(), count: 0, sources: [], items: [], failure: String((error && error.message) || error) };
  }
  return new Response(JSON.stringify(payload), {
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'public, max-age=60, s-maxage=120',
      'access-control-allow-origin': '*',
      'x-news-source': 'live-build'
    }
  });
}
