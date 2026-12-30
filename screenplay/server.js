/* خدمة التدقيق من جوه محرر السيناريو.
   نفس الخدمة اللي في مساحة الكاتب: نفس جدول الأسعار، نفس طلبات التدقيق،
   نفس طابور الدار، نفس المدققين، نفس الدفتر. مفيش خدمة تانية هنا.

   السيناريو بيكتب نفسه في works + chapters وقت الطلب بس، عشان الطلب
   يبقى ليه صف على السيرفر. النص المحلي عند الكاتب هو المصدر، وصف
   السيرفر ناقل للشغل: التسليم بيتبني من اللقطة اللي المدقق اشتغل عليها
   (proof_chapters)، مش من نص أحدث.

   المبالغ كلها بالقرش (أعداد صحيحة). السعر والضريبة بيتقروا، مش
   مكتوبين هنا: السعر من صف service_rates، والضريبة من VAT_BP اللي تحت. */
(function (root) {
  'use strict';

  var SB_URL = 'https://yjvwpdsirrdfumobttne.supabase.co';
  var SB_KEY = 'sb_publishable_SVaffho9HRdfXtNFwbSePQ_ZhWsmi8J';

  /* الضريبة: ١٤٪ على الخدمة، والسعر في service_rates صافي.
     الرقم ده في مكان واحد، ولو اتغير بيتغير هنا وبس. */
  var VAT_BP = 1400;

  var sb = null;

  function client() {
    if (!sb && root.supabase) {
      sb = root.supabase.createClient(SB_URL, SB_KEY, {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false }
      });
    }
    return sb;
  }

  async function who() {
    var c = client();
    if (!c) return null;
    var r = await c.auth.getSession();
    return (r && r.data && r.data.session) || null;
  }

  async function isProofreader() {
    var c = client();
    if (!c) return false;
    var r = await c.rpc('has_role', { p_role: 'proofreader' });
    return !r.error && r.data === true;
  }

  /* ---------- النص: مشهد واحد كنص، والنص راجع لمشاهد بأنواعها ---------- */

  function sceneRows(project) {
    var eps = (project && project.episodes) || [];
    var out = [];
    var pos = 0;
    eps.forEach(function (ep, i) {
      var label = '';
      if (eps.length > 1 && root.SP) label = root.SP.epTitle(project, ep, i) || ('الحلقة ' + (i + 1));
      root.SP.scenesOf(ep.blocks || []).forEach(function (sc) {
        var body = root.SP.sceneText(sc.blocks);
        if (!body.trim()) return;
        var head = sc.head ? String(sc.head.text || '').trim() : '';
        out.push({
          key: sc.id,
          ep: i,
          pos: pos++,
          head: head,
          label: (label ? label + ' · ' : '') + (head || ('مشهد ' + (pos))),
          body: body
        });
      });
    });
    return out;
  }

  /* ---------- الناقل: المشروع -> works + chapters ---------- */

  async function syncForJob(project, onStep) {
    var c = client();
    var s = await who();
    if (!s) throw new Error('not_signed_in');
    var uid = s.user.id;
    var link = project.cloud || (project.cloud = { workId: null, scenes: {} });
    var title = String(project.title || 'سيناريو بلا عنوان').trim().slice(0, 160) || 'سيناريو بلا عنوان';
    var author = String(project.author || '').trim().slice(0, 120) || null;

    if (!link.workId) {
      var ins = await c.from('works').insert({
        owner_id: uid, title: title, kind: 'screenplay', author_name: author
      }).select('id').maybeSingle();
      if (ins.error) throw ins.error;
      link.workId = ins.data.id;
    } else {
      var up = await c.from('works').update({ title: title, author_name: author }).eq('id', link.workId);
      if (up.error) throw up.error;
    }

    var rows = sceneRows(project);
    var keep = {};
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      if (onStep) onStep(i + 1, rows.length);
      var cid = link.scenes[r.key];
      if (!cid) {
        var i1 = await c.from('chapters').insert({
          work_id: link.workId, owner_id: uid, title: r.label.slice(0, 160),
          body: r.body, position: r.pos
        }).select('id').maybeSingle();
        if (i1.error) throw i1.error;
        cid = i1.data.id;
        link.scenes[r.key] = cid;
      } else {
        var u1 = await c.from('chapters').update({
          title: r.label.slice(0, 160), body: r.body, position: r.pos
        }).eq('id', cid);
        if (u1.error) throw u1.error;
      }
      keep[cid] = 1;
      r.id = cid;
    }

    /* مشاهد اتشالت من المحرر: صفوفها بتتشال، عشان «الكل» ما يحسبش نص قديم */
    var stale = Object.keys(link.scenes).filter(function (k) { return !keep[link.scenes[k]]; });
    for (var j = 0; j < stale.length; j++) {
      var d = await c.from('chapters').delete().eq('id', link.scenes[stale[j]]);
      if (d.error) throw d.error;
      delete link.scenes[stale[j]];
    }

    return { workId: link.workId, rows: rows };
  }

  /* ---------- السعر: صافي + ضريبة + إجمالي، من صف السعر ---------- */

  function price(perWordPiastres, words) {
    var net = Math.round((perWordPiastres || 0) * (words || 0));
    var vat = Math.round(net * VAT_BP / 10000);
    return { bp: VAT_BP, net: net, vat: vat, gross: net + vat };
  }

  function egp(piastres) {
    var v = (Number(piastres) || 0) / 100;
    return v.toLocaleString('ar-EG', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' ج.م';
  }

  /* ---------- الطلب ---------- */

  async function quote(workId, chapterIds) {
    var c = client();
    var r = await c.rpc('quote_proof', { p_work: workId, p_chapters: chapterIds || [] });
    if (r.error) throw r.error;
    var row = (r.data && r.data[0]) || null;
    if (!row) throw new Error('no_quote');
    var p = price(row.client_price_per_word, row.word_count);
    /* لو السيرفر بقى بيرجّع الضريبة والإجمالي، بنستخدم أرقامه هو */
    if (row.client_gross != null) {
      p.net = row.client_total != null ? row.client_total : p.net;
      p.gross = row.client_gross;
      p.vat = row.client_vat != null ? row.client_vat : (p.gross - p.net);
    }
    row.price = p;
    return row;
  }

  async function request(workId, chapterIds, name, contact, note) {
    var c = client();
    var r = await c.rpc('request_proof', {
      p_work: workId, p_chapters: chapterIds || [],
      p_contact_name: name || null, p_contact: contact || null, p_note: note || null
    });
    if (r.error) throw r.error;
    return (r.data && r.data[0]) || null;
  }

  async function myRequests(workId) {
    var c = client();
    var r = await c.from('proof_requests')
      .select('id,word_count,chapter_count,kind,status,created_at,client_total,client_price_per_word')
      .eq('work_id', workId).order('created_at', { ascending: false }).limit(5);
    if (r.error) throw r.error;
    return r.data || [];
  }

  /* ---------- الكاتب: شغله، تسليمه، تقييمه ---------- */

  async function myJobs() {
    var c = client();
    var r = await c.rpc('my_author_jobs');
    if (r.error) throw r.error;
    return r.data || [];
  }

  async function deliveryRows(jobId) {
    var c = client();
    var r = await c.rpc('author_job_text', { p_job: jobId });
    if (r.error) throw r.error;
    return r.data || [];
  }

  async function rate(jobId, stars, note) {
    var c = client();
    var r = await c.rpc('rate_job', { p_job: jobId, p_stars: stars, p_note: note || null });
    if (r.error) throw r.error;
    return r.data;
  }

  /* ---------- المدقق ---------- */

  async function pool() {
    var c = client();
    var r = await c.rpc('staff_pool');
    if (r.error) throw r.error;
    return r.data || [];
  }

  async function staffJobs() {
    var c = client();
    var r = await c.rpc('my_staff_jobs');
    if (r.error) throw r.error;
    return r.data || [];
  }

  async function jobText(jobId) {
    var c = client();
    var r = await c.rpc('staff_job_text', { p_job: jobId });
    if (r.error) throw r.error;
    return r.data || [];
  }

  async function saveScene(jobId, chapterId, text) {
    var c = client();
    var r = await c.rpc('staff_save_text', { p_job: jobId, p_chapter: chapterId, p_text: text });
    if (r.error) throw r.error;
    return true;
  }

  async function accept(jobId) {
    var c = client();
    var r = await c.rpc('staff_accept_job', { p_job: jobId });
    if (r.error) throw r.error;
    return r.data;
  }

  async function setStatus(jobId, status) {
    var c = client();
    var r = await c.rpc('staff_set_job_status', { p_job: jobId, p_status: status });
    if (r.error) throw r.error;
    return r.data;
  }

  async function balance() {
    var c = client();
    var r = await c.rpc('my_balance');
    if (r.error) throw r.error;
    return (r.data && r.data[0]) || null;
  }

  /* ---------- رسائل الأخطاء المعروفة ---------- */

  function msg(e) {
    var t = (e && (e.message || e.error_description || e.hint)) || '';
    var m = {
      not_signed_in: 'سجّل الدخول من مساحة الكاتب الأول، وبعدها ارجع هنا.',
      work_not_yours: 'العمل ده مش على حسابك.',
      chapter_not_yours: 'في مشهد مختار مش من العمل ده.',
      no_active_rate: 'مفيش سعر متسجل للتدقيق دلوقتي. كلّم الدار.',
      job_taken: 'الشغل ده اتاخد من مدقق تاني.',
      not_your_job: 'الشغل ده مش ليك.',
      not_a_proofreader: 'الحساب ده مش مدقق.',
      not_ready: 'الملف بيتسلّم بعد ما الشغل يخلص.',
      bad_due_days: 'مدة غير مقبولة.'
    };
    for (var k in m) { if (t.indexOf(k) >= 0) return m[k]; }
    return t || 'حصلت مشكلة. جرّب تاني.';
  }

  root.SPSRV = {
    client: client, who: who, isProofreader: isProofreader,
    sceneRows: sceneRows, syncForJob: syncForJob,
    price: price, egp: egp, VAT_BP: VAT_BP,
    quote: quote, request: request, myRequests: myRequests,
    myJobs: myJobs, deliveryRows: deliveryRows, rate: rate,
    pool: pool, staffJobs: staffJobs, jobText: jobText,
    saveScene: saveScene, accept: accept, setStatus: setStatus, balance: balance,
    msg: msg
  };
})(window);
