/* لوحة العمل: التفكيك، الشخصيات، المشاهد.
   بتطلّع HTML بس؛ الأحداث كلها بتتمسك في app.js بالتفويض. */
(function (root) {
  'use strict';

  var SP = root.SP;

  function h(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function nf(n, digits) {
    if (n == null || isNaN(n)) return '—';
    var s = typeof n === 'number' && n % 1 !== 0 ? n.toFixed(1) : String(n);
    return SP.num(s, digits === 'ar');
  }
  function pct(x, digits) {
    if (!x) return '٠٪';
    return SP.num(Math.round(x * 100), digits === 'ar') + '٪';
  }

  /* ---------- التفكيك ---------- */

  function bdChips(bd, d) {
    var chips = [];
    chips.push(['فجر', bd.extra.dawn]);
    chips.push(['غروب', bd.extra.dusk]);
    chips.push(['مستمر', bd.extra.cont]);
    chips.push(['داخلي/خارجي', bd.mixed]);
    return chips.map(function (c) {
      return '<span class="bd-chip">' + c[0] + ' <b>' + nf(c[1], d) + '</b></span>';
    }).join('');
  }

  function matrixRow(label, a, b, total, d) {
    function cell(v) {
      return '<td class="' + (v ? 'hot' : 'zero') + '">' + nf(v, d) + '</td>';
    }
    return '<tr><th>' + label + '</th>' + cell(a) + cell(b) + '<td><b>' + nf(total, d) + '</b></td></tr>';
  }

  function unstatedGroup(title, list, kind, d, epLabel) {
    if (!list.length) return '';
    var shown = list.slice(0, 6);
    var out = '<div class="bd-warn"><h4><span>' + title + '</span><span>' + nf(list.length, d) + '</span></h4><ul>';
    shown.forEach(function (s) {
      var label = (epLabel && s.ep ? s.ep + ' · ' : '') + 'م' + nf(s.num, d) + ' — ' + (s.heading || 'بدون نص');
      out += '<li>';
      if (kind === 'place') {
        out += '<button class="bd-see" data-act="focus-block" data-id="' + h(s.blockId) + '">' + h(label) + '</button>';
      } else {
        out += '<div>' + h(label) + '</div>';
        out += '<div class="bd-fix">';
        var opts = kind === 'io'
          ? [['داخلي', 'int'], ['خارجي', 'ext']]
          : [['نهار', 'day'], ['ليل', 'night'], ['فجر', 'dawn'], ['غروب', 'dusk'], ['مستمر', 'cont']];
        opts.forEach(function (o) {
          out += '<button data-act="fix-' + kind + '" data-id="' + h(s.blockId) + '" data-val="' + o[1] + '">' + o[0] + '</button>';
        });
        out += '</div>';
      }
      out += '</li>';
    });
    if (list.length > shown.length) {
      out += '<li class="bd-note">وفيه ' + nf(list.length - shown.length, d) + ' كمان في قائمة المشاهد.</li>';
    }
    out += '</ul></div>';
    return out;
  }

  function breakdown(st, an) {
    var d = st.project.settings.digits;
    var bd = an.breakdown;
    var epLabel = st.project.kind === 'series';

    if (!bd.total) {
      return '<div class="sp-panel"><div class="sp-empty">لسه مفيش مشاهد. ابدأ بعنوان مشهد زي «داخلي - البيت - ليل»، والتفكيك هيتحسب لوحده مع كل سطر بتكتبه.</div></div>';
    }

    var mi = bd.m.int_day + bd.m.int_night;
    var me = bd.m.ext_day + bd.m.ext_night;
    var dTot = bd.m.int_day + bd.m.ext_day;
    var nTot = bd.m.int_night + bd.m.ext_night;
    var cells = mi + me;

    var html = '<div class="sp-panel">';

    html += '<div class="bd-hero">' +
      '<div class="bd-k"><b>' + nf(bd.total, d) + '</b><span>مشهد</span></div>' +
      '<div class="bd-k"><b>' + nf(Math.max(1, an.totals.pages), d) + '</b><span>صفحة (تقدير)</span></div>' +
      '<div class="bd-k"><b>' + nf(bd.avgPages, d) + '</b><span>متوسط طول المشهد (صفحة)</span></div>' +
      '<div class="bd-k"><b>' + nf(bd.locationList.length, d) + '</b><span>مكان مختلف</span></div>' +
      '</div>';

    html += '<h3>داخلي / خارجي × نهار / ليل</h3>';
    html += '<table class="bd-mx"><thead><tr><th></th><th>نهار</th><th>ليل</th><th>المجموع</th></tr></thead><tbody>';
    html += matrixRow('داخلي', bd.m.int_day, bd.m.int_night, mi, d);
    html += matrixRow('خارجي', bd.m.ext_day, bd.m.ext_night, me, d);
    html += '<tr><th>المجموع</th><td><b>' + nf(dTot, d) + '</b></td><td><b>' + nf(nTot, d) + '</b></td><td><b>' + nf(cells, d) + '</b></td></tr>';
    html += '</tbody></table>';
    html += '<div class="bd-chips">' + bdChips(bd, d) + '</div>';
    if (cells + bd.extra.dawn + bd.extra.dusk + bd.extra.cont + bd.mixed < bd.total) {
      html += '<p class="bd-note">الخانات دي بتعدّ المشاهد اللي عنوانها حدد الاتنين. الباقي تحت، مش متخمين فيه.</p>';
    }

    html += '<h3>اللي بيتصوّر ليل</h3>';
    html += '<div class="bd-line"><span>مشاهد ليل (داخلي + خارجي)</span><span>' + nf(bd.night, d) + '</span></div>';
    if (bd.total) {
      html += '<div class="bd-bar"><i style="width:' + Math.round((bd.night / bd.total) * 100) + '%"></i></div>';
      html += '<p class="bd-note">' + pct(bd.night / bd.total, d) + ' من المشاهد ليل. كل مشهد ليلي بيغيّر خطة التصوير، وده اللي بيفرّق في الميزانية.</p>';
    }

    html += '<h3>مونتاج وقطع</h3>';
    html += '<div class="bd-line"><span>مشاهد مونتاج / تتابع</span><span>' + nf(bd.montage, d) + '</span></div>';
    html += '<div class="bd-line"><span>قطع سريع</span><span>' + nf(bd.quickCut, d) + '</span></div>';

    html += '<h3>الإيقاع</h3>';
    if (bd.longest) {
      html += '<div class="bd-line"><span>أطول مشهد (م' + nf(bd.longest.num, d) + ')</span><span>' + nf(bd.longest.pages, d) + ' ص</span></div>';
      html += '<button class="bd-see" data-act="focus-block" data-id="' + h(bd.longest.id) + '">' + h(bd.longest.heading) + '</button>';
      html += '<div class="bd-line"><span>أقصر مشهد (م' + nf(bd.shortest.num, d) + ')</span><span>' + nf(bd.shortest.pages, d) + ' ص</span></div>';
      html += '<button class="bd-see" data-act="focus-block" data-id="' + h(bd.shortest.id) + '">' + h(bd.shortest.heading) + '</button>';
    }
    var totLines = bd.dlgLines + bd.actLines;
    if (totLines) {
      html += '<div class="bd-line"><span>الحوار من السطور</span><span>' + pct(bd.dlgLines / totLines, d) + '</span></div>';
      html += '<div class="bd-line"><span>الحركة من السطور</span><span>' + pct(bd.actLines / totLines, d) + '</span></div>';
      html += '<div class="bd-line"><span>سطور الحوار في الصفحة</span><span>' + nf(bd.dlgLines / Math.max(1, bd.pages), d) + '</span></div>';
      html += '<div class="bd-line"><span>سطور الحركة في الصفحة</span><span>' + nf(bd.actLines / Math.max(1, bd.pages), d) + '</span></div>';
    }
    html += '<div class="bd-line"><span>مشاهد في الصفحة</span><span>' + nf(bd.scenesPerPage, d) + '</span></div>';

    html += '<h3>الأماكن</h3>';
    if (bd.locationList.length) {
      bd.locationList.slice(0, 12).forEach(function (l) {
        html += '<div class="bd-line"><span>' + h(l.name) + '</span><span>' + nf(l.count, d) + '</span></div>';
      });
      if (bd.locationList.length > 12) {
        html += '<p class="bd-note">و' + nf(bd.locationList.length - 12, d) + ' مكان كمان.</p>';
      }
    } else {
      html += '<p class="bd-note">مفيش أماكن مقروءة من العناوين لسه.</p>';
    }

    html += '<h3>اللي مقدرتش أقراه</h3>';
    if (!bd.unstatedIo.length && !bd.unstatedTime.length && !bd.unstatedPlace.length) {
      html += '<p class="bd-note">كل عناوين المشاهد مقروءة: داخلي/خارجي، والمكان، والوقت.</p>';
    } else {
      html += '<p class="bd-note">دوس على التصحيح وبيتكتب في العنوان فورًا. مفيش تخمين.</p>';
      html += unstatedGroup('من غير داخلي/خارجي', bd.unstatedIo, 'io', d, epLabel);
      html += unstatedGroup('من غير وقت (نهار/ليل)', bd.unstatedTime, 'time', d, epLabel);
      html += unstatedGroup('من غير مكان', bd.unstatedPlace, 'place', d, epLabel);
    }

    html += '</div>';
    return html;
  }

  /* ---------- الشخصيات ---------- */

  function characters(st, an) {
    var d = st.project.settings.digits;
    var list = an.charList;

    if (!list.length) {
      return '<div class="sp-panel"><div class="sp-empty">اكتب اسم شخصية في سطر لوحده، وبعده حوارها. الاسم بيتحفظ كشخصية، ولكل واحدة إحصائيتها هنا.</div></div>';
    }

    var html = '<div class="sp-panel">';

    an.suggestions.slice(0, 3).forEach(function (s) {
      html += '<div class="sp-sugg"><p>«' + h(s.a.name) + '» و«' + h(s.b.name) + '» قريبين من بعض. نفس الشخصية؟</p>' +
        '<div class="sp-sugg-b">' +
        '<button data-act="merge" data-a="' + h(s.b.key) + '" data-b="' + h(s.a.key) + '">أيوه، ادمجهم</button>' +
        '<button class="dim" data-act="dismiss" data-a="' + h(s.b.key) + '" data-b="' + h(s.a.key) + '">لأ، شخصيتين</button>' +
        '</div></div>';
    });

    html += '<h3>' + nf(list.length, d) + ' شخصية · ' + nf(an.totals.dialogues, d) + ' حوار</h3>';

    list.forEach(function (c) {
      var on = st.filter === c.key ? ' is-on' : '';
      html += '<div class="ch-row' + on + '" data-act="char-toggle" data-key="' + h(c.key) + '">' +
        '<div class="ch-name">' + h(c.name) +
        '<button class="ch-ren" data-act="char-rename" data-key="' + h(c.key) + '" title="تغيير الاسم في كل السيناريو">✎</button></div>' +
        '<div class="ch-num">' + pct(c.share, d) + '</div>' +
        '<div class="ch-meta">' +
        '<span>' + nf(c.scenes, d) + ' مشهد</span>' +
        '<span>' + nf(c.french, d) + ' مشهد فرنسي</span>' +
        '<span>' + nf(c.dialogues, d) + ' حوار</span>' +
        '<span>' + nf(c.words, d) + ' كلمة</span>' +
        (c.firstScene != null ? '<span>من م' + nf(c.firstScene, d) + ' ل م' + nf(c.lastScene, d) + '</span>' : '') +
        '</div></div>';
    });

    html += '<p class="bd-note">الحضور محسوب من الحوار المسند للشخصية، مش من ذكر اسمها في الحركة. المشهد الفرنسي بيبدأ كل ما شخصية تتكلم أول مرة في مشهد.</p>';
    html += '</div>';
    return html;
  }

  /* ---------- المشاهد ---------- */

  function scenes(st, an) {
    var d = st.project.settings.digits;
    var isSeries = st.project.kind === 'series';
    var eps = an.episodes;
    var html = '<div class="sp-panel">';

    if (isSeries) {
      html += '<div class="bd-chips" style="margin:0 0 10px">';
      eps.forEach(function (e, i) {
        var on = st.epFilter === e.id;
        html += '<button class="bd-chip" style="cursor:pointer;' + (on ? 'background:#14202b;color:#fdfaf3;border-color:#14202b' : '') +
          '" data-act="ep-filter" data-ep="' + h(e.id) + '">' + h(e.title || ('حلقة ' + (i + 1))) + '</button>';
      });
      html += '</div>';
    }

    eps.forEach(function (e, i) {
      if (isSeries && st.epFilter && st.epFilter !== e.id) return;
      if (isSeries) {
        html += '<h3>' + h(e.title || ('الحلقة ' + (i + 1))) + ' · ' + nf(e.scenes, d) + ' مشهد · ' + nf(e.pages, d) + ' ص</h3>';
      } else {
        html += '<h3>' + nf(e.scenes, d) + ' مشهد · ' + nf(e.pages, d) + ' صفحة · ' + nf(e.french, d) + ' مشهد فرنسي</h3>';
      }
      if (!e.sceneList.length) {
        html += '<div class="sp-empty">مفيش مشاهد في الحلقة دي لسه.</div>';
        return;
      }
      e.sceneList.forEach(function (s) {
        var q = (!s.slug.io || !s.slug.time || !s.slug.place) ? ' q' : '';
        var meta = [];
        if (s.slug.io) meta.push(SP.ioLabel(s.slug.io));
        if (s.slug.time) meta.push(SP.timeLabel(s.slug.time));
        if (s.slug.place) meta.push(s.slug.place);
        meta.push(nf(s.french.length, d) + ' فرنسي');
        meta.push(nf(s.pages, d) + ' ص');
        if (s.charKeys.length) meta.push(nf(s.charKeys.length, d) + ' شخصية');
        html += '<div class="sc-row" data-act="focus-block" data-id="' + h(s.id) + '">' +
          '<span class="sc-num' + q + '">' + nf(s.num, d) + '</span>' +
          '<span class="sc-body"><span class="sc-head">' + h(s.heading || 'بدون عنوان') + '</span>' +
          '<span class="sc-meta">' + meta.map(h).join(' · ') + '</span></span></div>';
      });
    });

    html += '</div>';
    return html;
  }

  root.SPP = { breakdown: breakdown, characters: characters, scenes: scenes, h: h, nf: nf, pct: pct };
})(window);
