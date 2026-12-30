/* واجهة التدقيق من جوه محرر السيناريو: طلب الكاتب، وشاشة المدقق.
   الخدمة نفسها في server.js؛ هنا الشاشة بس. */
(function (root) {
  'use strict';

  var SP = root.SP, SRV = root.SPSRV;

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function $(sel, r) { return (r || document).querySelector(sel); }
  function num(n) { return Number(n || 0).toLocaleString('ar-EG'); }
  function when(iso) {
    if (!iso) return '';
    try {
      return new Date(iso).toLocaleDateString('ar-EG', { year: 'numeric', month: 'long', day: 'numeric' });
    } catch (e) { return ''; }
  }
  function toast(t, bad) {
    var el = document.getElementById('toast');
    if (!el) return;
    el.textContent = t;
    el.className = 'sp-toast on' + (bad ? ' bad' : '');
    clearTimeout(el._t);
    el._t = setTimeout(function () { el.className = 'sp-toast'; }, 3200);
  }

  /* ================= سعر واحد، في مكان واحد ================= */
  function priceLine(q, busy) {
    if (busy) return '<div class="pr-price"><span class="pr-note">بنحسب السعر…</span></div>';
    if (!q) return '<div class="pr-price"><span class="pr-note">اختار مشهد واحد على الأقل.</span></div>';
    var p = q.price;
    return '<div class="pr-price">' +
      '<div class="pr-gross"><b>' + esc(SRV.egp(p.gross)) + '</b>' +
      '<span>الإجمالي شامل الضريبة</span></div>' +
      '<div class="pr-facts">' + [
        num(q.word_count) + ' كلمة',
        num(q.chapter_count) + ' مشهد',
        'صافي ' + esc(SRV.egp(p.net)),
        'ضريبة ' + num(p.bp / 100) + '٪ = ' + esc(SRV.egp(p.vat))
      ].map(function (t) { return '<span>' + t + '</span>'; }).join('<i>·</i>') + '</div>' +
      '<p class="pr-fine">السعر من صف الأسعار نفسه: ' + esc(SRV.egp((q.client_price_per_word || 0) * 100)) +
      ' لكل ١٠٠ كلمة صافي، والضريبة بتتضاف فوقه. العدد بيتحسب من نص المشاهد على السيرفر، ' +
      'مش من رقم بيبعته المتصفح. مفيش دفع على الموقع — الدار بتتفق معاك على طريقة السداد.</p>' +
      '</div>';
  }

  function notSigned() {
    return '<div class="pr-gate">' +
      '<p>التدقيق بيحتاج حساب. سجّل الدخول من مساحة الكاتب، وبعدها ارجع هنا وهتلاقي مشاهدك.</p>' +
      '<p><a class="pr-btn" href="../write/index.html">مساحة الكاتب — تسجيل الدخول</a></p>' +
      '</div>';
  }

  /* ================= شاشة الكاتب ================= */
  var W = { rows: [], picked: {}, q: null, busy: false, workId: null, err: null, jobs: [] };

  async function openWriterSheet(A) {
    var box = document.getElementById('sheet-body');
    var sheet = document.getElementById('sheet');
    document.getElementById('sheet-title').textContent = 'تدقيق لغوي';
    sheet.hidden = false;
    box.innerHTML = '<p class="pr-note">بنقرا مشاهدك…</p>';
    W = { rows: [], picked: {}, q: null, busy: false, workId: null, err: null, jobs: [] };
    try {
      var s = await SRV.who();
      if (!s) { box.innerHTML = notSigned(); return; }
      var res = await SRV.syncForJob(A.project, function (i, n) {
        var note = $('.pr-note', box);
        if (note) note.textContent = 'بنكتب المشهد ' + num(i) + ' من ' + num(n) + '…';
      });
      W.workId = res.workId;
      W.rows = res.rows;
      W.rows.forEach(function (r) { W.picked[r.id] = true; });
      A.save && A.save();
      await refreshQuote();
      await refreshJobs();
      renderSheet(A);
    } catch (e) {
      box.innerHTML = '<p class="pr-err">' + esc(SRV.msg(e)) + '</p>';
    }
  }

  function pickedIds() {
    return W.rows.filter(function (r) { return W.picked[r.id]; }).map(function (r) { return r.id; });
  }

  async function refreshQuote() {
    var ids = pickedIds();
    if (!ids.length) { W.q = null; return; }
    W.q = await SRV.quote(W.workId, ids);
  }

  async function refreshJobs() {
    try {
      var all = await SRV.myJobs();
      W.jobs = all.filter(function (j) { return j.work_id === W.workId; });
    } catch (e) { W.jobs = []; }
  }

  function renderSheet(A) {
    var box = document.getElementById('sheet-body');
    var allOn = W.rows.length && pickedIds().length === W.rows.length;
    var rows = W.rows.map(function (r) {
      return '<li><label><input type="checkbox" data-pr="pick" data-id="' + esc(r.id) + '"' +
        (W.picked[r.id] ? ' checked' : '') + '> <span>' + esc(r.label) + '</span>' +
        '<i class="pr-wc">' + num(String(r.body).split(/\s+/).filter(Boolean).length) + '</i></label></li>';
    }).join('');

    var done = W.jobs.filter(function (j) { return j.status === 'done'; });
    var open = W.jobs.filter(function (j) { return j.status !== 'done' && j.status !== 'cancelled'; });

    box.innerHTML =
      '<p class="pr-lead">اختار مشهد واحد أو كام مشهد أو السيناريو كله. النص بيتبعت نسخة للتدقيق، ' +
      'ومحررك المحلي بيفضل هو الأصل — لو عدّلت بعد الطلب، الملف اللي بيرجعلك بيتبني من النسخة اللي المدقق شتغل عليها.</p>' +
      '<div class="pr-pickhead"><b>المشاهد</b>' +
      '<button type="button" class="pr-btn pr-btn-sm" data-pr="all">' + (allOn ? 'شيل الكل' : 'الكل') + '</button></div>' +
      '<ul class="pr-list">' + (rows || '<li class="pr-note">مفيش مشاهد في السيناريو لسه.</li>') + '</ul>' +
      '<div id="pr-quote">' + priceLine(W.q, W.busy) + '</div>' +
      (open.length ? '<p class="pr-state">طلب مفتوح: ' + num(open[0].word_count) + ' كلمة، ' +
        when(open[0].created_at) + ' — ' + (open[0].status === 'new' ? 'مستني الدار' :
        open[0].status === 'in_progress' ? 'مع المدقق' : open[0].status) + '.</p>' : '') +
      (done.length ? '<div class="pr-done">' + done.map(doneRow).join('') + '</div>' : '') +
      '<form class="pr-form" data-pr="form">' +
      '<div class="pr-grid">' +
      '<div class="field"><label for="pr-name">اسمك</label><input id="pr-name" name="name" type="text" value="' +
      esc(A.project.author || '') + '"></div>' +
      '<div class="field"><label for="pr-reach">إيميل أو تليفون للرد</label>' +
      '<input id="pr-reach" name="contact" type="text" required></div>' +
      '</div>' +
      '<div class="field"><label for="pr-note">حاجة تحب تقولها (اختياري)</label>' +
      '<textarea id="pr-note" name="note" rows="2"></textarea></div>' +
      '<div class="pr-actions"><button type="submit" class="pr-btn pr-btn-main"' +
      (W.busy || !W.q ? ' disabled' : '') + '>ابعت الطلب</button>' +
      '<span class="pr-note">الطلب بيروح لنفس طابور الدار ونفس المدققين.</span></div>' +
      '</form>';
  }

  function doneRow(j) {
    var p = SRV.price(j.client_price_per_word, j.word_count);
    var gross = j.client_gross != null ? j.client_gross : p.gross;
    return '<div class="pr-job">' +
      '<div class="pr-job-h"><b>' + esc(j.work_title || '') + '</b>' +
      '<span>' + num(j.word_count) + ' كلمة · ' + esc(SRV.egp(gross)) + '</span></div>' +
      '<div class="pr-job-b">' +
      '<span>المدقق: ' + esc(j.proofreader_name || '—') + '</span>' +
      '<span>اتسلّم: ' + when(j.completed_at) + '</span>' +
      (j.stars ? '<span>تقييمك: ' + num(j.stars) + ' من ٥</span>' : '') +
      '</div>' +
      '<div class="pr-job-a">' +
      '<button type="button" class="pr-btn pr-btn-sm" data-pr="deliver" data-job="' + esc(j.id) + '">نزّل النسخة المدققة</button>' +
      '<button type="button" class="pr-btn pr-btn-sm pr-btn-ghost" data-pr="report" data-job="' + esc(j.id) + '">تقرير التعديلات</button>' +
      (!j.stars ? '<span class="pr-rate" data-job="' + esc(j.id) + '">قيّم: ' +
        [1, 2, 3, 4, 5].map(function (n) {
          return '<button type="button" data-pr="rate" data-job="' + esc(j.id) + '" data-stars="' + n + '">' + n + '</button>';
        }).join('') + '</span>' : '') +
      '</div></div>';
  }

  async function onSheetClick(e) {
    var t = e.target.closest('[data-pr]');
    if (!t) return;
    var act = t.getAttribute('data-pr');
    var box = document.getElementById('sheet-body');
    var A = root.SPA && root.SPA.state;

    if (act === 'pick') {
      W.picked[t.getAttribute('data-id')] = t.checked;
      W.busy = true;
      var qb = document.getElementById('pr-quote');
      if (qb) qb.innerHTML = priceLine(null, true);
      try { await refreshQuote(); } catch (err) { W.q = null; }
      W.busy = false;
      if (qb) qb.innerHTML = priceLine(W.q, false);
      var btn = $('form[data-pr="form"] button[type="submit"]', box);
      if (btn) btn.disabled = !W.q;
      return;
    }
    if (act === 'all') {
      var allOn = W.rows.length && pickedIds().length === W.rows.length;
      W.rows.forEach(function (r) { W.picked[r.id] = !allOn; });
      W.busy = true;
      var qb2 = document.getElementById('pr-quote');
      if (qb2) qb2.innerHTML = priceLine(null, true);
      try { await refreshQuote(); } catch (err) { W.q = null; }
      W.busy = false;
      if (A) renderSheet(A);
      return;
    }
    if (act === 'deliver') { await downloadDelivery(t.getAttribute('data-job')); return; }
    if (act === 'report') { await downloadReport(t.getAttribute('data-job')); return; }
    if (act === 'rate') {
      try {
        await SRV.rate(t.getAttribute('data-job'), Number(t.getAttribute('data-stars')), null);
        toast('شكرًا، التقييم اتسجل.');
        await refreshJobs();
        if (A) renderSheet(A);
      } catch (err) { toast(SRV.msg(err), true); }
      return;
    }
  }

  async function onSheetSubmit(e) {
    var f = e.target.closest('form[data-pr="form"]');
    if (!f) return;
    e.preventDefault();
    var A = root.SPA && root.SPA.state;
    var fd = new FormData(f);
    var contact = String(fd.get('contact') || '').trim();
    if (!contact) { toast('سيب إيميل أو تليفون عشان نقدر نرد.', true); return; }
    var ids = pickedIds();
    if (!ids.length) { toast('اختار مشهد واحد على الأقل.', true); return; }
    var btn = $('button[type="submit"]', f);
    if (btn) btn.disabled = true;
    try {
      var row = await SRV.request(W.workId, ids, String(fd.get('name') || '').trim() || null, contact,
        String(fd.get('note') || '').trim() || null);
      var p = row ? SRV.price(row.client_price_per_word, row.word_count) : null;
      var gross = row && row.client_gross != null ? row.client_gross : (p ? p.gross : 0);
      toast('الطلب وصل. الإجمالي المستحق ' + SRV.egp(gross) + ' شامل الضريبة.');
      await refreshJobs();
      if (A) renderSheet(A);
    } catch (err) {
      toast(SRV.msg(err), true);
      if (btn) btn.disabled = false;
    }
  }

  /* ================= التسليم: ملف سيناريو بختم الدار وصفحة حقوق ================= */

  async function rowsFor(jobId) {
    var rows = await SRV.deliveryRows(jobId);
    if (!rows.length) throw new Error('empty');
    return rows;
  }

  function blocksFrom(rows) {
    var blocks = [];
    rows.forEach(function (r) {
      var txt = (r.delivered_text != null && String(r.delivered_text).trim() !== '')
        ? r.delivered_text : r.original_text;
      blocks = blocks.concat(SP.parseText(txt, []));
    });
    return blocks;
  }

  async function downloadDelivery(jobId) {
    try {
      var jobs = await SRV.myJobs();
      var job = jobs.filter(function (j) { return j.id === jobId; })[0];
      var rows = await rowsFor(jobId);
      var blocks = blocksFrom(rows);
      if (!blocks.length) { toast('مفيش نص في الشغل ده.', true); return; }
      var p = SP.newProject('film');
      p.title = (job && job.work_title) || 'سيناريو';
      var A = root.SPA && root.SPA.state;
      p.author = (A && A.project && A.project.author) || '';
      p.episodes[0].blocks = blocks;
      var bytes = root.SP_DOCX.build({
        project: p, episodes: p.episodes, numbering: true,
        stamp: SP.STAMP, mark: root.SPMARK && root.SPMARK.bytes,
        credits: {
          title: p.title,
          author: p.author,
          proofreader: (job && job.proofreader_name) || '',
          site: 'Egyptos Publishing — hany-elframawy.github.io',
          note: 'تدقيق لغوي'
        }
      });
      root.SPPX.download(String(p.title) + ' - مدقق.docx', bytes,
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
      toast('نزل الملف المدقق، وفيه صفحة حقوق المدقق.');
    } catch (e) { toast(SRV.msg(e), true); }
  }

  /* نفس حساب التعديلات اللي في مساحة الكاتب: كلمات وفواصل، مش «أخطاء».
     لو الرقمين اختلفوا يوم، ده نسخة من هناك ومحتاجة تتزامن معاها. */
  function words(t) { return String(t || '').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean); }
  function punctOnly(w) { return /^[\p{P}\p{S}\s]+$/u.test(w); }

  function diffStats(orig, deliv) {
    var A = words(orig), B = words(deliv);
    var n = A.length, m = B.length;
    var p = 0;
    while (p < n && p < m && A[p] === B[p]) p++;
    var s = 0;
    while (s < n - p && s < m - p && A[n - 1 - s] === B[m - 1 - s]) s++;
    var a = A.slice(p, n - s), b = B.slice(p, m - s);
    var spans = [], added = 0, removed = 0, punct = 0, wordChanges = 0;

    function push(del, ins) {
      var all = del.concat(ins);
      if (!all.length) return;
      var isPunct = all.every(punctOnly);
      spans.push({ del: del, ins: ins, punct: isPunct });
      removed += del.length; added += ins.length;
      if (isPunct) punct += del.length + ins.length; else wordChanges += del.length + ins.length;
    }

    if (a.length * b.length > 1600000) {
      push(a, b);
    } else if (a.length || b.length) {
      var dp = [];
      for (var i = 0; i <= a.length; i++) dp.push(new Uint16Array(b.length + 1));
      for (i = a.length - 1; i >= 0; i--) {
        for (var j = b.length - 1; j >= 0; j--) {
          dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
        }
      }
      var i2 = 0, j2 = 0, del = [], ins = [];
      while (i2 < a.length && j2 < b.length) {
        if (a[i2] === b[j2]) { push(del, ins); del = []; ins = []; i2++; j2++; }
        else if (dp[i2 + 1][j2] >= dp[i2][j2 + 1]) { del.push(a[i2++]); }
        else { ins.push(b[j2++]); }
      }
      while (i2 < a.length) del.push(a[i2++]);
      while (j2 < b.length) ins.push(b[j2++]);
      push(del, ins);
    }
    return { wordsA: n, wordsB: m, spans: spans.length, added: added, removed: removed,
             punct: punct, wordChanges: wordChanges };
  }

  async function downloadReport(jobId) {
    try {
      var jobs = await SRV.myJobs();
      var job = jobs.filter(function (j) { return j.id === jobId; })[0];
      var rows = await rowsFor(jobId);
      var L = [];
      L.push('تقرير التعديلات');
      L.push('');
      L.push('العمل: ' + ((job && job.work_title) || ''));
      L.push('المدقق: ' + ((job && job.proofreader_name) || '—'));
      L.push('تاريخ التسليم: ' + when(job && (job.completed_at || job.created_at)));
      L.push('');
      L.push('ده تقرير فروق بين النص اللي بعته والنص اللي رجعلك. الفرق بيوريك التعديلات، ' +
        'ومش كل تعديل غلطة: تصحيح إملائي وإعادة صياغة جملة بيظهروا الاتنين كتعديل.');
      L.push('');
      var total = { spans: 0, added: 0, removed: 0, punct: 0, wordChanges: 0 };
      rows.forEach(function (r, i) {
        var d = diffStats(r.original_text || '',
          (r.delivered_text != null && String(r.delivered_text).trim() !== '') ? r.delivered_text : (r.original_text || ''));
        total.spans += d.spans; total.added += d.added; total.removed += d.removed;
        total.punct += d.punct; total.wordChanges += d.wordChanges;
        L.push('— مشهد ' + (i + 1) + ': ' + d.spans + ' موضع تعديل، ' +
          d.removed + ' كلمة اتشالت، ' + d.added + ' كلمة اتضافت (' +
          d.punct + ' حرف ترقيم أو مسافة، ' + d.wordChanges + ' كلمة).');
      });
      L.push('');
      L.push('الإجمالي: ' + total.spans + ' موضع تعديل، ' + total.removed + ' كلمة اتشالت، ' +
        total.added + ' كلمة اتضافت.');
      root.SPPX.download(((job && job.work_title) || 'سيناريو') + ' - تقرير التعديلات.txt',
        L.join('\n'), 'text/plain;charset=utf-8');
      toast('نزل تقرير التعديلات.');
    } catch (e) { toast(SRV.msg(e), true); }
  }

  /* ================= شاشة المدقق ================= */
  var R = { view: 'list', job: null, rows: [], ch: null, blocks: [], pool: [], mine: [], bal: null };

  function overlay() {
    var ov = document.getElementById('pr-overlay');
    if (!ov) {
      ov = document.createElement('div');
      ov.id = 'pr-overlay';
      ov.className = 'pr-overlay';
      document.body.appendChild(ov);
    }
    return ov;
  }

  async function openProofreader() {
    var ov = overlay();
    ov.innerHTML = '<div class="pr-wrap"><p class="pr-note">بنفتح شغلك…</p></div>';
    try {
      var s = await SRV.who();
      if (!s) { ov.innerHTML = '<div class="pr-wrap">' + notSigned() +
        '<p><button type="button" class="pr-btn" data-pr="close">رجوع للمحرر</button></p></div>'; return; }
      if (!(await SRV.isProofreader())) {
        ov.innerHTML = '<div class="pr-wrap"><p class="pr-err">الحساب ده مش حساب مدقق.</p>' +
          '<p><button type="button" class="pr-btn" data-pr="close">رجوع للمحرر</button></p></div>';
        return;
      }
      await loadList();
      renderList();
    } catch (e) {
      ov.innerHTML = '<div class="pr-wrap"><p class="pr-err">' + esc(SRV.msg(e)) + '</p></div>';
    }
  }

  async function loadList() {
    var out = await Promise.all([SRV.pool(), SRV.staffJobs(), SRV.balance().catch(function () { return null; })]);
    R.pool = out[0] || []; R.mine = out[1] || []; R.bal = out[2];
  }

  function renderList() {
    var ov = overlay();
    R.view = 'list';
    var bal = R.bal || { available: 0, pending: 0, received: 0 };
    ov.innerHTML = '<div class="pr-wrap">' +
      '<div class="pr-top"><b>التدقيق — شغلي</b>' +
      '<span class="pr-bal">متاح ليك ' + esc(SRV.egp(bal.available)) +
      ' · معلّق ' + esc(SRV.egp(bal.pending)) + '</span>' +
      '<button type="button" class="pr-btn pr-btn-ghost" data-pr="close">رجوع للمحرر</button></div>' +
      '<h3>الطابور</h3>' +
      (R.pool.length ? '<ul class="pr-jobs">' + R.pool.map(function (j) {
        return '<li><b>' + esc(j.work_title || 'عمل') + '</b>' +
          '<span>' + num(j.word_count) + ' كلمة · ' + num(j.chapter_count) + ' مشهد · ' +
          esc(SRV.egp(j.payout_total)) + ' ليك · ' + num(j.due_days) + ' يوم</span>' +
          '<button type="button" class="pr-btn pr-btn-sm" data-pr="accept" data-job="' + esc(j.job_id) + '">استلم</button></li>';
      }).join('') + '</ul>' : '<p class="pr-note">مفيش شغل مستني في الطابور.</p>') +
      '<h3>شغلي</h3>' +
      (R.mine.length ? '<ul class="pr-jobs">' + R.mine.map(function (j) {
        return '<li><b>' + esc(j.work_title || 'عمل') + '</b>' +
          '<span>' + num(j.word_count) + ' كلمة · ' + esc(SRV.egp(j.payout_total)) + ' · ' + esc(j.status) +
          (j.due_at ? ' · التسليم ' + when(j.due_at) : '') + '</span>' +
          '<button type="button" class="pr-btn pr-btn-sm" data-pr="open" data-job="' + esc(j.id) + '">افتح</button></li>';
      }).join('') + '</ul>' : '<p class="pr-note">مفيش شغل ماسكه.</p>') +
      '</div>';
  }

  async function openJob(jobId) {
    var ov = overlay();
    ov.innerHTML = '<div class="pr-wrap"><p class="pr-note">بنفتح الشغل…</p></div>';
    try {
      var jobs = await SRV.staffJobs();
      var job = jobs.filter(function (j) { return j.id === jobId; })[0];
      if (!job) { toast('الشغل ده مش ليك.', true); renderList(); return; }
      R.job = job;
      R.rows = await SRV.jobText(jobId);
      R.view = 'job';
      R.ch = R.rows.length ? R.rows[0].chapter_id : null;
      loadScene();
      renderJob();
    } catch (e) { ov.innerHTML = '<div class="pr-wrap"><p class="pr-err">' + esc(SRV.msg(e)) + '</p></div>'; }
  }

  function loadScene() {
    var row = R.rows.filter(function (r) { return r.chapter_id === R.ch; })[0];
    var txt = row ? ((row.delivered_text != null && String(row.delivered_text).trim() !== '')
      ? row.delivered_text : row.original_text) : '';
    R.blocks = txt ? SP.parseText(txt, []) : [];
  }

  /* المشهد بنوع كل سطر: المدقق بيصلّح الكلام، والنوع ظاهر ومحفوظ،
     والترقيم جاي من ترتيب المشاهد في الشغل مش مكتوب في النص. */
  function renderJob() {
    var ov = overlay();
    var job = R.job;
    var idx = R.rows.map(function (r) { return r.chapter_id; }).indexOf(R.ch);
    var row = R.rows[idx] || null;
    var doneCount = R.rows.filter(function (r) { return (r.delivered_text || '').trim(); }).length;

    var side = R.rows.map(function (r, i) {
      var on = r.chapter_id === R.ch;
      var did = (r.delivered_text || '').trim() ? ' ✓' : '';
      return '<li><button type="button" class="pr-scene' + (on ? ' on' : '') + '" data-pr="scene" data-ch="' +
        esc(r.chapter_id) + '"><i>' + num(i + 1) + '</i><span>' + esc(r.title || ('مشهد ' + (i + 1))) +
        did + '</span></button></li>';
    }).join('');

    var lines = R.blocks.map(function (b, i) {
      return '<div class="pr-line t-' + esc(b.type) + '">' +
        '<span class="pr-t">' + esc(SP.LABEL[b.type] || b.type) + '</span>' +
        '<textarea data-pr="line" data-i="' + i + '" rows="' + (b.type === 'dialogue' || b.type === 'action' ? 2 : 1) + '">' +
        esc(b.text) + '</textarea>' +
        '<button type="button" class="pr-x" data-pr="del-line" data-i="' + i + '" title="اشيل السطر">×</button>' +
        '</div>';
    }).join('');

    ov.innerHTML = '<div class="pr-wrap pr-jobwrap">' +
      '<div class="pr-top"><button type="button" class="pr-btn pr-btn-ghost" data-pr="back">→ كل الشغل</button>' +
      '<b>' + esc(job.work_title || 'شغل') + '</b>' +
      '<span class="pr-bal">' + num(doneCount) + ' من ' + num(R.rows.length) + ' مشهد · ' +
      esc(SRV.egp(job.payout_total)) + ' ليك' + (job.due_at ? ' · التسليم ' + when(job.due_at) : '') + '</span>' +
      '<button type="button" class="pr-btn pr-btn-main" data-pr="done"' +
      (job.status === 'done' ? ' disabled' : '') + '>سلّم الشغل</button></div>' +
      '<div class="pr-jgrid"><aside class="pr-jside"><ul class="pr-scenes">' + side + '</ul></aside>' +
      '<main class="pr-jmain">' +
      '<div class="pr-scenehead"><b>مشهد ' + num(idx + 1) + '</b><span>' + esc(row ? row.title : '') + '</span>' +
      '<span class="pr-save" id="pr-save"></span></div>' +
      '<div class="pr-lines" id="pr-lines">' + (lines || '<p class="pr-note">المشهد فاضي.</p>') + '</div>' +
      '<div class="pr-actions"><button type="button" class="pr-btn" data-pr="save">حفظ المشهد</button>' +
      '<span class="pr-note">الترقيم بيتحسب من ترتيب المشاهد، مش من نص مكتوب.</span></div>' +
      '</main></div></div>';
  }

  async function saveScene() {
    if (!R.job || !R.ch) return;
    var txt = SP.sceneText(R.blocks);
    var st = document.getElementById('pr-save');
    if (st) st.textContent = 'بيتحفظ…';
    try {
      await SRV.saveScene(R.job.id, R.ch, txt);
      var row = R.rows.filter(function (r) { return r.chapter_id === R.ch; })[0];
      if (row) row.delivered_text = txt;
      if (st) st.textContent = 'اتحفظ';
    } catch (e) {
      if (st) st.textContent = '';
      toast(SRV.msg(e), true);
    }
  }

  async function onOverlayInput(e) {
    var t = e.target;
    if (!t || t.getAttribute('data-pr') !== 'line') return;
    var i = Number(t.getAttribute('data-i'));
    if (R.blocks[i]) R.blocks[i].text = t.value;
    var st = document.getElementById('pr-save');
    if (st) st.textContent = 'لسه متحفظش';
  }

  async function onOverlayClick(e) {
    var t = e.target.closest('[data-pr]');
    if (!t) return;
    var act = t.getAttribute('data-pr');
    if (act === 'close') { var ov = document.getElementById('pr-overlay'); if (ov) ov.remove(); if (location.hash) location.hash = ''; return; }
    if (act === 'back') { await loadList(); renderList(); return; }
    if (act === 'open') { await openJob(t.getAttribute('data-job')); return; }
    if (act === 'accept') {
      try {
        await SRV.accept(t.getAttribute('data-job'));
        toast('الشغل بقى ليك، والساعة بدأت.');
        await loadList(); renderList();
      } catch (err) { toast(SRV.msg(err), true); }
      return;
    }
    if (act === 'scene') {
      await saveSceneIfDirty();
      R.ch = t.getAttribute('data-ch');
      loadScene(); renderJob();
      return;
    }
    if (act === 'del-line') {
      var i = Number(t.getAttribute('data-i'));
      R.blocks.splice(i, 1);
      renderJob();
      return;
    }
    if (act === 'save') { await saveScene(); return; }
    if (act === 'done') {
      await saveSceneIfDirty();
      try {
        await SRV.setStatus(R.job.id, 'done');
        toast('الشغل اتسلم.');
        await loadList(); renderList();
      } catch (err) { toast(SRV.msg(err), true); }
    }
  }

  var lastSavedText = null;
  async function saveSceneIfDirty() {
    if (!R.job || !R.ch) return;
    var now = SP.sceneText(R.blocks);
    var row = R.rows.filter(function (r) { return r.chapter_id === R.ch; })[0];
    var was = row ? ((row.delivered_text != null && String(row.delivered_text).trim() !== '')
      ? row.delivered_text : row.original_text) : '';
    if (now !== String(was || '').trim()) await saveScene();
  }

  function wire() {
    document.addEventListener('click', function (e) {
      if (e.target.closest('#sheet-body')) onSheetClick(e);
      if (e.target.closest('#pr-overlay')) onOverlayClick(e);
    });
    document.addEventListener('submit', function (e) {
      if (e.target.closest('#sheet-body')) onSheetSubmit(e);
    });
    document.addEventListener('input', function (e) {
      if (e.target.closest('#pr-overlay')) onOverlayInput(e);
    });
  }

  function boot() {
    wire();
    if (String(location.hash || '').indexOf('#/proof') === 0) openProofreader();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();

  root.SPPRF = { openWriterSheet: openWriterSheet, openProofreader: openProofreader, priceLine: priceLine };
})(window);
