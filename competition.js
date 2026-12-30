(function () {
  var URL = 'https://yjvwpdsirrdfumobttne.supabase.co';
  var KEY = 'sb_publishable_SVaffho9HRdfXtNFwbSePQ_ZhWsmi8J';
  var PENDING = 'بانتظار قرار الإدارة';
  var nf = new Intl.NumberFormat('ar-EG');

  function row(place, amount, currency) {
    return '<div class="prize-row"><span>المركز ' + place + '</span><strong>' +
      nf.format(amount) + ' ' + (currency === 'EGP' ? 'جنيهًا' : currency) + '</strong></div>';
  }

  function render(s) {
    var box = document.getElementById('comp-prizes');
    if (!box) return;
    var places = ['الأول', 'الثاني', 'الثالث', 'الرابع', 'الخامس'];
    var out = '';
    for (var i = 0; i < 5; i++) {
      var v = s['prize_' + (i + 1)];
      if (typeof v === 'number' && v > 0) out += row(places[i], v, s.currency);
    }
    box.innerHTML = out || '<p class="hint">' + PENDING + '</p>';
    var st = document.getElementById('comp-stages');
    if (st) {
      var L1 = (typeof s.stage_long === 'number' ? s.stage_long : 25);
      var L2 = (typeof s.stage_short === 'number' ? s.stage_short : 10);
      var L3 = (typeof s.stage_final === 'number' ? s.stage_final : 5);
      st.innerHTML =
        '<div><span class="comp-label">المرحلة الأولى — القائمة الطويلة</span><strong>' + nf.format(L1) + ' رواية</strong></div>' +
        '<div><span class="comp-label">المرحلة الثانية — القائمة القصيرة</span><strong>' + nf.format(L2) + ' رواية</strong></div>' +
        '<div><span class="comp-label">المرحلة الثالثة — النهائي</span><strong>' + nf.format(L3) + ' روايات</strong></div>';
    }
    var cm = document.getElementById('comp-committee');
    if (cm) cm.textContent = (s.committee_text || '').trim() || 'لجنة شعبية من القراء، ولجنة تحكيم متخصصة من خمسة أعضاء.';
    var w = document.getElementById('comp-weight');
    if (w) {
      var wr = (typeof s.weight_readers === 'number' ? s.weight_readers : 60);
      var wj = (typeof s.weight_judges === 'number' ? s.weight_judges : 40);
      w.textContent = 'الدرجة النهائية: ' + nf.format(wr) + '٪ لتقييم القراء و' + nf.format(wj) +
        '٪ للجنة التحكيم. الموقع للقراء أولًا، ودرجة القراء هي الأثقل.';
    }
    var d = document.getElementById('comp-deadline');
    var j = document.getElementById('comp-judges');
    if (d) d.textContent = (s.deadline_text || '').trim() || PENDING;
    if (j) j.textContent = (s.judges_text || '').trim() || PENDING;
    var state = document.getElementById('comp-state');
    var form = document.getElementById('comp-form');
    if (s.uploads_open) {
      if (state) { state.hidden = true; }
      if (form) { form.hidden = false; }
    }
  }

  fetch(URL + '/rest/v1/competition_settings?select=*&id=eq.1', {
    headers: { apikey: KEY, Authorization: 'Bearer ' + KEY }
  }).then(function (r) { return r.ok ? r.json() : null; })
    .then(function (rows) { if (rows && rows.length) render(rows[0]); })
    .catch(function () {});
})();
