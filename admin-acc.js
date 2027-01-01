/* قسم المحاسبة — كل رقم من الدوال في القاعدة، وكل نسبة في جدول قابل للتعديل. */
(function () {
  var S = window.Shelf;
  var el = function (id) { return document.getElementById(id); };
  function tok() {
    try { var s = JSON.parse(localStorage.getItem('sb-yjvwpdsirrdfumobttne-auth-token') || 'null'); if (s && s.access_token) return s.access_token; } catch (e) {}
    try { var v = JSON.parse(localStorage.getItem('shelf_jwt') || 'null'); if (v && v.access_token) return v.access_token; } catch (e) {}
    return localStorage.getItem('shelf_jwt') || '';
  }
  var URL = 'https://yjvwpdsirrdfumobttne.supabase.co';
  var KEY = 'sb_publishable_SVaffho9HRdfXtNFwbSePQ_ZhWsmi8J';
  function rpc(name, body) {
    return fetch(URL + '/rest/v1/rpc/' + name, {
      method: 'POST',
      headers: { apikey: KEY, Authorization: 'Bearer ' + tok(), 'Content-Type': 'application/json' },
      body: JSON.stringify(body || {})
    }).then(function (r) { return r.ok ? r.json() : Promise.reject(new Error('rpc ' + name + ' ' + r.status)); });
  }
  function egp(p) { return (Number(p || 0) / 100).toLocaleString('ar-EG', { maximumFractionDigits: 2 }) + ' ج.م'; }
  var last = null;

  function load() {
    if (!el('acc-summary')) return;
    el('acc-summary').innerHTML = '<p class="hint">جارٍ الحساب…</p>';
    Promise.all([rpc('acc_summary'), rpc('acc_rates'), rpc('pr_settings')]).then(function (r) {
      var sum = r[0], rates = r[1] || [], set = r[2] || {};
      last = { sum: sum, rates: rates, set: set };
      renderSummary(sum);
      renderRates(rates);
      renderReading(set);
    }).catch(function () { el('acc-summary').innerHTML = '<p class="hint">تعذّر الحساب.</p>'; });
  }

  function row(k, v, strong) {
    return '<tr' + (strong ? ' style="font-weight:700"' : '') + '><td>' + k + '</td><td style="text-align:left;font-variant-numeric:tabular-nums">' + v + '</td></tr>';
  }

  function renderSummary(s) {
    var e = s.entitlements || {}, w = s.withholding || {}, p = (s.paid_reading || {}).totals || {};
    var rl = (s.paid_reading || {}).readers_liability || {};
    var html = '<table class="adm-table"><tbody>'
      + row('الدخل المسجّل', egp(s.income_piasters))
      + row('المصروف المسجّل', egp(s.expense_piasters))
      + row('استحقاق المدققين والمحررين', egp(e.proof_piasters + e.editorial_piasters))
      + row('استحقاق المصممين', egp(e.design_piasters))
      + row('نصيب الموقع من «اقرأ وقيم» (يتسجل عند الإتمام)', egp(e.paid_reading_site_piasters))
      + row('إجمالي الاستحقاقات', egp(e.total_piasters), true)
      + row('الوعاء الضريبي بعد خصم الاستحقاقات', egp(Math.max(0, s.tax_base_piasters)), true)
      + row('مستقطع لمن يقيم في مصر', egp(w.inside_piasters))
      + row('مستقطع لمن يقيم خارج مصر', egp(w.outside_piasters))
      + row('الربح بعد الاستحقاقات', egp(Math.max(0, s.profit_piasters)), true)
      + '</tbody></table>';

    html += '<h3 style="margin-top:18px">«اقرأ وقيم»</h3><table class="adm-table"><tbody>'
      + row('الميزانيات المحجوزة', egp(p.reserved_piasters))
      + row('فلوس الصفحات المصروفة', egp(p.pages_spent_piasters))
      + row('رسوم الإتمام', egp(p.fees_piasters))
      + row('نصيب الموقع', egp(p.site_piasters))
      + row('نصيب القرّاء', egp(p.readers_piasters))
      + row('الباقي من ميزانيات الكتّاب (التزام)', egp(p.remaining_piasters))
      + row('رصيد القرّاء المتاح (التزام)', egp(rl.available_piasters))
      + row('رصيد القرّاء المعلّق', egp(rl.pending_piasters))
      + row('المسحوب', egp(rl.withdrawn_piasters))
      + row('حد السحب', egp(rl.floor_piasters))
      + '</tbody></table>';
    el('acc-summary').innerHTML = html;
  }

  function renderRates(rates) {
    var h = '<table class="adm-table"><thead><tr><th>البند</th><th>القيمة</th><th>الوحدة</th><th></th></tr></thead><tbody>';
    rates.forEach(function (r) {
      h += '<tr><td>' + r.label + '</td>'
        + '<td><input type="number" step="0.0001" value="' + r.value + '" data-rate="' + r.key + '" style="width:110px"></td>'
        + '<td>' + (r.unit || '') + '</td>'
        + '<td><button type="button" data-save="' + r.key + '">حفظ</button></td></tr>';
    });
    el('acc-rates').innerHTML = h + '</tbody></table>';
  }

  function renderReading(st) {
    if (!el('acc-reading')) return;
    st = st || {};
    var num = function (id, label, v, step, unit) {
      return '<label>' + label + '<br><input id="' + id + '" type="number" step="' + step + '" value="' + (v == null ? '' : v) + '" style="width:110px"> <span class="hint">' + unit + '</span></label>';
    };
    el('acc-reading').innerHTML =
      '<div style="display:flex;gap:14px;flex-wrap:wrap;align-items:end">'
      + num('pr-rate', 'سعر الصفحة', (st.rate_piasters || 0) / 100, '0.01', 'جنيه')
      + num('pr-share', 'نصيب الموقع', st.site_share_pct, '0.1', '%')
      + num('pr-fee', 'رسوم الإتمام لكل قراءة مكتملة', (st.completion_fee_piasters || 0) / 100, '0.01', 'جنيه')
      + num('pr-floor', 'الحد الأدنى لسحب الرصيد', (st.withdraw_floor_piasters || 0) / 100, '0.01', 'جنيه')
      + num('pr-mindays', 'الحد الأدنى للمدة', st.min_days, '1', 'يوم')
      + '</div>'
      + '<div style="display:flex;gap:14px;flex-wrap:wrap;align-items:end;margin-top:12px">'
      + num('pr-perday', 'صفحات لكل يوم إضافي', st.pages_per_day, '1', 'صفحة')
      + num('pr-baseline', 'صفحات الأساس', st.baseline_pages, '1', 'صفحة')
      + num('pr-basedays', 'أيام الأساس', st.base_days, '1', 'يوم')
      + num('pr-free', 'صفحات مجانية في أول الكتاب', st.free_pages, '1', 'صفحة')
      + num('pr-seconds', 'ثواني الصفحة قبل ما تتحسب', st.page_seconds, '1', 'ثانية')
      + '<button type="button" id="pr-save">حفظ الإعدادات</button>'
      + '</div>'
      + '<p class="hint" style="margin-top:10px">الحد الأدنى للمدة = ' + (st.base_days || 7) + ' أيام + يوم لكل ' + (st.pages_per_day || 20) + ' صفحة فوق ' + (st.baseline_pages || 140) + ' صفحة.</p>';
    el('pr-save').onclick = function () {
      var piasters = function (id) { return Math.round((parseFloat(el(id).value) || 0) * 100); };
      rpc('pr_set_settings', {
        p_rate_piasters: piasters('pr-rate'),
        p_site_share_pct: parseFloat(el('pr-share').value) || 0,
        p_completion_fee_piasters: piasters('pr-fee'),
        p_withdraw_floor_piasters: piasters('pr-floor'),
        p_min_days: parseInt(el('pr-mindays').value, 10) || 1,
        p_pages_per_day: parseInt(el('pr-perday').value, 10) || 1,
        p_baseline_pages: parseInt(el('pr-baseline').value, 10) || 0,
        p_base_days: parseInt(el('pr-basedays').value, 10) || 1,
        p_free_pages: parseInt(el('pr-free').value, 10) || 0,
        p_page_seconds: parseInt(el('pr-seconds').value, 10) || 1
      }).then(function () { el('pr-save').textContent = 'محفوظ'; setTimeout(function () { el('pr-save').textContent = 'حفظ الإعدادات'; }, 1500); load(); });
    };
  }

  document.addEventListener('click', function (ev) {
    var b = ev.target.closest('[data-save]');
    if (b) {
      var key = b.getAttribute('data-save');
      var inp = document.querySelector('[data-rate="' + key + '"]');
      rpc('acc_set_rate', { p_key: key, p_value: Number(inp.value) }).then(function () { b.textContent = 'محفوظ'; setTimeout(function () { b.textContent = 'حفظ'; }, 1500); });
      return;
    }
    if (ev.target.id === 'acc-export') return exportCsv();
  });

  function renderForms() {
    el('acc-forms').innerHTML =
      '<div style="display:flex;gap:10px;flex-wrap:wrap;align-items:end;margin-bottom:12px">'
      + '<label>دخل — المصدر<br><input id="inc-src" type="text" placeholder="خدمة / كتاب"></label>'
      + '<label>الوصف<br><input id="inc-desc" type="text"></label>'
      + '<label>المبلغ (جنيه)<br><input id="inc-amt" type="number" step="0.01"></label>'
      + '<button type="button" id="inc-add">أضف دخل</button></div>'
      + '<div style="display:flex;gap:10px;flex-wrap:wrap;align-items:end;margin-bottom:12px">'
      + '<label>مصروف — البند<br><input id="exp-cat" type="text" placeholder="استضافة / إعلان"></label>'
      + '<label>الوصف<br><input id="exp-desc" type="text"></label>'
      + '<label>المبلغ (جنيه)<br><input id="exp-amt" type="number" step="0.01"></label>'
      + '<button type="button" id="exp-add">أضف مصروف</button></div>';
    el('inc-add').onclick = function () {
      var a = Math.round((parseFloat(el('inc-amt').value) || 0) * 100);
      if (!a) return;
      rpc('acc_add_income', { p_source: el('inc-src').value || 'غير محدد', p_description: el('inc-desc').value || null, p_amount_piasters: a })
        .then(function () { el('inc-amt').value = ''; el('inc-desc').value = ''; load(); });
    };
    el('exp-add').onclick = function () {
      var a = Math.round((parseFloat(el('exp-amt').value) || 0) * 100);
      if (!a) return;
      rpc('acc_add_expense', { p_category: el('exp-cat').value || 'عام', p_description: el('exp-desc').value || null, p_amount_piasters: a })
        .then(function () { el('exp-amt').value = ''; el('exp-desc').value = ''; load(); });
    };
  }

  function exportCsv() {
    if (!last) return;
    var s = last.sum, e = s.entitlements || {}, w = s.withholding || {}, p = (s.paid_reading || {}).totals || {};
    var rows = [
      ['البند', 'القيمة بالجنيه'],
      ['الدخل المسجّل', s.income_piasters / 100],
      ['المصروف المسجّل', s.expense_piasters / 100],
      ['استحقاق المدققين والمحررين', (e.proof_piasters + e.editorial_piasters) / 100],
      ['استحقاق المصممين', e.design_piasters / 100],
      ['نصيب الموقع من اقرأ وقيم', e.paid_reading_site_piasters / 100],
      ['إجمالي الاستحقاقات', e.total_piasters / 100],
      ['الوعاء الضريبي', s.tax_base_piasters / 100],
      ['مستقطع داخل مصر', w.inside_piasters / 100],
      ['مستقطع خارج مصر', w.outside_piasters / 100],
      ['الربح', s.profit_piasters / 100],
      ['ميزانيات محجوزة (اقرأ وقيم)', (p.reserved_piasters || 0) / 100],
      ['الباقي من ميزانيات الكتّاب', (p.remaining_piasters || 0) / 100]
    ];
    var csv = '\ufeff' + rows.map(function (r) { return r.join(','); }).join('\r\n');
    var a = document.createElement('a');
    a.href = 'data:text/csv;charset=utf-8,' + encodeURIComponent(csv);
    a.download = 'financial-model.csv';
    a.click();
  }

  var btn = document.querySelector('[data-tab="acc"]');
  if (btn) btn.addEventListener('click', function () {
    var pane = el('tab-acc');
    if (pane) {
      var show = function () { pane.hidden = false; pane.removeAttribute('hidden'); pane.style.display = 'block'; };
      show(); setTimeout(show, 0); setTimeout(show, 80);
    }
    renderForms(); load();
  });
  renderForms();
})();
