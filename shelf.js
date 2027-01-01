/* رفّ القراء + روايتي — أدوات مشتركة */
(function () {
  var URL = 'https://yjvwpdsirrdfumobttne.supabase.co';
  var KEY = 'sb_publishable_SVaffho9HRdfXtNFwbSePQ_ZhWsmi8J';

  function anonHeaders() {
    return { apikey: KEY, Authorization: 'Bearer ' + KEY };
  }

  /* توكن الحساب بيتحطّ لو موجود ولسه صالح. التوكن المنتهي كان بيخلّي كل قراءة
     ترجع 401، فالرفّ كله كان يقع لأي زائر عنده جلسة قديمة. */
  function liveToken() {
    try {
      var s = JSON.parse(localStorage.getItem('sb-yjvwpdsirrdfumobttne-auth-token') || 'null');
      if (s && s.access_token && (!s.expires_at || s.expires_at * 1000 > Date.now() + 30000)) return s.access_token;
    } catch (e) {}
    return '';
  }

  function headers(extra) {
    var tok = liveToken() || KEY;
    var h = { apikey: KEY, Authorization: 'Bearer ' + tok };
    if (extra) for (var k in extra) h[k] = extra[k];
    return h;
  }

  async function get(path) {
    var r = await fetch(URL + '/rest/v1/' + path, { headers: headers() });
    /* أي 401 على بيانات عامة: نعيد المحاولة بالقراءة العامة بدل ما الصفحة تقع. */
    if (r.status === 401) r = await fetch(URL + '/rest/v1/' + path, { headers: anonHeaders() });
    if (!r.ok) throw new Error('تعذّر تحميل البيانات (' + r.status + ')');
    return r.json();
  }

  async function rpc(name, body) {
    var r = await fetch(URL + '/rest/v1/rpc/' + name, {
      method: 'POST',
      headers: headers({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(body)
    });
    var text = await r.text();
    var data = null;
    try { data = text ? JSON.parse(text) : null; } catch (e) { data = null; }
    if (!r.ok) {
      var msg = (data && (data.message || data.hint || data.details)) || ('تعذّر الإرسال (' + r.status + ')');
      throw new Error(msg);
    }
    return data;
  }

  /* تطبيع عربي/لاتيني للبحث */
  function norm(s) {
    return (s || '')
      .toLowerCase()
      .replace(/[\u064B-\u0652\u0640]/g, '')
      .replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي').replace(/ة/g, 'ه')
      .replace(/[^a-z0-9\u0621-\u064a]+/g, ' ')
      .trim();
  }

  var AR = ['٠','١','٢','٣','٤','٥','٦','٧','٨','٩'];
  function ar(n) {
    return String(n).replace(/[0-9]/g, function (d) { return AR[+d]; });
  }
  function arDec(v) {
    return ar((Math.round(v * 10) / 10).toFixed(1)).replace('.', '٫');
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function stars(avg, big) {
    var pct = Math.max(0, Math.min(100, (avg / 5) * 100));
    var s = '★★★★★';
    return '<span class="stars' + (big ? ' lg' : '') + '" role="img" aria-label="' + arDec(avg) + ' من ٥">' +
      '<span class="fill" style="width:' + pct.toFixed(1) + '%">' + s + '</span>' + s + '</span>';
  }

  /* اسم المؤلف الشخصي مخفي من الموقع بطلب الإدارة: أي اسم مطابق يظهر فاضي */
  var HIDDEN_AUTHOR = /الفرماوي|الفرماوى|Elframawy/i;
  function hideAuthor(name) { return HIDDEN_AUTHOR.test(String(name || '')) ? '' : name; }

  /* لا نسحب صورًا من CDN شركة أخرى: أغلفة أبجد تُستبدل بغلاف بديل */
  function thirdPartyCover(url) {
    return /(^|\/\/|\.)cdn\.abjjad\.com\//i.test(String(url || ''));
  }

  /* الغلاف البديل: علامة الموقع بمقاس الغلاف، والعنوان تحتها.
     داخل البطاقة يُخفى العنوان الداخلي بـCSS لأن العنوان مكتوب تحت البطاقة،
     وفي صفحة الرواية يظهر العنوان داخل الغلاف. */
  function placeholderMarkup(title, cls) {
    var t = esc(title || '');
    return '<div class="shelf-cover is-placeholder ' + (cls || '') + '" data-title="' + t + '">' +
      '<span class="fallback">' +
        '<img class="fb-logo" src="egyptos-mark.png" alt="" loading="lazy">' +
        '<span class="fb-t">' + t + '</span>' +
      '</span>' +
      '</div>';
  }

  function cover(url, title, cls) {
    if (!url || thirdPartyCover(url)) return placeholderMarkup(title, cls);
    var t = esc(title || '');
    return '<div class="shelf-cover ' + (cls || '') + '" data-title="' + t + '">' +
      '<img src="' + esc(url) + '" alt="غلاف ' + t + '" loading="lazy">' +
      '</div>';
  }

  /* أي غلاف لا يُحمّل يُستبدل بالعلامة، لا بأيقونة مكسورة */
  function coverFallbacks(root) {
    (root || document).querySelectorAll('.shelf-cover img').forEach(function (img) {
      img.addEventListener('error', function () {
        var box = img.parentNode;
        if (!box || box.classList.contains('is-placeholder')) return;
        var t = box.getAttribute('data-title') || '';
        box.classList.add('is-placeholder');
        box.innerHTML = '<span class="fallback">' +
          '<img class="fb-logo" src="egyptos-mark.png" alt="">' +
          '<span class="fb-t">' + esc(t) + '</span></span>';
      }, { once: true });
    });
  }

  var months = ['يناير','فبراير','مارس','أبريل','مايو','يونيو','يوليو','أغسطس','سبتمبر','أكتوبر','نوفمبر','ديسمبر'];
  function fmtDate(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    if (isNaN(d)) return '';
    return ar(d.getDate()) + ' ' + months[d.getMonth()] + ' ' + ar(d.getFullYear());
  }

  window.Shelf = {
    url: URL, key: KEY, get: get, rpc: rpc, norm: norm, ar: ar, arDec: arDec,
    esc: esc, hideAuthor: hideAuthor, stars: stars, cover: cover, thirdPartyCover: thirdPartyCover, coverFallbacks: coverFallbacks, fmtDate: fmtDate
  };
})();
