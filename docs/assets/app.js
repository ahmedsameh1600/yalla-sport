/* يلا سبورت — تطبيق الصفحة */
(function () {
  'use strict';

  var API = 'https://webws.365scores.com/web/';
  var BADGE = 'https://imagecache.365scores.com/image/upload/f_png,w_64,h_64,c_limit,q_auto:eco,dpr_2/v';
  var PRIORITY = [552, 624, 572, 649, 7, 11, 17, 25, 35, 78, 73, 57];
  var COMP_NAMES = {
    552: 'الدوري المصري',
    6994: 'دوري المحترفين (ممتاز أ)',
    624: 'دوري أبطال أفريقيا',
    572: 'دوري أبطال أوروبا',
    649: 'الدوري السعودي',
    7: 'الدوري الإنجليزي',
    11: 'الدوري الإسباني',
    17: 'الدوري الإيطالي',
    25: 'الدوري الألماني',
    35: 'الدوري الفرنسي',
    78: 'الدوري التركي',
    73: 'الدوري البرتغالي',
    57: 'الدوري الهولندي',
    5502: 'دوري الدرجة الأولى السعودي'
  };
  var LEAGUES = [
    { id: '552', label: 'مصر' },
    { id: '649', label: 'السعودية' },
    { id: '7', label: 'إنجلترا' },
    { id: '11', label: 'إسبانيا' },
    { id: '17', label: 'إيطاليا' },
    { id: '25', label: 'ألمانيا' },
    { id: '35', label: 'فرنسا' },
    { id: '572', label: 'أبطال أوروبا' }
  ];

  var state = {
    games: null,
    gamesAt: 0,
    gamesError: false,
    news: null,
    newsAt: 0,
    tables: {},
    tableLoading: false,
    league: '552',
    scope: 'priority',
    route: '/'
  };

  /* ---------------- helpers ---------------- */

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function cairoDate() {
    var parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Africa/Cairo', day: '2-digit', month: '2-digit', year: 'numeric'
    }).formatToParts(new Date());
    var map = {};
    parts.forEach(function (p) { map[p.type] = p.value; });
    return map.day + '/' + map.month + '/' + map.year;
  }

  function clock(value) {
    var d = typeof value === 'number' ? new Date(value) : new Date(value);
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Africa/Cairo', hour: '2-digit', minute: '2-digit'
    }).format(d);
  }

  function ago(iso) {
    var t = Date.parse(iso);
    if (!t) return '';
    var mins = Math.max(0, Math.round((Date.now() - t) / 60000));
    if (mins < 1) return 'الآن';
    if (mins < 60) return 'قبل ' + mins + ' دقيقة';
    var hours = Math.floor(mins / 60);
    if (hours < 24) return 'قبل ' + hours + ' ساعة';
    var days = Math.floor(hours / 24);
    if (days === 1) return 'قبل يوم';
    if (days < 30) return 'قبل ' + days + ' يوم';
    return 'قبل ' + Math.floor(days / 30) + ' شهر';
  }

  function badge(team, big) {
    var color = team.color || '#64748b';
    var initials = (team.sym || team.name || '').replace(/^ال/, '').slice(0, 3);
    var url = BADGE + (team.ver || 1) + '/Competitors/' + team.id;
    return '<span class="badge' + (big ? ' badge--lg' : '') + '" style="--c:' + esc(color) + '">' +
      '<span class="badge__ini">' + esc(initials) + '</span>' +
      '<img src="' + url + '" alt="" decoding="async" onerror="this.remove()">' +
      '</span>';
  }

  function rank(match) {
    var i = PRIORITY.indexOf(match.compId);
    return i === -1 ? 99 : i;
  }

  /* ---------------- data ---------------- */

  function normalizeTeam(raw) {
    raw = raw || {};
    return {
      id: raw.id || 0,
      name: raw.name || '',
      sym: String(raw.symbolicName || raw.name || '').slice(0, 3),
      color: raw.color || '#64748b',
      score: typeof raw.score === 'number' ? raw.score : -1,
      red: raw.redCards || 0,
      ver: raw.imageVersion || 1
    };
  }

  function normalizeGames(payload) {
    var names = {};
    (payload.competitions || []).forEach(function (c) { names[c.id] = c.name; });
    var byId = {};
    (payload.competitors || []).forEach(function (c) { byId[c.id] = c; });

    return (payload.games || []).map(function (g) {
      var status = Number(g.statusGroup) || 0;
      var text = g.statusText || '';
      var finalOnly = text.indexOf('نتيجة نهائية') !== -1;
      var minute = Number(g.gameTime) > 0 ? Math.floor(Number(g.gameTime)) : 0;
      var phase = status === 3 ? 'live' : (status === 4 || finalOnly) ? 'done' : 'soon';
      var minuteLabel = '';
      if (phase === 'live' && minute > 0) {
        minuteLabel = minute > 90 ? '90+' + (minute - 90) : String(minute);
      }
      return {
        id: g.id,
        compId: g.competitionId,
        comp: COMP_NAMES[g.competitionId] || g.competitionDisplayName || names[g.competitionId] || 'مباراة',
        round: g.groupName ? ((g.roundName || '') + ' · ' + g.groupName) : (g.roundName || ''),
        start: Date.parse(g.startTime),
        phase: phase,
        state: phase === 'live' ? (minuteLabel ? '' : (text === 'شوط' ? 'بين الشوطين' : text)) : (phase === 'done' ? 'انتهت' : 'لم تبدأ'),
        minuteLabel: minuteLabel,
        home: normalizeTeam(g.homeCompetitor || byId[g.homeCompetitorId]),
        away: normalizeTeam(g.awayCompetitor || byId[g.awayCompetitorId])
      };
    }).filter(function (m) { return m.home.name && m.away.name; });
  }

  function loadGames() {
    var d = cairoDate();
    var url = API + 'games/?appTypeId=5&langId=27&sports=1&timezoneName=Africa/Cairo&userCountryId=63' +
      '&startDate=' + d + '&endDate=' + d;
    return fetch(url, { cache: 'no-store' })
      .then(function (r) { if (!r.ok) throw new Error('games ' + r.status); return r.json(); })
      .then(function (payload) {
        state.games = normalizeGames(payload);
        state.gamesAt = Date.now();
        state.gamesError = false;
        render();
      })
      .catch(function () {
        state.gamesError = true;
        render();
      });
  }

  function applyNews(items) {
    state.news = (items || []).slice(0, 40);
    state.newsAt = Date.now();
    render();
  }

  function from365News() {
    return fetch(API + 'news/?appTypeId=5&langId=27&sports=1', { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (data) {
        applyNews((data.news || []).map(function (n) {
          return { title: n.title, link: n.url, source: '365scores', date: n.publishDate, image: n.image };
        }));
      });
  }

  function loadNews() {
    return fetch('/api/news', { cache: 'no-store' })
      .then(function (r) { if (!r.ok) throw new Error('api ' + r.status); return r.json(); })
      .then(function (data) { state.newsSources = data.sources || null; applyNews(data.items); })
      .catch(function () {
        return fetch('/news.json', { cache: 'no-store' })
          .then(function (r) { if (!r.ok) throw new Error('json ' + r.status); return r.json(); })
          .then(function (data) { state.newsSources = data.sources || null; applyNews(data.items); })
          .catch(function () { return from365News().catch(function () { render(); }); });
      });
  }

  function loadTable(id) {
    if (state.tables[id] || state.tableLoading) { render(); return; }
    state.tableLoading = true;
    fetch(API + 'standings/?appTypeId=5&langId=27&competitions=' + id, { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (data) {
        var table = (data.standings || [])[0] || null;
        state.tables[id] = table;
      })
      .catch(function () { state.tables[id] = null; })
      .then(function () {
        state.tableLoading = false;
        render();
      });
  }

  /* ---------------- views ---------------- */

  function liveMatches() {
    return (state.games || []).filter(function (m) { return m.phase === 'live'; });
  }

  function inScope(match) {
    return state.scope === 'all' || PRIORITY.indexOf(match.compId) !== -1;
  }

  function groupByComp(list) {
    var groups = [];
    list.forEach(function (m) {
      var found = null;
      for (var i = 0; i < groups.length; i++) {
        if (groups[i].compId === m.compId) { found = groups[i]; break; }
      }
      if (found) found.matches.push(m);
      else groups.push({ compId: m.compId, comp: m.comp, matches: [m] });
    });
    groups.sort(function (a, b) { return rank(a.matches[0]) - rank(b.matches[0]); });
    groups.forEach(function (g) { g.matches.sort(function (a, b) { return a.start - b.start; }); });
    return groups;
  }

  function matchCard(m) {
    var live = m.phase === 'live';
    var done = m.phase === 'done';
    var showScore = live || done;
    var homeWin = done && m.home.score > m.away.score;
    var awayWin = done && m.away.score > m.home.score;
    var status = live
      ? '<span class="status is-live"><i class="dot"></i>' + esc(m.minuteLabel ? m.minuteLabel + '\u2032' : m.state) + '</span>'
      : done
        ? '<span class="status">انتهت</span>'
        : '<span class="status status--soon">' + clock(m.start) + '</span>';
    return '<article class="match' + (live ? ' is-live' : '') + '">' +
      '<header class="match__top"><span class="match__comp">' + esc(m.comp) + '</span>' + status + '</header>' +
      '<div class="match__team">' + badge(m.home) +
        '<span class="match__name">' + esc(m.home.name) + (m.home.red ? '<i class="red-card" title="بطاقة حمراء"></i>' : '') + '</span>' +
        '<span class="match__score ' + (homeWin ? 'is-win' : (awayWin ? 'is-dim' : '')) + '">' + (showScore ? Math.max(0, m.home.score) : '<i class="dash">–</i>') + '</span>' +
      '</div>' +
      '<div class="match__team">' + badge(m.away) +
        '<span class="match__name">' + esc(m.away.name) + (m.away.red ? '<i class="red-card" title="بطاقة حمراء"></i>' : '') + '</span>' +
        '<span class="match__score ' + (awayWin ? 'is-win' : (homeWin ? 'is-dim' : '')) + '">' + (showScore ? Math.max(0, m.away.score) : '<i class="dash">–</i>') + '</span>' +
      '</div>' +
      '</article>';
  }

  function matchGrid(list) {
    if (!list.length) return '';
    return '<div class="matches">' + list.map(matchCard).join('') + '</div>';
  }

  function groupedSections(list) {
    return groupByComp(list).map(function (g) {
      return '<div class="section">' +
        '<div class="section__head"><h2 class="section__title">' + esc(g.comp) + '</h2>' +
        '<span class="muted">' + g.matches.length + ' مباراة</span></div>' +
        matchGrid(g.matches) + '</div>';
    }).join('');
  }

  function ticker(list) {
    if (!list.length) return '';
    return '<div class="ticker">' + list.slice(0, 12).map(function (m) {
      return '<a class="chip" href="#/live">' +
        '<div class="chip__line"><span class="chip__team">' + esc(m.home.name) + '</span><span class="chip__score">' + Math.max(0, m.home.score) + '</span></div>' +
        '<div class="chip__line"><span class="chip__team">' + esc(m.away.name) + '</span><span class="chip__score">' + Math.max(0, m.away.score) + '</span></div>' +
        '<div class="chip__foot"><span class="dot"></span>' + esc(m.minuteLabel ? m.minuteLabel + '′' : m.state) + '</div>' +
        '</a>';
    }).join('') + '</div>';
  }

  function newsCard(item) {
    var thumb = item.image
      ? '<img class="news__thumb" src="' + esc(item.image) + '" alt="" loading="lazy" onerror="this.classList.add(\'news__thumb--ph\');this.removeAttribute(\'src\')">'
      : '<span class="news__thumb news__thumb--ph">' + esc(item.source || 'خبر') + '</span>';
    return '<a class="news__item" href="#/news/' + esc(item.id) + '">' + thumb +
      '<span class="news__body"><span class="news__title">' + esc(item.title) + '</span>' +
      '<span class="news__meta"><span class="news__src">' + esc(item.source || '') + '</span>' + esc(ago(item.date)) + '</span></span></a>';
  }

  function newsHero(item) {
    var img = item.image
      ? '<img class="hero-news__img" src="' + esc(item.image) + '" alt="" loading="lazy" onerror="this.remove()">'
      : '';
    return '<a class="hero-news" href="#/news/' + esc(item.id) + '">' +
      '<span class="hero-news__media">' + img + '</span>' +
      '<span class="hero-news__body"><span class="hero-news__kicker">أهم خبر</span>' +
      '<span class="hero-news__title">' + esc(item.title) + '</span>' +
      '<span class="news__meta"><span class="news__src">' + esc(item.source || '') + '</span>' + esc(ago(item.date)) + '</span></span></a>';
  }

  function newsList(items) {
    if (!items || !items.length) return '<div class="empty">مفيش أخبار جديدة دلوقتي. الصفحة بتحاول تاني كل دقيقتين.</div>';
    return '<div class="news">' + items.map(newsCard).join('') + '</div>';
  }

  function tableCard(id) {
    var table = state.tables[id];
    if (table === undefined) {
      loadTable(id);
      return '<div class="skeleton" style="height:320px"></div>';
    }
    if (!table || !(table.rows || []).length) {
      return '<div class="empty">الترتيب مش متاح للدوري ده دلوقتي.</div>';
    }
    var rows = table.rows.map(function (row) {
      var team = normalizeTeam(row.competitor);
      return '<tr>' +
        '<td class="table__pos' + (row.position <= 3 ? ' is-top' : '') + '">' + row.position + '</td>' +
        '<td><span class="table__team">' + badge(team) + '<span>' + esc(team.name) + '</span></span></td>' +
        '<td>' + row.gamePlayed + '</td>' +
        '<td class="col-hide">' + row.gamesWon + '</td>' +
        '<td class="col-hide">' + row.gamesEven + '</td>' +
        '<td class="col-hide">' + row.gamesLost + '</td>' +
        '<td class="col-hide">' + (row.ratio > 0 ? '+' + row.ratio : row.ratio) + '</td>' +
        '<td class="table__pts">' + row.points + '</td>' +
        '</tr>';
    }).join('');
    return '<div class="card"><table class="table"><thead><tr>' +
      '<th>#</th><th>الفريق</th><th>لعب</th><th class="col-hide">ف</th><th class="col-hide">ت</th>' +
      '<th class="col-hide">خ</th><th class="col-hide">+/-</th><th>نقاط</th></tr></thead>' +
      '<tbody>' + rows + '</tbody></table></div>';
  }

  function leaguePicker() {
    return '<div class="leagues">' + LEAGUES.map(function (l) {
      return '<button type="button" data-league="' + l.id + '" class="' + (state.league === l.id ? 'is-active' : '') + '">' + l.label + '</button>';
    }).join('') + '</div>';
  }

  function scopePicker() {
    return '<div class="leagues">' +
      '<button type="button" data-scope="priority" class="' + (state.scope === 'priority' ? 'is-active' : '') + '">الدوريات المتابعة</button>' +
      '<button type="button" data-scope="all" class="' + (state.scope === 'all' ? 'is-active' : '') + '">كل الدوريات</button>' +
      '</div>';
  }

  function statusLine() {
    if (state.gamesError) return '<div class="muted">تعذر تحديث النتائج الآن — بنحاول تاني.</div>';
    if (!state.gamesAt) return '<div class="muted">جارٍ تحميل النتائج…</div>';
    return '<div class="muted">آخر تحديث ' + clock(state.gamesAt) + ' · بيتحدث لوحده كل 30 ثانية</div>';
  }

  /* ---------------- routes ---------------- */

  function viewHome() {
    var allLive = liveMatches().slice().sort(function (a, b) { return rank(a) - rank(b) || a.start - b.start; });
    var live = allLive.filter(function (m) { return PRIORITY.indexOf(m.compId) !== -1; });
    var soon = (state.games || []).filter(function (m) { return m.phase === 'soon'; })
      .sort(function (a, b) { return rank(a) - rank(b) || a.start - b.start; }).slice(0, 9);
    var newsAll = (state.news || []);

    var html = statusLine();

    html += '<section class="section"><div class="section__head"><h2 class="section__title">مباشر الآن</h2>' +
      '<a class="section__link" href="#/live">كل المباريات</a></div>';
    if (live.length) {
      html += ticker(live);
      html += matchGrid(live.slice(0, 9));
    } else if (allLive.length) {
      html += '<div class="empty">مفيش مباريات مباشرة في الدوريات المتابعة دلوقتي، بس فيه ' + allLive.length +
        ' مباراة في دوريات تانية. <a href="#/live" style="font-weight:700;text-decoration:underline">شوفها كلها</a></div>';
      html += ticker(allLive);
      html += matchGrid(allLive.slice(0, 3));
    } else {
      html += '<div class="empty">مفيش مباريات مباشرة دلوقتي. مباريات النهاردة تحت.</div>';
    }
    html += '</section>';

    html += '<section class="section"><div class="section__head"><h2 class="section__title">مباريات اليوم</h2>' +
      '<a class="section__link" href="#/matches">كل المباريات</a></div>' +
      (soon.length ? matchGrid(soon) : '<div class="empty">مفيش مباريات قادمة النهاردة.</div>') +
      '</section>';

    html += '<section class="section"><div class="section__head"><h2 class="section__title">آخر الأخبار</h2>' +
      '<a class="section__link" href="#/news">كل الأخبار</a></div>' +
      (newsAll.length
        ? newsHero(newsAll[0]) + newsHealth() + newsList(newsAll.slice(1, 7))
        : '<div class="empty">مفيش أخبار جديدة دلوقتي. الصفحة بتحاول تاني كل دقيقتين.</div>') +
      '</section>';

    html += '<section class="section"><div class="section__head"><h2 class="section__title">الدوري المصري</h2>' +
      '<a class="section__link" href="#/tables">الترتيب كامل</a></div>' + tableCard('552') + '</section>';

    return html;
  }

  function viewLive() {
    var live = liveMatches().filter(inScope).sort(function (a, b) { return rank(a) - rank(b); });
    var all = liveMatches().length;
    return statusLine() +
      '<section class="section"><div class="section__head"><h2 class="section__title">مباشر الآن</h2>' +
      '<span class="muted">' + all + ' مباراة في كل الدوريات</span></div>' +
      scopePicker() +
      (live.length ? groupedSections(live) : '<div class="empty">مفيش مباريات مباشرة في ' + (state.scope === 'all' ? 'أي دوري' : 'الدوريات المتابعة') + ' دلوقتي.</div>') +
      '</section>';
  }

  function viewMatches() {
    var list = (state.games || []).filter(inScope);
    var live = list.filter(function (m) { return m.phase === 'live'; });
    var soon = list.filter(function (m) { return m.phase === 'soon'; }).sort(function (a, b) { return a.start - b.start; });
    var done = list.filter(function (m) { return m.phase === 'done'; }).sort(function (a, b) { return b.start - a.start; });
    var html = statusLine() + '<section class="section"><div class="section__head"><h2 class="section__title">مباريات اليوم</h2>' +
      '<span class="muted">' + list.length + ' مباراة</span></div>' + scopePicker();
    if (live.length) html += '<h3 class="section__title" style="font-size:16px;margin:6px 0 10px">مباشر الآن</h3>' + groupedSections(live);
    if (soon.length) html += '<h3 class="section__title" style="font-size:16px;margin:22px 0 10px">لم تبدأ</h3>' + groupedSections(soon);
    if (done.length) html += '<h3 class="section__title" style="font-size:16px;margin:22px 0 10px">انتهت</h3>' + groupedSections(done);
    if (!live.length && !soon.length && !done.length) html += '<div class="empty">مفيش مباريات في الاختيار ده النهاردة.</div>';
    return html + '</section>';
  }

  function viewTables() {
    return '<section class="section"><div class="section__head"><h2 class="section__title">الترتيب</h2>' +
      '<span class="muted">' + (COMP_NAMES[Number(state.league)] || '') + '</span></div>' +
      leaguePicker() + tableCard(state.league) + '</section>';
  }

  function viewArticle(id) {
    var items = state.news || [];
    if (!items.length) return '<div class="skeleton" style="height:360px"></div>';
    var item = null;
    for (var i = 0; i < items.length; i++) if (String(items[i].id) === String(id)) { item = items[i]; break; }
    if (!item) {
      return '<section class="section"><div class="empty">الخبر مش موجود أو اتشال من القائمة. <a href="#/news" style="font-weight:700;text-decoration:underline">كل الأخبار</a></div></section>';
    }
    var body = (item.content || []);
    var html = '<article class="article">' +
      '<a class="article__back" href="#/news">→ كل الأخبار</a>' +
      '<h1 class="article__title">' + esc(item.title) + '</h1>' +
      '<div class="article__meta"><span class="news__src">' + esc(item.source || '') + '</span><span>' + esc(ago(item.date)) + '</span></div>';
    if (item.image) {
      html += '<img class="article__hero" src="' + esc(item.image) + '" alt="" onerror="this.remove()">';
    }
    if (body.length) {
      html += '<div class="article__body">' + body.map(function (para) { return '<p>' + esc(para) + '</p>'; }).join('') + '</div>';
    } else if (item.excerpt) {
      html += '<div class="article__body"><p>' + esc(item.excerpt) + '</p></div>';
      html += '<div class="notice">نص الخبر الكامل مش متاح عندنا دلوقتي — تقدر تقراه على المصدر.</div>';
    } else {
      html += '<div class="notice">نص الخبر مش متاح عندنا دلوقتي — تقدر تقراه على المصدر.</div>';
    }
    html += '<div class="article__foot"><span>المصدر: ' + esc(item.source || '') + '</span>' +
      '<a class="article__source" href="' + esc(item.link) + '" target="_blank" rel="noopener noreferrer">الخبر الأصلي على ' + esc(item.source || 'المصدر') + ' ↗</a></div>' +
      '</article>';
    return html;
  }

  function newsHealth() {
    var list = state.newsSources;
    if (!list || !list.length) return '';
    var missing = list.filter(function (x) { return !x.ok; }).map(function (x) { return x.name; });
    if (!missing.length) return '';
    return '<p class="muted" style="font-size:13px;margin:8px 0 0">مصدر مش متاح دلوقتي: ' + esc(missing.join('، ')) + '</p>';
  }

  function viewNews() {
    var items = state.news || [];
    return '<section class="section"><div class="section__head"><h2 class="section__title">آخر الأخبار</h2>' +
      '<span class="muted">' + (state.newsAt ? 'آخر تحديث ' + clock(state.newsAt) : '') + '</span></div>' +
      newsHealth() +
      newsList(items) +
      '<div class="notice"><b>المصادر:</b> 365scores، الجزيرة، BBC عربي. لو مصدر وقع بيظهر فوق. العناوين بتتحدث مع كل تحديث، والضغط على أي خبر بيفتح التفاصيل جوه يلا سبورت، ومصدر الخبر الأصلي متذكر في آخر الخبر.</div>' +
      '</section>';
  }

  /* ---------------- render ---------------- */

  function render() {
    var route = state.route;
    var app = document.getElementById('app');
    var html = '';
    if (route === '/live') html = viewLive();
    else if (route === '/matches') html = viewMatches();
    else if (route === '/tables') html = viewTables();
    else if (route === '/news') html = viewNews();
    else if (route === '/article') html = viewArticle(state.articleId);
    else html = viewHome();
    app.innerHTML = html;

    var liveTotal = liveMatches().length;
    var pill = document.getElementById('livePill');
    if (pill) {
      pill.hidden = liveTotal === 0;
      var count = document.getElementById('liveCount');
      if (count) count.textContent = liveTotal;
    }
    var stamp = document.getElementById('stamp');
    if (stamp) stamp.textContent = state.gamesAt ? 'آخر تحديث ' + clock(state.gamesAt) : '';

    Array.prototype.forEach.call(document.querySelectorAll('#nav a'), function (a) {
      a.classList.toggle('is-active', a.getAttribute('data-route') === route);
    });
    var titleMap = { '/tables': 'الترتيب', '/news': 'الأخبار', '/live': 'مباشر', '/matches': 'المباريات' };
    document.title = (titleMap[route] || 'يلا سبورت') + ' — يلا سبورت';
  }

  function parseRoute() {
    var hash = location.hash.replace(/^#/, '');
    state.articleId = null;
    if (!hash || hash === '/') return '/';
    var path = hash.split('?')[0];
    if (path.indexOf('/news/') === 0) {
      state.articleId = path.slice('/news/'.length);
      return '/article';
    }
    if (['/live', '/matches', '/tables', '/news'].indexOf(path) !== -1) return path;
    return '/';
  }

  document.addEventListener('click', function (event) {
    var scopeBtn = event.target.closest('[data-scope]');
    if (scopeBtn) { state.scope = scopeBtn.getAttribute('data-scope'); render(); return; }
    var leagueBtn = event.target.closest('[data-league]');
    if (leagueBtn) { state.league = leagueBtn.getAttribute('data-league'); render(); }
  });

  window.addEventListener('hashchange', function () {
    state.route = parseRoute();
    render();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });

  /* ---------------- visitor counter ---------------- */

  function loadStats() {
    var hit = '1';
    try {
      if (sessionStorage.getItem('ys_visit')) hit = '0';
      else sessionStorage.setItem('ys_visit', '1');
    } catch (e) {}
    fetch('/api/stats?hit=' + hit, { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (data) {
        var el = document.getElementById('visits');
        if (!el || typeof data.visits !== 'number') return;
        el.textContent = 'الزيارات: ' + data.visits.toLocaleString('en-US');
        el.hidden = false;
      })
      .catch(function () {});
  }

  state.route = parseRoute();
  loadGames();
  loadNews();
  loadStats();
  setInterval(loadGames, 30000);
  setInterval(loadNews, 120000);
})();
