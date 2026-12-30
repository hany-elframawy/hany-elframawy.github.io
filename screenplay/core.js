/* محرر السيناريو العربي — القلب.
   التحليل والترقيم والتفكيك والإحصاء والتصدير. لا يلمس الصفحة، فيشتغل في المتصفح
   وفي نود، عشان الاختبار يكون على نفس الكود اللي بيشتغل. */
(function (root) {
  'use strict';

  var TYPES = ['scene', 'action', 'character', 'parenthetical', 'dialogue', 'transition', 'shot'];

  var LABEL = {
    scene: 'عنوان مشهد',
    action: 'حركة',
    character: 'شخصية',
    parenthetical: 'توجيه',
    dialogue: 'حوار',
    transition: 'انتقال',
    shot: 'لقطة'
  };

  var SHORT = { scene: 'مشهد', action: 'حركة', character: 'شخصية', parenthetical: 'توجيه', dialogue: 'حوار', transition: 'انتقال', shot: 'لقطة' };

  var AR = '٠١٢٣٤٥٦٧٨٩';

  /* ختم الدار على ملفات السيناريو. الكلمة الواحدة اللي بتتغير بتتغير هنا
     وبس: كل التصديرات (PDF، وورد، Final Draft، فاونتن، HTML، نص) بتقراها من هنا. */
  var STAMP = 'Written by Egyptos Publishing screenplay tool';

  function uid(p) {
    return (p || 'b') + Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);
  }

  function num(n, arabic) {
    var s = String(n == null ? '' : n);
    if (!arabic) return s;
    return s.replace(/[0-9]/g, function (d) { return AR[+d]; });
  }

  /* ---------- الأسماء ---------- */

  /* مفتاح المقارنة: نشيل التشكيل والتطويل ونوحّد الألف والياء والتاء المربوطة،
     عشان «سَعيد» و«سعيد» يتقارنوا عدل. الاسم المعروض بيفضل زي ما اتكتب. */
  function normName(s) {
    s = String(s == null ? '' : s).trim();
    s = s.replace(/[\u0640]/g, '');
    s = s.replace(/[\u064B-\u0652\u0670\u06D6-\u06ED]/g, '');
    s = s.replace(/[أإآٱ]/g, 'ا');
    s = s.replace(/ى/g, 'ي');
    s = s.replace(/ة/g, 'ه');
    s = s.replace(/[\u200E\u200F\u061C]/g, '');
    s = s.replace(/[^\p{L}\p{N}\s]/gu, ' ');
    s = s.replace(/\s+/g, ' ').trim().toLowerCase();
    return s;
  }

  function normPlace(s) {
    return normName(s);
  }

  function distance(a, b) {
    a = String(a); b = String(b);
    if (a === b) return 0;
    if (!a.length) return b.length;
    if (!b.length) return a.length;
    var prev = [], cur = [], i, j;
    for (j = 0; j <= b.length; j++) prev[j] = j;
    for (i = 1; i <= a.length; i++) {
      cur[0] = i;
      for (j = 1; j <= b.length; j++) {
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a.charAt(i - 1) === b.charAt(j - 1) ? 0 : 1));
      }
      for (j = 0; j <= b.length; j++) prev[j] = cur[j];
    }
    return prev[b.length];
  }

  /* ---------- استنتاج نوع السطر ---------- */

  /* \b مش بيعمل حدود مع الحروف العربية، فبنستخدم lookahead صريح */
  var BND = '(?=$|[\\s\\-–—:.,،؛!؟()])';
  var SCENE_RE = new RegExp('^(مشهد\\s*[0-9٠-٩]*|داخلي|خارجي|داخل|خارج|د\\.|خ\\.|INT|EXT|I/E|INT/EXT)' + BND, 'i');
  var TRANS_RE = new RegExp('^(قطع|انتقال|اختفاء|ذوبان|تلاشي|نهاية|تتر|CUT TO|FADE|DISSOLVE|SMASH|MATCH CUT|INTERCUT)' + BND, 'i');
  var SHOT_RE = new RegExp('^(لقطة|كلوز|كلوز-اب|زوم|بانوراما|من فوق|من تحت|POV|CLOSE|WIDE|ANGLE)' + BND, 'i');

  function looksScene(text) {
    var t = String(text || '').trim();
    if (!t) return false;
    if (SCENE_RE.test(t)) return true;
    return /^[0-9٠-٩]+\s*[.\-–]\s*(داخلي|خارجي|داخل|خارج|INT|EXT)(?=$|[\s\-–—:.،])/i.test(t);
  }

  function looksTransition(text) {
    var t = String(text || '').trim();
    if (!t) return false;
    if (TRANS_RE.test(t)) return true;
    return /[:：]\s*$/.test(t) && t.length <= 40;
  }

  function looksShot(text) {
    var t = String(text || '').trim();
    return !!t && t.length <= 60 && SHOT_RE.test(t);
  }

  function looksCharacter(text) {
    var t = String(text || '').trim();
    if (!t || t.length > 40) return false;
    if (/[.،,؛;!?؟]$/.test(t)) return false;
    if (/[:：]$/.test(t)) return false;
    if (looksScene(t) || looksTransition(t)) return false;
    return t.split(/\s+/).length <= 5;
  }

  /* ---------- تفكيك عنوان المشهد ---------- */

  var IO_WORDS = {
    int: ['داخلي', 'داخل', 'د', 'int', 'interior'],
    ext: ['خارجي', 'خارج', 'خ', 'ext', 'exterior']
  };
  var TIME_WORDS = {
    day: ['نهار', 'نهارا', 'نهاراً', 'بالنهار', 'صباح', 'صباحا', 'صباحاً', 'day'],
    night: ['ليل', 'ليلا', 'ليلاً', 'بالليل', 'مساء', 'مساءا', 'مساءً', 'night'],
    dawn: ['فجر', 'فجرا', 'فجراً', 'dawn', 'sunrise'],
    dusk: ['غروب', 'غسق', 'dusk', 'sunset'],
    cont: ['مستمر', 'متصل', 'متابعة', 'continuous', 'cont']
  };
  var MONTAGE_WORDS = ['مونتاج', 'تتابع', 'تتابع سريع', 'سلسلة لقطات', 'لقطات سريعة', 'مونتاج سريع', 'montage', 'series of shots'];
  var QUICK_WORDS = ['قطع سريع', 'قطع سريعة', 'قطع مباشر', 'مشاهد سريعة', 'quick cut', 'quick cuts', 'smash cut'];

  function hasAny(text, list) {
    for (var i = 0; i < list.length; i++) {
      if (text.indexOf(list[i]) !== -1) return true;
    }
    return false;
  }

  function matchWord(w, dict) {
    for (var k in dict) {
      if (dict[k].indexOf(w) !== -1) return k;
    }
    return null;
  }

  /* عنوان المشهد: داخلي/خارجي + المكان + الوقت.
     اللي مش مكتوب بيفضل «غير محدد»، ومش بنخمّن. */
  function parseSlug(text) {
    var raw = String(text || '').trim();
    var out = { raw: raw, io: null, time: null, place: '', montage: false, quickCut: false };

    var low = raw.toLowerCase();
    out.montage = hasAny(low, MONTAGE_WORDS);
    out.quickCut = hasAny(low, QUICK_WORDS);

    /* داخلي/خارجي قبل أي تقسيم، عشان الشرطة اللي جواه */
    if (/داخلي\s*[\/\-]\s*خارجي|داخلي\s+خارجي|int\s*\/\s*ext|i\/e/i.test(raw)) {
      out.io = 'intExt';
    }

    var t = raw
      .replace(/^[\s0-9٠-٩]+[.\-–)]\s*/, '')
      .replace(/^مشهد\s*[0-9٠-٩]*\s*[.\-–:]?\s*/, '');

    /* كلمات المونتاج والقطع السريع بتتشال من النص قبل تفكيك المكان */
    t = t.replace(/مونتاج\s*سريع|مونتاج|تتابع\s*سريع|تتابع|سلسلة\s*لقطات|لقطات\s*سريعة|قطع\s*سريعة|قطع\s*سريع|قطع\s*مباشر|مشاهد\s*سريعة|series of shots|quick cuts?|montage/gi, ' ');

    if (out.io === 'intExt') {
      t = t.replace(/داخلي\s*[\/\-]\s*خارجي|داخلي\s+خارجي|int\s*\/\s*ext|i\/e/ig, ' ');
    }

    var parts = t.split(/[\/\-–—:|،]/);
    var placeParts = [];

    parts.forEach(function (part) {
      var p = part.trim();
      if (!p) return;
      var words = p.split(/\s+/);

      /* كلمة أولى = داخلي/خارجي */
      var first = words[0].toLowerCase().replace(/[.،]/g, '');
      var ioHit = matchWord(first, IO_WORDS);
      if (ioHit && !out.io) { out.io = ioHit; words.shift(); }

      /* كلمة أخيرة = وقت */
      if (words.length) {
        var last = words[words.length - 1].toLowerCase().replace(/[.،]/g, '');
        var tHit = matchWord(last, TIME_WORDS);
        if (tHit && !out.time) { out.time = tHit; words.pop(); }
      }

      /* الجزء كله ممكن يكون وقت لوحده */
      if (!words.length) return;
      if (words.length === 1) {
        var solo = words[0].toLowerCase().replace(/[.،]/g, '');
        var sIo = matchWord(solo, IO_WORDS);
        var sTime = matchWord(solo, TIME_WORDS);
        if (sIo && !out.io) { out.io = sIo; return; }
        if (sTime && !out.time) { out.time = sTime; return; }
      }
      placeParts.push(words.join(' '));
    });

    out.place = placeParts.join(' - ').replace(/\s+/g, ' ').trim();
    if (/^(مشهد|scene)$/i.test(out.place)) out.place = '';
    return out;
  }

  function ioLabel(io) {
    return io === 'int' ? 'داخلي' : io === 'ext' ? 'خارجي' : io === 'intExt' ? 'داخلي/خارجي' : 'غير محدد';
  }
  function timeLabel(t) {
    return t === 'day' ? 'نهار' : t === 'night' ? 'ليل' : t === 'dawn' ? 'فجر' : t === 'dusk' ? 'غروب' : t === 'cont' ? 'مستمر' : 'غير محدد';
  }

  /* إعادة بناء العنوان بعد تصحيح ناقص */
  function buildSlug(o) {
    var out = [];
    if (o.io) out.push(o.io === 'intExt' ? 'داخلي/خارجي' : ioLabel(o.io));
    if (o.place) out.push(o.place);
    if (o.time) out.push(timeLabel(o.time));
    return out.join(' - ');
  }

  /* ---------- النص الحر: تحويله لعناصر ---------- */

  function parseText(text, knownNames) {
    var known = {};
    (knownNames || []).forEach(function (k) { known[normName(k)] = 1; });

    var lines = String(text == null ? '' : text).replace(/\r\n?/g, '\n').split('\n');
    var out = [];
    var prevWasBlank = true;
    var inDialogue = false;

    function push(type, t) { out.push({ id: uid(), type: type, text: t }); }

    for (var i = 0; i < lines.length; i++) {
      var t = lines[i].replace(/\s+$/, '').replace(/^[ \t]+/, '');
      var next = '';
      for (var k = i + 1; k < lines.length; k++) {
        if (lines[k].trim()) { next = lines[k].trim(); break; }
      }

      if (!t) { inDialogue = false; prevWasBlank = true; continue; }

      /* العلامات الصريحة: نفس اللي fountain() بيكتبها، فالنص يروح ويرجع
         بنوع كل سطر زي ما هو، من غير تخمين. */
      if (/^\./.test(t)) {
        push('scene', t.replace(/^\.\s*/, '').replace(/\s*#\s*\d+\s*#\s*$/, ''));
        inDialogue = false; prevWasBlank = false; continue;
      }
      if (/^@/.test(t)) { push('character', t.replace(/^@\s*/, '')); inDialogue = true; prevWasBlank = false; continue; }
      if (/^!/.test(t)) { push('shot', t.replace(/^!\s*/, '')); inDialogue = false; prevWasBlank = false; continue; }
      if (/^>/.test(t)) { push('transition', t.replace(/^>\s*/, '')); inDialogue = false; prevWasBlank = false; continue; }

      if (looksScene(t)) { push('scene', t); inDialogue = false; prevWasBlank = false; continue; }
      if (looksTransition(t)) { push('transition', t); inDialogue = false; prevWasBlank = false; continue; }
      if (looksShot(t) && !inDialogue) { push('shot', t); prevWasBlank = false; continue; }

      if (/^[\(（]/.test(t) && /[\)）]$/.test(t) && t.length <= 80) {
        push('parenthetical', t.replace(/^[\(（]\s*/, '').replace(/\s*[\)）]$/, ''));
        inDialogue = true; prevWasBlank = false; continue;
      }

      var nameKey = normName(t);
      var isCue = looksCharacter(t) && next && !looksScene(next) && !looksTransition(next) &&
        (known[nameKey] || prevWasBlank || !inDialogue);

      if (isCue) { push('character', t); inDialogue = true; prevWasBlank = false; continue; }
      if (inDialogue) { push('dialogue', t); prevWasBlank = false; continue; }

      push('action', t);
      prevWasBlank = false;
    }
    return out;
  }

  /* ---------- النوع اللي بعده ---------- */

  function nextType(type, empty) {
    switch (type) {
      case 'scene': return 'action';
      case 'character': return 'dialogue';
      case 'parenthetical': return 'dialogue';
      case 'dialogue': return empty ? 'character' : 'dialogue';
      case 'transition': return 'scene';
      case 'shot': return 'action';
      default: return 'action';
    }
  }

  function cycleType(type, dir) {
    var i = TYPES.indexOf(type);
    if (i < 0) i = 1;
    i = (i + (dir || 1) + TYPES.length) % TYPES.length;
    return TYPES[i];
  }

  /* ---------- العد ---------- */

  function words(s) {
    var t = String(s == null ? '' : s).trim();
    if (!t) return 0;
    var n = 0;
    t.split(/\s+/).forEach(function (w) { if (/[\p{L}\p{N}]/u.test(w)) n++; });
    return n;
  }

  /* الصفحة: A4 بهامش ٢٫٤ سم، وسطر عربي ١٢ نقطة بمسافة ١٫٣٥، ناقص هامش التذييل.
     ٤١ سطر. نفس الرقم بيستخدمه تقدير الصفحات وترقيم ملف الطباعة، عشان
     عدد الصفحات اللي الكاتب شايفه هو عدد الصفحات اللي في الـPDF. */
  var LINES_PER_PAGE = 39;

  /* السطر في ورقة الطباعة: A4، هامش ٢٫٢ سم، خط ١٢ نقطة، مسافة ١٫٣٥
     → ١٦٫٢ نقطة للسطر. عدد الحروف في السطر مقيس على الورقة مش على الشاشة. */
  var PT_LINE = 16.2;
  var TOP_PT = { scene: 20, action: 3, character: 10, parenthetical: 1, dialogue: 3, transition: 20, shot: 12 };

  function textLines(b) {
    var len = String(b.text || '').length;
    if (!len) return 0;
    switch (b.type) {
      case 'scene': return Math.max(1, Math.ceil(len / 66));
      case 'action': return Math.max(1, Math.ceil(len / 80));
      case 'character': return 1;
      case 'parenthetical': return Math.max(1, Math.ceil(len / 38));
      case 'dialogue': return Math.max(1, Math.ceil(len / 52));
      case 'transition': return 1;
      case 'shot': return 1;
      default: return Math.max(1, Math.ceil(len / 80));
    }
  }

  /* ارتفاع العنصر بالسطور: سطور نصه + الهامش اللي فوقه (كل الهوامش علوية
     في ورقة الطباعة، عشان الهوامش المتلاصقة متغيّرش الحساب). */
  function heightFor(b) {
    var top = TOP_PT[b.type] == null ? 3 : TOP_PT[b.type];
    return textLines(b) + top / PT_LINE;
  }

  function linesFor(b) { return textLines(b); }

  function lineKind(type) {
    if (type === 'dialogue' || type === 'parenthetical' || type === 'character') return 'dlg';
    if (type === 'action' || type === 'shot') return 'act';
    return 'other';
  }

  /* عدد الصفحات من نفس دالة التقسيم اللي الطباعة بتستخدمها، مش من تقدير
     موازي، عشان رقم الصفحة اللي الكاتب شايفه هو رقمها في الـPDF. */
  function pagesOf(blocks) {
    var pages = paginate(blocks);
    var lines = 0;
    pages.forEach(function (p) { lines += p.lines; });
    return { lines: lines, pages: pages.length };
  }

  /* تقسيم الصفحات: نفس ميزانية السطور اللي التقدير بيستخدمها، عشان
     عدد الصفحات على الشاشة هو عدد الصفحات في الـPDF. ومفيش صفحة بتنتهي
     بعنوان مشهد ولا باسم شخصية ولا بتوجيه سايب لوحده. */
  function paginate(blocks) {
    var pages = [], cur = [], lines = 0;
    (blocks || []).forEach(function (b) {
      if (!String(b.text || '').trim()) return;
      var l = heightFor(b);
      if (cur.length && lines + l > LINES_PER_PAGE) {
        pages.push({ blocks: cur, lines: lines });
        cur = []; lines = 0; l = heightFor(b);
      }
      cur.push(b); lines += l;
    });
    if (cur.length) pages.push({ blocks: cur, lines: lines });

    for (var i = 0; i < pages.length - 1; i++) {
      var pg = pages[i];
      while (pg.blocks.length > 1) {
        var last = pg.blocks[pg.blocks.length - 1];
        if (last.type !== 'scene' && last.type !== 'character' && last.type !== 'parenthetical') break;
        pg.blocks.pop();
        pages[i + 1].blocks.unshift(last);
        pg.lines -= heightFor(last);
      }
    }
    return pages;
  }

  /* ---------- الفهرسة ---------- */

  function episodeOf(project) {
    if (project && project.episodes && project.episodes.length) return project.episodes;
    return [{ id: 'ep1', title: '', blocks: (project && project.blocks) || [] }];
  }

  function blankBreakdown() {
    return {
      total: 0,
      m: { int_day: 0, int_night: 0, ext_day: 0, ext_night: 0 },
      extra: { dawn: 0, dusk: 0, cont: 0 },
      night: 0, day: 0,
      unstatedIo: [], unstatedTime: [], unstatedPlace: [],
      montage: 0, quickCut: 0, mixed: 0,
      locations: {},
      pages: 0, avgPages: 0, scenesPerPage: 0,
      longest: null, shortest: null,
      dlgLines: 0, actLines: 0, otherLines: 0
    };
  }

  function addSceneToBreakdown(bd, s, epIndex, epLabel) {
    var sl = s.slug;
    bd.total++;
    bd.pages += (s.pageLen || 0);
    bd.dlgLines += s.dlgLines;
    bd.actLines += s.actLines;
    bd.otherLines += s.otherLines;
    if (sl.montage) bd.montage++;
    if (sl.quickCut) bd.quickCut++;

    var cell = null;
    if (!sl.io) {
      bd.unstatedIo.push({ blockId: s.id, num: s.num, heading: s.heading, ep: epLabel, epIndex: epIndex });
    }
    if (!sl.time) {
      bd.unstatedTime.push({ blockId: s.id, num: s.num, heading: s.heading, ep: epLabel, epIndex: epIndex });
    }
    if (!sl.place) {
      bd.unstatedPlace.push({ blockId: s.id, num: s.num, heading: s.heading, ep: epLabel, epIndex: epIndex });
    }

    if (sl.io === 'intExt') bd.mixed++;

    if (sl.io && sl.time) {
      if (sl.time === 'dawn' || sl.time === 'dusk' || sl.time === 'cont') {
        bd.extra[sl.time]++;
      } else if (sl.io === 'int' || sl.io === 'ext') {
        cell = sl.io + '_' + sl.time;
        bd.m[cell]++;
        if (sl.time === 'night') bd.night++;
        else bd.day++;
      }
      /* داخلي/خارجي مع ليل أو نهار: بيتحسب في خانة مشتركة، مش في الأربع خانات */
    }

    var locKey = normPlace(sl.place);
    if (locKey) {
      var loc = bd.locations[locKey] || (bd.locations[locKey] = { name: sl.place, count: 0, scenes: [] });
      loc.count++;
      loc.scenes.push(s.num);
      if (!loc.name && sl.place) loc.name = sl.place;
    }

    var pl = s.pageLen || 0;
    if (!bd.longest || pl > (bd.longest.pageLen || 0)) bd.longest = { num: s.num, heading: s.heading, pageLen: pl, pages: s.pages, words: s.words, id: s.id, ep: epLabel };
    if (!bd.shortest || pl < (bd.shortest.pageLen || 9)) bd.shortest = { num: s.num, heading: s.heading, pageLen: pl, pages: s.pages, words: s.words, id: s.id, ep: epLabel };
  }

  function finishBreakdown(bd) {
    bd.avgPages = bd.total ? bd.pages / bd.total : 0;
    bd.scenesPerPage = bd.pages ? bd.total / bd.pages : 0;
    bd.locationList = Object.keys(bd.locations).map(function (k) {
      var l = bd.locations[k];
      return { key: k, name: l.name || k, count: l.count, scenes: l.scenes };
    }).sort(function (a, b) { return b.count - a.count || a.name.localeCompare(b.name, 'ar'); });
    return bd;
  }

  function mergeBreakdown(into, from) {
    into.total += from.total;
    into.pages += from.pages;
    into.dlgLines += from.dlgLines;
    into.actLines += from.actLines;
    into.otherLines += from.otherLines;
    into.montage += from.montage;
    into.quickCut += from.quickCut;
    into.mixed += from.mixed;
    into.night += from.night;
    into.day += from.day;
    ['int_day', 'int_night', 'ext_day', 'ext_night'].forEach(function (k) { into.m[k] += from.m[k]; });
    ['dawn', 'dusk', 'cont'].forEach(function (k) { into.extra[k] += from.extra[k]; });
    into.unstatedIo = into.unstatedIo.concat(from.unstatedIo);
    into.unstatedTime = into.unstatedTime.concat(from.unstatedTime);
    into.unstatedPlace = into.unstatedPlace.concat(from.unstatedPlace);
    Object.keys(from.locations).forEach(function (k) {
      var src = from.locations[k];
      var dst = into.locations[k] || (into.locations[k] = { name: src.name, count: 0, scenes: [] });
      dst.count += src.count;
      dst.scenes = dst.scenes.concat(src.scenes);
    });
    if (from.longest && (!into.longest || from.longest.pageLen > into.longest.pageLen)) into.longest = from.longest;
    if (from.shortest && (!into.shortest || from.shortest.pageLen < into.shortest.pageLen)) into.shortest = from.shortest;
    return into;
  }

  function analyse(project) {
    var eps = episodeOf(project);
    var decisions = project.merges || {};
    var display = {};

    function canon(key) {
      var seen = {};
      var k = key;
      while (decisions[k] && !seen[k]) { seen[k] = 1; k = decisions[k]; }
      return k;
    }

    var result = {
      episodes: [],
      totals: { scenes: 0, french: 0, dialogues: 0, words: 0, pages: 0, lines: 0, characters: 0 },
      chars: {},
      byBlock: {},
      breakdown: blankBreakdown()
    };

    eps.forEach(function (ep, epIndex) {
      var epLabel = project.kind === 'series' ? (ep.title || ('الحلقة ' + (epIndex + 1))) : '';
      var e = { id: ep.id, index: epIndex, title: ep.title || '', scenes: 0, french: 0, dialogues: 0, words: 0, pages: 0, lines: 0, sceneList: [], breakdown: blankBreakdown() };
      var scene = null;
      var fs = null;
      var fsCount = 0;
      var pending = null;
      var blocks = ep.blocks || [];

      blocks.forEach(function (b, i) {
        if (b.type === 'scene') {
          e.scenes++;
          scene = {
            num: e.scenes, id: b.id, heading: b.text, french: [], chars: {}, dialogues: 0, words: 0,
            blockId: b.id, start: i, end: i, dlgLines: 0, actLines: 0, otherLines: 0, pages: 0, slug: parseSlug(b.text)
          };
          e.sceneList.push(scene);
          fs = null;
          pending = null;
          result.byBlock[b.id] = { epId: ep.id, sceneNum: scene.num, fsNum: null, startsScene: true };
          return;
        }

        if (b.type === 'character') {
          var key = canon(normName(b.text));
          if (key && !display[key]) display[key] = String(b.text || '').trim();
          pending = key || null;
          if (!key) return;
          if (!scene) {
            scene = { num: 0, id: '__head' + ep.id, heading: '', french: [], chars: {}, dialogues: 0, words: 0, blockId: null, start: 0, end: 0, dlgLines: 0, actLines: 0, otherLines: 0, pages: 0, slug: parseSlug('') };
            e.sceneList.push(scene);
          }
          if (!fs || !fs.set[key]) {
            fsCount++;
            fs = { num: fsCount, id: b.id, set: {}, chars: [], dialogues: 0, words: 0 };
            fs.set[key] = 1;
            fs.chars.push(key);
            scene.french.push(fs);
            scene.chars[key] = 1;
          }
          result.byBlock[b.id] = { epId: ep.id, sceneNum: scene.num, fsNum: fs ? fs.num : null };
          return;
        }

        if (b.type === 'dialogue') {
          var w = words(b.text);
          if (!scene) {
            scene = { num: 0, id: '__head' + ep.id, heading: '', french: [], chars: {}, dialogues: 0, words: 0, blockId: null, start: 0, end: 0, dlgLines: 0, actLines: 0, otherLines: 0, pages: 0, slug: parseSlug('') };
            e.sceneList.push(scene);
          }
          if (!fs) {
            fsCount++;
            fs = { num: fsCount, id: b.id, set: {}, chars: [], dialogues: 0, words: 0 };
            scene.french.push(fs);
          }
          if (pending) {
            if (!fs.set[pending]) { fs.set[pending] = 1; fs.chars.push(pending); }
            scene.chars[pending] = 1;
          }
          fs.dialogues++;
          fs.words += w;
          scene.dialogues++;
          scene.words += w;
          e.dialogues++;
          e.words += w;
          if (scene.end === 0 || scene.end < i) scene.end = i;

          if (pending) {
            var st = result.chars[pending] || (result.chars[pending] = {
              key: pending, name: '', scenes: 0, french: 0, dialogues: 0, words: 0,
              sceneSet: {}, fsSet: {}, firstScene: null, lastScene: null, episodes: {}
            });
            st.dialogues++;
            st.words += w;
            st.sceneSet[scene.id] = 1;
            st.fsSet[fs.id] = 1;
            if (scene.num) {
              if (st.firstScene == null || scene.num < st.firstScene) st.firstScene = scene.num;
              if (st.lastScene == null || scene.num > st.lastScene) st.lastScene = scene.num;
            }
            st.episodes[ep.id] = (st.episodes[ep.id] || 0) + 1;
          }
          result.byBlock[b.id] = { epId: ep.id, sceneNum: scene.num, fsNum: fs ? fs.num : null };
          return;
        }

        if (b.type === 'parenthetical' || b.type === 'action' || b.type === 'shot' || b.type === 'transition') {
          result.byBlock[b.id] = { epId: ep.id, sceneNum: scene ? scene.num : null, fsNum: fs ? fs.num : null };
        }
      });

      /* سطور وصفحات كل مشهد: من عنوانه لحد ما المشهد اللي بعده يبدأ */
      e.sceneList.forEach(function (s, si) {
        if (s.blockId == null) return;
        var nextStart = blocks.length;
        for (var k = si + 1; k < e.sceneList.length; k++) {
          if (e.sceneList[k].blockId != null) { nextStart = e.sceneList[k].start; break; }
        }
        var slice = blocks.slice(s.start, nextStart);
        slice.forEach(function (b) {
          var n = heightFor(b);
          var k = lineKind(b.type);
          if (k === 'dlg') s.dlgLines += n;
          else if (k === 'act') s.actLines += n;
          else s.otherLines += n;
        });
        var pg = pagesOf(slice);
        s.lines = pg.lines;
        s.pageLen = pg.lines / LINES_PER_PAGE;
        s.pages = Math.max(0.1, Math.round(s.pageLen * 10) / 10);
      });

      e.french = fsCount;
      var pg = pagesOf(blocks);
      e.pages = pg.pages;
      e.lines = pg.lines;

      e.sceneList.forEach(function (s) {
        s.charKeys = Object.keys(s.chars);
        if (s.blockId != null) addSceneToBreakdown(e.breakdown, s, epIndex, epLabel);
      });
      finishBreakdown(e.breakdown);
      mergeBreakdown(result.breakdown, e.breakdown);

      result.episodes.push(e);
      result.totals.scenes += e.scenes;
      result.totals.french += e.french;
      result.totals.dialogues += e.dialogues;
      result.totals.words += e.words;
      result.totals.pages += e.pages;
      result.totals.lines += e.lines;
    });

    finishBreakdown(result.breakdown);

    var list = [];
    Object.keys(result.chars).forEach(function (key) {
      var c = result.chars[key];
      c.scenes = Object.keys(c.sceneSet).length;
      c.french = Object.keys(c.fsSet).length;
      c.name = display[key] || key;
      c.share = result.totals.words ? c.words / result.totals.words : 0;
      list.push(c);
    });
    list.sort(function (a, b) { return b.words - a.words || b.scenes - a.scenes; });
    result.charList = list;
    result.totals.characters = list.length;

    var sugg = [];
    for (var i = 0; i < list.length; i++) {
      for (var j = i + 1; j < list.length; j++) {
        var a = list[i], b = list[j];
        if (a.key === b.key) continue;
        var d = distance(a.key, b.key);
        var near = d <= 2 && Math.min(a.key.length, b.key.length) >= 3;
        var prefix = a.key.length >= 4 && b.key.length >= 4 && (a.key.indexOf(b.key) === 0 || b.key.indexOf(a.key) === 0);
        if (near || prefix) sugg.push({ a: a, b: b, d: d });
      }
    }
    result.suggestions = sugg;
    return result;
  }

  /* ---------- التصدير ---------- */

  function projTitle(project) { return (project && project.title) || 'بلا عنوان'; }
  function projAuthor(project) { return (project && project.author) || ''; }

  function epTitle(project, ep, i) {
    if (project.kind !== 'series') return '';
    return ep.title || ('الحلقة ' + (i + 1));
  }

  function plain(project) {
    var out = [];
    episodeOf(project).forEach(function (ep, i) {
      var t = epTitle(project, ep, i);
      if (t) out.push('== ' + t + ' ==', '');
      (ep.blocks || []).forEach(function (b) {
        var tx = String(b.text || '').trim();
        if (!tx) return;
        if (b.type === 'character') out.push(tx + ':');
        else if (b.type === 'parenthetical') out.push('(' + tx + ')');
        else out.push(tx);
        if (b.type === 'dialogue') return;
        out.push('');
      });
    });
    out.push('');
    out.push('— ' + STAMP + ' —');
    return out.join('\n');
  }

  /* فاونتن: سيناريو عربي مش هيتقري لو اعتمدنا على قواعد فاونتن اللاتينية
     (عناوين INT/EXT وأسماء بحروف كابيتال). فبنستخدم الصيغ المفروضة:
     نقطة قبل عنوان المشهد، @ قبل اسم الشخصية، > قبل الانتقال. */
  function fountain(project) {
    var L = [];
    L.push('Title: ' + projTitle(project));
    if (projAuthor(project)) L.push('Author: ' + projAuthor(project));
    L.push('Draft date: ' + (project.date || ''));
    L.push('Notes: ' + STAMP);
    L.push('');

    var numbering = !(project.settings && project.settings.numberScenes === false);

    episodeOf(project).forEach(function (ep, i) {
      var t = epTitle(project, ep, i);
      if (t) L.push('# ' + t, '');
      var sceneNo = 0;
      (ep.blocks || []).forEach(function (b) {
        var tx = String(b.text || '').trim();
        if (!tx) return;
        if (b.type === 'scene') {
          sceneNo++;
          L.push('.' + tx + (numbering ? ' #' + sceneNo + '#' : ''));
          L.push('');
        } else if (b.type === 'character') {
          L.push('@' + tx);
        } else if (b.type === 'parenthetical') {
          L.push('(' + tx.replace(/^[\(（]\s*/, '').replace(/\s*[\)）]$/, '') + ')');
        } else if (b.type === 'dialogue') {
          L.push(tx);
          L.push('');
        } else if (b.type === 'transition') {
          L.push('> ' + tx);
          L.push('');
        } else if (b.type === 'shot') {
          L.push('! ' + tx);
          L.push('');
        } else {
          L.push(tx);
          L.push('');
        }
      });
    });
    return L.join('\n').replace(/\n{3,}/g, '\n\n');
  }

  /* مشهد واحد كنص: نفس علامات fountain()، لكن من غير أرقام مشاهد
     (الترقيم بيتولد من الترتيب على الطرفين، عشان ما يتجمدش في النص). */
  function sceneText(blocks) {
    var L = [];
    (blocks || []).forEach(function (b) {
      var tx = String(b.text || '').trim();
      if (!tx) return;
      if (b.type === 'scene') { L.push('.' + tx); L.push(''); }
      else if (b.type === 'character') { L.push('@' + tx); }
      else if (b.type === 'parenthetical') {
        L.push('(' + tx.replace(/^[\(（]\s*/, '').replace(/\s*[\)）]$/, '') + ')');
      } else if (b.type === 'transition') { L.push('> ' + tx); L.push(''); }
      else if (b.type === 'shot') { L.push('! ' + tx); L.push(''); }
      else { L.push(tx); L.push(''); }
    });
    return L.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  }

  /* السيناريو كقائمة مشاهد: المشهد بيبدأ عند سطر نوعه scene.
     أي سطور قبل أول سين بتتضم لأول مشهد، ما بتضيعش. */
  function scenesOf(blocks) {
    var out = [], cur = null, lead = [];
    (blocks || []).forEach(function (b) {
      if (b.type === 'scene') {
        if (cur) out.push(cur);
        cur = { id: b.id, head: b, blocks: [b] };
      } else if (cur) { cur.blocks.push(b); }
      else { lead.push(b); }
    });
    if (cur) out.push(cur);
    if (lead.length) {
      if (out.length) { out[0].blocks = lead.concat(out[0].blocks); }
      else { out.push({ id: lead[0].id, head: null, blocks: lead }); }
    }
    return out;
  }

  function xesc(s) {
    return String(s == null ? '' : s)
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  var FDX_TYPE = {
    scene: 'Scene Heading', action: 'Action', character: 'Character',
    parenthetical: 'Parenthetical', dialogue: 'Dialogue', transition: 'Transition', shot: 'Shot'
  };

  function fdx(project) {
    var out = [];
    out.push('<?xml version="1.0" encoding="UTF-8" standalone="no"?>');
    out.push('<!-- ' + STAMP + ' -->');
    out.push('<FinalDraft DocumentType="Script" Template="No" Version="5">');
    /* صفحة العنوان: المكان الطبيعي لاسم الأداة في فاينل درافت، مش متن المشاهد */
    out.push('<TitlePage><Content>' +
      '<Paragraph Type="Action" Alignment="Center"><Text>' + xesc(projTitle(project)) + '</Text></Paragraph>' +
      (projAuthor(project) ? '<Paragraph Type="Action" Alignment="Center"><Text>' + xesc(projAuthor(project)) + '</Text></Paragraph>' : '') +
      '<Paragraph Type="Action" Alignment="Center"><Text>' + xesc(STAMP) + '</Text></Paragraph>' +
      '</Content></TitlePage>');
    out.push('<Content>');
    episodeOf(project).forEach(function (ep, i) {
      var t = epTitle(project, ep, i);
      if (t) out.push('<Paragraph Type="Action" Alignment="Center"><Text>' + xesc(t) + '</Text></Paragraph>');
      var sceneNo = 0;
      (ep.blocks || []).forEach(function (b) {
        var tx = String(b.text || '');
        if (!tx.trim()) return;
        var type = FDX_TYPE[b.type] || 'Action';
        var extra = '';
        if (b.type === 'scene') {
          sceneNo++;
          extra = '<SceneProperties Number="' + sceneNo + '"/>';
        }
        out.push('<Paragraph Type="' + type + '">' + extra + '<Text>' + xesc(tx) + '</Text></Paragraph>');
      });
    });
    out.push('</Content>');
    out.push('</FinalDraft>');
    return out.join('\n');
  }

  /* ---------- مشروع جديد ---------- */

  function newProject(kind) {
    return {
      v: 1,
      id: uid('p'),
      kind: kind === 'series' ? 'series' : 'film',
      title: '',
      author: '',
      draft: 'المسودة الأولى',
      date: new Date().toISOString().slice(0, 10),
      episodes: [{ id: uid('e'), title: '', logline: '', blocks: [] }],
      series: { rows: [] },
      merges: {},
      decided: {},
      settings: { digits: 'lat', numberScenes: true, showFrench: true }
    };
  }

  var api = {
    TYPES: TYPES, LABEL: LABEL, SHORT: SHORT,
    uid: uid, num: num, normName: normName, normPlace: normPlace, distance: distance,
    looksScene: looksScene, looksTransition: looksTransition, looksShot: looksShot, looksCharacter: looksCharacter,
    parseSlug: parseSlug, buildSlug: buildSlug, ioLabel: ioLabel, timeLabel: timeLabel,
    parseText: parseText, nextType: nextType, cycleType: cycleType,
    sceneText: sceneText, scenesOf: scenesOf,
    words: words, pagesOf: pagesOf, linesFor: linesFor, lineKind: lineKind, paginate: paginate,
    analyse: analyse, episodeOf: episodeOf, STAMP: STAMP, LINES_PER_PAGE: LINES_PER_PAGE,
    plain: plain, fountain: fountain, fdx: fdx, newProject: newProject
  };

  if (typeof module === 'object' && module.exports) module.exports = api;
  root.SP = api;
})(typeof window !== 'undefined' ? window : globalThis);
