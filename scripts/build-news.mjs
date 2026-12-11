// يبني docs/news.json من نفس مجمّع الأخبار (365scores + اليوم السابع + سبورت 360).
// يستخدمه الـ workflow كل 10 دقايق، ويقدر أي حد يشغله محلياً: node scripts/build-news.mjs
import { writeFileSync } from 'node:fs';
import { buildNews } from '../functions/api/news.js';

const items = await buildNews();
const out = new URL('../docs/news.json', import.meta.url);
writeFileSync(out, JSON.stringify({ generatedAt: new Date().toISOString(), count: items.length, items }, null, 1));
console.log('docs/news.json:', items.length, 'items');
