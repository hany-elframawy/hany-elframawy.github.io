/* جدول المسلسلات، ونوافذ التصدير والمشاريع والإعدادات. */
(function (root) {
  'use strict';

  var SP = root.SP, P = root.SPP;
  var h = P.h, nf = P.nf;

  /* ---------- الجدول ---------- */

  function rowsOf(project, epId) {
    if (!project.series) project.series = { rows: [] };
    if (!project.series.rows) project.series.rows = [];
    return project.series.rows.filter(function (r) { return r.epId === epId; });
  }

  function table(st, an) {
    var d = st.project.settings.digits;
    var p = st.project;
    var eps = SP.episodeOf(p);
    var html = '<div class="sp-panel">';

    html += '<h3>جدول المسلسل</h3>';
    html += '<p class="bd-note" style="margin-top:0">صف لكل مشهد: داخلي/خارجي، المكان، الوقت، الشخصيات، والملخص. الأرقام بتتعد لوحدها بالترتيب، وعدد الصفحات بيتجمع لكل حلقة.</p>';

    eps.forEach(function (ep, i) {
      var rows = rowsOf(p, ep.id);
      var sumPages = 0;
      rows.forEach(function (r) { sumPages += Number(String(r.pages).replace(/[^\d.]/g, '')) || 0; });
      var epName = ep.title || ('الحلقة ' + (i + 1));

      html += '<div class="tbl-wrap" style="margin-bottom:12px">';
      html += '<table class="tbl"><thead><tr>' +
        '<th class="c-no">م</th><th class="c-io">د/خ</th><th>المكان</th><th class="c-time">الوقت</th>' +
        '<th>الشخصيات</th><th>الملخص</th><th class="c-pg">صفحات</th><th class="c-del"></th></tr></thead><tbody>';
      html += '<tr class="ep-head"><td colspan="8"><div class="sp-row">' +
        '<div style="flex:1;min-width:0">' +
        '<input class="ep-in" data-ep="' + h(ep.id) + '" data-epf="title" value="' + h(epName) + '" aria-label="اسم الحلقة">' +
        '<span class="ep-sum">' + nf(rows.length, d) + ' مشهد · ' + nf(sumPages, d) + ' ص</span>' +
        '<input class="ep-log" data-ep="' + h(ep.id) + '" data-epf="logline" value="' + h(ep.logline || '') + '" placeholder="لوجلاين الحلقة (اختياري)" aria-label="لوجلاين الحلقة">' +
        '</div></div></td></tr>';

      if (!rows.length) {
        html += '<tr><td colspan="8" style="padding:12px;color:var(--muted);font-size:12.5px">مفيش صفوف. زوّد صف وابدأ تفكيك الحلقة.</td></tr>';
      }

      rows.forEach(function (r, idx) {
        html += '<tr data-row="' + h(r.id) + '">' +
          '<td class="c-no">' + nf(idx + 1, d) + '</td>' +
          '<td class="c-io"><div contenteditable="true" data-row="' + h(r.id) + '" data-col="io">' + h(r.io || '') + '</div></td>' +
          '<td><div contenteditable="true" data-row="' + h(r.id) + '" data-col="place">' + h(r.place || '') + '</div></td>' +
          '<td class="c-time"><div contenteditable="true" data-row="' + h(r.id) + '" data-col="time">' + h(r.time || '') + '</div></td>' +
          '<td><div contenteditable="true" data-row="' + h(r.id) + '" data-col="chars">' + h(r.chars || '') + '</div></td>' +
          '<td><div contenteditable="true" data-row="' + h(r.id) + '" data-col="summary">' + h(r.summary || '') + '</div></td>' +
          '<td class="c-pg"><div contenteditable="true" data-row="' + h(r.id) + '" data-col="pages">' + h(r.pages || '') + '</div></td>' +
          '<td class="c-del"><button class="row-del" data-act="del-row" data-id="' + h(r.id) + '" title="حذف الصف">×</button></td>' +
          '</tr>';
      });
      html += '</tbody></table></div>';
      html += '<div class="tbl-foot"><button class="sp-btn" data-act="add-row" data-ep="' + h(ep.id) + '">+ صف مشهد</button></div>';
    });

    if (p.kind === 'series') {
      html += '<div class="tbl-foot"><button class="sp-btn sp-btn-ghost" data-act="add-ep">+ حلقة جديدة</button>' +
        '<button class="sp-btn sp-btn-ghost" data-act="csv">تنزيل الجدول CSV</button></div>';
    } else {
      html += '<div class="tbl-foot"><button class="sp-btn sp-btn-ghost" data-act="csv">تنزيل الجدول CSV</button></div>';
      html += '<p class="bd-note">لو العمل مسلسل، حوّله من «فيلم / مسلسل» فوق، والجدول هياخد حلقة لكل جزء.</p>';
    }

    html += '</div>';
    return html;
  }

  /* ---------- تنزيل ---------- */

  function download(name, data, mime) {
    var blob = data instanceof Uint8Array ? new Blob([data], { type: mime }) : new Blob([data], { type: mime });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
  }

  function safeName(s) {
    return String(s || 'سيناريو').replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim().slice(0, 60) || 'سيناريو';
  }

  function csv(st) {
    var p = st.project;
    var d = p.settings.digits;
    var eps = SP.episodeOf(p);
    var out = [['الحلقة', 'م', 'داخلي/خارجي', 'المكان', 'الوقت', 'الشخصيات', 'الملخص', 'صفحات']];
    eps.forEach(function (ep, i) {
      var rows = rowsOf(p, ep.id);
      var name = ep.title || ('الحلقة ' + (i + 1));
      rows.forEach(function (r, idx) {
        out.push([name, String(idx + 1), r.io || '', r.place || '', r.time || '', r.chars || '', r.summary || '', r.pages || '']);
      });
    });
    var text = out.map(function (row) {
      return row.map(function (c) {
        var s = String(c).replace(/"/g, '""');
        return /[",\n]/.test(s) ? '"' + s + '"' : s;
      }).join(',');
    }).join('\r\n');
    download(safeName(p.title) + ' - جدول.csv', '\ufeff' + text, 'text/csv;charset=utf-8');
  }

  /* ---------- نسخة ويب ---------- */

  function htmlDoc(p) {
    var esc = P.h;
    var css = 'body{margin:0;background:#f4eee1;color:#14202b;font-family:"Noto Naskh Arabic","Amiri",Georgia,serif}' +
      '.page{max-width:760px;margin:0 auto;background:#fffdf8;padding:56px 64px;line-height:1.9;font-size:16px}' +
      '.head{text-align:center;border-bottom:1px solid #d3c4a8;padding-bottom:18px;margin-bottom:26px}' +
      '.head h1{margin:0 0 6px;font-size:24px}.head p{margin:0;color:#666c78;font-size:13px}' +
      '.ep{text-align:center;font-weight:700;margin:34px 0 10px}' +
      '.t-scene{font-weight:700;margin:24px 0 4px}.t-scene .n{color:#8a8071;font-size:12px;margin-inline-end:8px}' +
      '.t-action{margin:6px 0}.t-character{margin:12px 0 0;margin-inline-start:34%;font-weight:600}' +
      '.t-parenthetical{margin:0;margin-inline-start:27%;width:48%;font-style:italic;color:#3b4252}' +
      '.t-dialogue{margin:0 0 9px;margin-inline-start:20%;width:64%}' +
      '.t-transition{margin:16px 0;text-align:end;font-weight:600}.t-shot{margin:12px 0;font-weight:700}' +
      '.foot{margin-top:40px;padding-top:10px;border-top:1px solid #d3c4a8;font-family:"IBM Plex Sans Arabic",sans-serif;font-size:11px;color:#8a8071;text-align:center}' + '.foot .ft-title{display:block;margin-top:4px}' +
      '@media print{body{background:#fff}.page{box-shadow:none;padding:0;max-width:none}}';

    var body = '<div class="head"><h1>' + esc(p.title || 'بلا عنوان') + '</h1><p>' +
      esc([p.author, p.draft, p.date].filter(Boolean).join(' · ')) + '</p></div>';

    SP.episodeOf(p).forEach(function (ep, i) {
      if (p.kind === 'series') body += '<div class="ep">' + esc(ep.title || ('الحلقة ' + (i + 1))) + '</div>';
      var n = 0;
      (ep.blocks || []).forEach(function (b) {
        var tx = String(b.text || '').trim();
        if (!tx) return;
        if (b.type === 'scene') {
          n++;
          body += '<p class="t-scene"><span class="n">' + esc(String(n)) + '</span>' + esc(tx) + '</p>';
        } else if (b.type === 'parenthetical') {
          body += '<p class="t-parenthetical">(' + esc(tx.replace(/^[\(（]\s*/, '').replace(/\s*[\)）]$/, '')) + ')</p>';
        } else {
          body += '<p class="t-' + esc(b.type) + '">' + esc(tx) + '</p>';
        }
      });
    });

    var mark = (root.SPMARK && root.SPMARK.dataUrl)
      ? '<img src="' + root.SPMARK.dataUrl + '" alt="" style="height:8.5pt;width:auto;vertical-align:baseline;margin-inline-end:5pt">'
      : '';
    body += '<div class="foot"><span dir="ltr">' + mark + esc(SP.STAMP) + '</span>' + (p.title ? '<span class="ft-title">' + esc(p.title) + '</span>' : '') + '</div>';

    return '<!doctype html>\n<html lang="ar" dir="rtl"><head><meta charset="utf-8">' +
      '<meta name="viewport" content="width=device-width, initial-scale=1">' +
      '<title>' + esc(p.title || 'سيناريو') + '</title>' +
      '<link href="https://fonts.googleapis.com/css2?family=Noto+Naskh+Arabic:wght@400;600;700&display=swap" rel="stylesheet">' +
      '<style>' + css + '</style></head><body><div class="page">' + body + '</div></body></html>';
  }

  /* ---------- النوافذ ---------- */

  function sheetExport(st) {
    var p = st.project;
    return '<p>كل صيغة ليها فايدة مختلفة. الملفات بتنزل على جهازك.</p>' +
      '<div class="sp-list">' +
      '<button data-act="dl-pdf">PDF — للطباعة والإرسال' +
      '<small>بيتطبع من المتصفح: اختار «حفظ كـ PDF». الشكل بيطلع سليم، لكن طبقة النص العربي في تصدير المتصفح مش موثوقة للنسخ والبحث. لو محتاج نص يتنسخ، خُد الوورد أو Final Draft.</small></button>' +
      '<button data-act="dl-html">نسخة ويب (.html)' +
      '<small>ملف واحد بيفتح في أي متصفح، النص فيه حقيقي بيتنسخ وبيتدوّر عليه، وبيتطبع صح.</small></button>' +
      '<button data-act="dl-fdx">Final Draft (.fdx)' +
      '<small>بيفتح في فاينل درافت وفي كذا برنامج تاني. بيحمل نوع كل عنصر وأرقام المشاهد.</small></button>' +
      '<button data-act="dl-fountain">Fountain (.fountain)' +
      '<small>نص مفتوح بيقراه هايلاند وWriterDuet. مكتوب بصيغ فاونتن المفروضة عشان العربي يتقري صح.</small></button>' +
      '<button data-act="dl-docx">وورد (.docx)' +
      '<small>الاتجاه والهوامش والخط العربي متكتوبين في الملف نفسه (bidi + rtl).</small></button>' +
      '<button data-act="dl-txt">نص عادي (.txt)' +
      '<small>نسخة احتياطية بسيطة، بتفتح في أي حاجة.</small></button>' +
      '</div>' +
      '<div class="sp-sep"></div>' +
      '<div class="sp-list">' +
      '<button data-act="proj-export">ملف المشروع (.json)' +
      '<small>ده اللي بيفتح تاني هنا بكل حاجة: الشخصيات، القرارات، والجدول. احتفظ بيه.</small></button>' +
      '</div>' +
      '<p class="bd-note">الاسم في الملفات: ' + h(p.title || 'بلا عنوان') + (p.author ? ' — ' + h(p.author) : '') + '</p>' +
      '<p class="bd-note">كل ملف خارج من هنا بيشيل في الهامش: «' + h(SP.STAMP) + '»، وفي الوورد والـPDF معاه رقم الصفحة.</p>';
  }

  function sheetProjects(st) {
    var ids = Object.keys(st.projects);
    var html = '<p>المشاريع محفوظة في المتصفح ده على الجهاز ده. مفيش حساب ومفيش رفع.</p><div class="sp-list">';
    if (!ids.length) html += '<p class="bd-note">مفيش مشاريع محفوظة.</p>';
    ids.forEach(function (id) {
      var p = st.projects[id];
      var cur = st.project && st.project.id === id;
      html += '<div class="sp-row" style="border:1px solid var(--line);border-radius:8px;padding:9px 11px;background:#fffdf8">' +
        '<div style="min-width:0"><div style="font-size:13.5px">' + h(p.title || 'بلا عنوان') + (cur ? ' <span style="color:var(--muted);font-size:11.5px">(الحالي)</span>' : '') + '</div>' +
        '<small style="color:var(--muted);font-size:11.5px">' + h(p.kind === 'series' ? 'مسلسل' : 'فيلم') + ' · ' + h(p.date || '') + '</small></div>' +
        '<div style="display:flex;gap:6px">' +
        (cur ? '' : '<button class="sp-btn" data-act="proj-open" data-id="' + h(id) + '">افتح</button>') +
        '<button class="sp-btn" data-act="proj-del" data-id="' + h(id) + '">حذف</button>' +
        '</div></div>';
    });
    html += '</div><div class="sp-sep"></div><div class="sp-list">' +
      '<button data-act="proj-new">مشروع جديد</button>' +
      '<button data-act="proj-import">فتح ملف مشروع (.json) أو نص سيناريو (.txt / .fountain)</button>' +
      '</div>';
    return html;
  }

  function sheetSettings(st) {
    var p = st.project;
    var s = p.settings;
    return '<div class="sp-field"><span>أرقام المشاهد</span><select data-set="digits">' +
      '<option value="lat"' + (s.digits !== 'ar' ? ' selected' : '') + '>لاتينية (1 2 3)</option>' +
      '<option value="ar"' + (s.digits === 'ar' ? ' selected' : '') + '>عربية (١ ٢ ٣)</option></select></div>' +
      '<div class="sp-field"><span>ترقيم المشاهد في التصدير</span><select data-set="numberScenes">' +
      '<option value="1"' + (s.numberScenes !== false ? ' selected' : '') + '>يتكتب</option>' +
      '<option value="0"' + (s.numberScenes === false ? ' selected' : '') + '>من غيره</option></select></div>' +
      '<div class="sp-field"><span>علامات المشاهد الفرنسية على الورقة</span><select data-set="showFrench">' +
      '<option value="1"' + (s.showFrench !== false ? ' selected' : '') + '>تظهر</option>' +
      '<option value="0"' + (s.showFrench === false ? ' selected' : '') + '>تختفي</option></select></div>' +
      '<div class="sp-field"><span>اسم المؤلف</span><input type="text" data-set="author" value="' + h(p.author || '') + '" placeholder="اسمك"></div>' +
      '<div class="sp-field"><span>المسودة</span><input type="text" data-set="draft" value="' + h(p.draft || '') + '" placeholder="المسودة الأولى"></div>' +
      '<div class="sp-field"><span>التاريخ</span><input type="text" data-set="date" value="' + h(p.date || '') + '" placeholder="2026-01-01"></div>' +
      '<p class="bd-note">الأرقام العربية اختيار ذوق؛ أرقام المشاهد اللاتينية هي المعتادة في نسخ التصوير.</p>';
  }

  root.SPPX = {
    table: table, csv: csv, download: download, safeName: safeName, htmlDoc: htmlDoc,
    sheetExport: sheetExport, sheetProjects: sheetProjects, sheetSettings: sheetSettings
  };
})(window);
