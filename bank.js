/* البنك التجريبي — كل رقم هنا وهمي. الدوال على السيرفر: demo_state, demo_deposit,
   demo_withdraw, demo_site_account, demo_set_on. */
(function () {
  var U = 'https://yjvwpdsirrdfumobttne.supabase.co';
  var K = 'sb_publishable_SVaffho9HRdfXtNFwbSePQ_ZhWsmi8J';

  function token() {
    try {
      var s = JSON.parse(localStorage.getItem('sb-yjvwpdsirrdfumobttne-auth-token') || 'null');
      return (s && s.access_token) || '';
    } catch (e) { return ''; }
  }
  function el(id) { return document.getElementById(id); }
  function egp(p) {
    var n = (Number(p) || 0) / 100;
    return n.toLocaleString('ar-EG', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' ج.م';
  }
  function post(name, body) {
    return fetch(U + '/rest/v1/rpc/' + name, {
      method: 'POST',
      headers: { apikey: K, Authorization: 'Bearer ' + token(), 'Content-Type': 'application/json' },
      body: JSON.stringify(body || {})
    }).then(function (r) {
      return r.text().then(function (t) {
        var j = null;
        try { j = JSON.parse(t); } catch (e) {}
        return { ok: r.ok, status: r.status, json: j, text: t };
      });
    });
  }
  function say(node, kind, text) {
    if (!node) return;
    node.className = 'db-msg ' + (kind || '');
    node.textContent = text;
  }
  var KIND = {
    seed: 'رصيد البداية', topup: 'تحويل إلى رصيد الموقع', withdraw: 'سحب إلى البنك',
    page_earning: 'مكسب صفحات قرأتها', budget_freeze: 'حجز ميزانية كتاب',
    budget_release: 'باقي حجز رجع لك', service_paid: 'دفع خدمة', service_payout: 'مستحق خدمة',
    page_share: 'نصيب الموقع من الصفحات', completion_fee: 'رسم إتمام', service_margin: 'هامش الموقع من الخدمات', service_payout: 'مستحق الخدمة'
  };

  function render(st) {
    if (!st || st.account !== true) {
      el('db-gate').hidden = false;
      el('db-body').hidden = true;
      return;
    }
    el('db-gate').hidden = true;
    el('db-body').hidden = false;
    el('db-bank').textContent = egp(st.bank_piasters);
    el('db-wallet').textContent = egp(st.wallet_piasters);
    el('db-pending').textContent = egp(st.pending_piasters);
    el('db-done').textContent = String(st.completed_books || 0);
    el('db-floor').textContent = egp(st.withdraw_floor_piasters);
    if (st.demo_on === false) {
      var b = document.querySelector('.db-band');
      if (b) { b.innerHTML = '<b>التجربة متوقفة الآن.</b> المفتاح مقفول من الإدارة، والتاريخ محفوظ كما هو. لا حركة جديدة.'; }
      el('db-dep-btn').disabled = true;
      el('db-wd-btn').disabled = true;
    }
    var ul = el('db-moves');
    var rows = st.moves || [];
    if (!rows.length) { ul.innerHTML = '<li>لا حركات بعد.</li>'; return; }
    ul.innerHTML = rows.map(function (m) {
      var pos = Number(m.amount) >= 0;
      var when = m.at ? new Date(m.at).toLocaleDateString('ar-EG', { day: 'numeric', month: 'short' }) : '';
      if (m.day) when = 'يوم ' + m.day;
      return '<li><span class="db-tag">تجريبي</span><span>' + (KIND[m.kind] || m.kind) +
        (m.side === 'bank' ? ' · البنك' : ' · رصيد الموقع') + '</span>' +
        '<span class="' + (pos ? 'db-in' : 'db-out') + '" style="font-variant-numeric:tabular-nums">' +
        (pos ? '+' : '') + egp(m.amount) + '</span>' +
        '<span class="when">' + when + '</span></li>';
    }).join('');
  }

  function refresh() {
    if (!token()) { render(null); return; }
    post('demo_state', {}).then(function (r) {
      if (!r.ok) { render(null); return; }
      render(r.json);
    }).catch(function () { render(null); });
  }

  function doDeposit() {
    var v = Math.round(Number(el('db-dep').value) * 100);
    if (!v || v <= 0) { say(el('db-dep-msg'), 'err', 'اكتب مبلغًا صحيحًا.'); return; }
    el('db-dep-btn').disabled = true;
    post('demo_deposit', { p_piasters: v }).then(function (r) {
      el('db-dep-btn').disabled = false;
      if (r.ok) { say(el('db-dep-msg'), 'ok', 'تم التحويل (تجريبي).'); render(r.json); el('db-dep').value = ''; }
      else { say(el('db-dep-msg'), 'err', r.text.indexOf('insufficient_bank') >= 0 ? 'الرصيد في البنك التجريبي ما يكفيش.' : 'تعذّر التحويل.'); }
    }).catch(function () { el('db-dep-btn').disabled = false; say(el('db-dep-msg'), 'err', 'تعذّر الاتصال.'); });
  }

  function doWithdraw() {
    var v = Math.round(Number(el('db-wd').value) * 100);
    if (!v || v <= 0) { say(el('db-wd-msg'), 'err', 'اكتب مبلغًا صحيحًا.'); return; }
    el('db-wd-btn').disabled = true;
    post('demo_withdraw', { p_piasters: v }).then(function (r) {
      el('db-wd-btn').disabled = false;
      if (r.ok && r.json && r.json.ok === false) {
        say(el('db-wd-msg'), 'err', r.json.reason === 'below_floor'
          ? 'الحد الأدنى للسحب ' + egp(r.json.floor_piasters) + '، والمبلغ فضل في رصيدك.'
          : 'الرصيد المتاح أقل من المبلغ المطلوب.');
        render(r.json.account === true ? r.json : null);
        return;
      }
      if (r.ok) { say(el('db-wd-msg'), 'ok', 'تم السحب إلى البنك التجريبي.'); render(r.json); el('db-wd').value = ''; }
      else { say(el('db-wd-msg'), 'err', 'تعذّر السحب.'); }
    }).catch(function () { el('db-wd-btn').disabled = false; say(el('db-wd-msg'), 'err', 'تعذّر الاتصال.'); });
  }

  function loadSite() {
    post('demo_site_account', {}).then(function (r) {
      if (!r.ok || !r.json || typeof r.json.wallet_piasters !== 'number') return;
      el('db-site-card').hidden = false;
      el('db-site').textContent = egp(r.json.wallet_piasters);
      var kinds = r.json.by_kind || {};
      el('db-site-kinds').innerHTML = Object.keys(kinds).map(function (k) {
        return '<div class="db-row"><span>' + (KIND[k] || k) + '</span><span class="v">' + egp(kinds[k]) + '</span></div>';
      }).join('') || '<p class="db-k">لا حركات.</p>';
    }).catch(function () {});
  }

  function toggle() {
    post('demo_state', {}).then(function (r) {
      var on = !(r.ok && r.json && r.json.demo_on === false);
      return post('demo_set_on', { p_on: !on });
    }).then(function (r) {
      if (r && r.ok) { say(el('db-switch-msg'), 'ok', 'تم تغيير المفتاح.'); refresh(); }
    }).catch(function () {});
  }

  if (el('db-dep-btn')) el('db-dep-btn').addEventListener('click', doDeposit);
  if (el('db-wd-btn')) el('db-wd-btn').addEventListener('click', doWithdraw);
  if (el('db-switch')) el('db-switch').addEventListener('click', toggle);
  refresh();
  loadSite();
})();
