# يلا سبورت — النشر على GitHub Pages

الموقع ثابت (HTML + CSS + JS) وبيقرأ النتائج مباشرة من 365scores في المتصفح. ملف الأخبار `docs/news.json` بيتحدث لوحده عن طريق GitHub Actions.

## الملفات
- `docs/` — الموقع اللي بيتنشر (index.html، assets/، favicon.svg، news.json).
- `scripts/build-news.mjs` — بيجمع الأخبار ويكتب `docs/news.json`.
- `functions/api/news.js` — مجمّع الأخبار نفسه (بيستخدمه السكربت، وبيشتغل كـ Cloudflare Pages Function لو احتجناه بعدين).
- `.github/workflows/news.yml` — بيشغّل السكربت كل 10 دقايق ويكمّت الناتج.

## خطوات النشر
1. اعمل ريبو **public** (Pages المجاني بيحتاج ريبو public) وارفع محتوى الأرشيف في الجذر.
2. Settings → Pages → Build and deployment:
   - Source: **Deploy from a branch**
   - Branch: **main**، Folder: **/docs**
3. Settings → Actions → General → Workflow permissions: **Read and write permissions** (الـ workflow بيطلب `contents: write` بنفسه، بس لازم تكون مفعّلة للريبو).
4. Actions → «تحديث الأخبار» → Run workflow مرة واحدة يدوياً، عشان `news.json` يتجدد ويتأكد إن الـ workflow شغال.
5. افتح `https://<user>.github.io/<repo>/` — الموقع بيشتغل من المسار الفرعي، كل المسارات نسبية.

## الأخبار جوه الموقع
كل خبر في صفحة الأخبار بيفتح صفحة مقالة داخل يلا سبورت (`#/news/<id>`) فيها نص الخبر كامل بعد ما السكربت بيجيبه من المصدر وينضفه من الإعلانات والسكربتات والقوائم، مع صورة الخبر لو موجودة، وسطر في الآخر فيه اسم المصدر ولينك الخبر الأصلي. لو نص الخبر مش متاح، الصفحة بتعرض الملخص بدل ما تبقى فاضية.

## ملاحظات
- مفيش أي أسرار في الأرشيف. الـ workflow بيستخدم `GITHUB_TOKEN` بتاع GitHub نفسه، مش توكن شخصي.
- النتائج بتتحدث في المتصفح كل 30 ثانية من 365scores مباشرة (الـ API بيسمح بـ CORS من أي أوريجين).
- الأخبار: لو `news.json` قديم، الصفحة بتعرضه زي ما هو؛ لو الملف مش موجود بترجع لآخر 3 عناوين من 365scores.
- أول مرة: الملف `docs/news.json` جاهز بالفعل، فالموقع بيشتغل من أول دقيقة قبل ما الـ Actions تشتغل.

## الأخبار دلوقتي (تحديث يناير 2027)
- الأخبار بتتجمّع في **Cloudflare Worker** اسمه `yalla-news` (الكود في `worker/index.js`، والإعداد في `wrangler.toml`)، بيشتغل بـ cron كل 15 دقيقة، وبيكتب النتيجة في KV namespace `yalla-sport-stats` تحت المفتاح `news`.
- `/api/news` (في `functions/api/news.js`) بيقرأ النسخة اللي في KV الأول، وبيبني بنفسه بس لو KV فاضي أو وقع. الرد فيه `generatedAt` بتاع الـ Worker، و`caps` (15 لكل مصدر / 40 الإجمالي)، و`sources` فيها كل مصدر: نجح ولا لأ وليه.
- المصادر: 365scores، الجزيرة، BBC عربي، ومعاهم اليوم السابع وسبورت 360 (دول الاتنين واقعين حاليًا وبيظهروا في الصفحة بسطر صغير «مصدر مش متاح دلوقتي»).
- نشر الـ Worker: `wrangler deploy` من جذر الريبو. نشر الموقع نفسه: `wrangler pages deploy` بعد تجميع `functions/`.
