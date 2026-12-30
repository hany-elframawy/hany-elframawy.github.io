/* Screenplay marketplace — phase one.
   Static site + Supabase. No money, no contract, no script upload.
   Everything user-supplied is escaped through h`` before it reaches the DOM. */
(function () {
  'use strict';

  var SB_URL = 'https://yjvwpdsirrdfumobttne.supabase.co';
  var SB_KEY = 'sb_publishable_SVaffho9HRdfXtNFwbSePQ_ZhWsmi8J';
  var sb = window.supabase.createClient(SB_URL, SB_KEY, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false }
  });

  /* اللغة من الرابط (?lang=en) أو من آخر اختيار، مش عربية إجباري. */
  var LANG = (function () {
    var q = new URLSearchParams(location.search).get('lang');
    var v = (q === 'en' || q === 'ar') ? q : (localStorage.getItem('mp_lang') || 'ar');
    return v === 'en' ? 'en' : 'ar';
  })();
  document.documentElement.lang = LANG;
  document.documentElement.dir = LANG === 'ar' ? 'rtl' : 'ltr';
  if (document.body) document.body.classList.toggle('en', LANG === 'en');
  /* العنوان والتنبيه مكتوبين في HTML عربي، فبيتبدّلوا مع اللغة. */
  (function () {
    if (LANG !== 'en') return;
    document.title = 'Screenplay Market — Egyptos Publishing and Writing Services';
    var n = document.querySelector('#siteNotice p');
    if (n) n.innerHTML = '<strong>Built in the open</strong> — the books, the excerpts and the readers shelf are live. Publishing services are shown for information, the market is open to browse, and the writer workspace is by invitation.';
  })();
  var S = { session: null, profile: null, admin: false, unread: 0, queue: 0, regOpen: true };
  var app = document.getElementById('app');
  var PAGE = 0;
  var PER = 12;

  /* ---------- text ---------- */
  function t(k, vars) {
    var dict = window.I18N[LANG] || window.I18N.ar;
    var s = dict[k] != null ? dict[k] : (window.I18N.en[k] != null ? window.I18N.en[k] : k);
    if (vars) { Object.keys(vars).forEach(function (v) { s = s.split('{' + v + '}').join(vars[v]); }); }
    return s;
  }
  function vocab(kind, key) {
    var row = (window.VOCAB[kind] || []).filter(function (r) { return r[0] === key; })[0];
    if (!row) return key || '';
    return LANG === 'ar' ? row[1] : row[2];
  }
  function vocabList(kind, keys) {
    return (keys || []).map(function (k) { return vocab(kind, k); }).join(LANG === 'ar' ? '، ' : ', ');
  }

  var RAW = {};
  function raw(s) { var o = {}; o.__raw = String(s); return o; }
  function esc(v) {
    if (v == null) return '';
    if (typeof v === 'object' && v.__raw !== undefined) return v.__raw;
    return String(v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function h(strings) {
    var vals = Array.prototype.slice.call(arguments, 1);
    var out = '';
    for (var i = 0; i < strings.length; i++) {
      out += strings[i];
      if (i < vals.length) out += esc(vals[i]);
    }
    return out;
  }
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $all(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  function money(amount, cur) {
    if (amount == null || amount === '') return t('listing.negotiable');
    var n = Number(amount);
    var s = new Intl.NumberFormat(LANG === 'ar' ? 'ar-EG' : 'en-US', { maximumFractionDigits: 2 }).format(n);
    return s + ' ' + (cur || '');
  }
  function dateStr(iso) {
    try {
      return new Date(iso).toLocaleDateString(LANG === 'ar' ? 'ar-EG' : 'en-GB',
        { year: 'numeric', month: 'short', day: 'numeric' });
    } catch (e) { return ''; }
  }

  /* ---------- language ---------- */
  function setLang(l) {
    LANG = l;
    localStorage.setItem('mp_lang', l);
    document.documentElement.lang = l;
    document.documentElement.dir = l === 'ar' ? 'rtl' : 'ltr';
    document.body.classList.toggle('en', l === 'en');
    render();
  }

  /* ---------- errors ---------- */
  function msgFor(err) {
    var m = (err && (err.message || err.error_description || err.msg)) || '';
    var code = (err && err.code) || '';
    if (/rate_limited/.test(m)) return t('common.rate_limited');
    if (/registration_closed/.test(m)) return t('soon.title');
    if (/username_taken/.test(m)) return t('onb.taken');
    if (/invalid_username/.test(m)) return t('onb.invalid');
    if (/listing_not_available|listing_not_found/.test(m)) return t('listing.not_found');
    if (/self_request/.test(m)) return t('listing.mine');
    if (/jwt|JWT|session/i.test(m) || code === 'PGRST301') return t('common.session_expired');
    if (/Invalid login credentials/i.test(m)) return t('auth.wrong');
    if (/already registered/i.test(m)) return t('auth.email_taken');
    if (/Password should be at least|weak_password/i.test(m)) return t('auth.weak_password');
    if (/Unable to validate email|invalid.*email/i.test(m)) return t('auth.invalid_email');
    return t('common.error');
  }
  function toast(text, bad) {
    var box = document.getElementById('toast');
    if (!box) return;
    box.textContent = text;
    box.className = 'toast show' + (bad ? ' bad' : '');
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { box.className = 'toast'; }, 4200);
  }

  /* ---------- auth ---------- */
  async function loadProfile() {
    if (!S.session) { S.profile = null; S.admin = false; S.unread = 0; return; }
    var r = await sb.from('profiles').select('*').eq('id', S.session.user.id).maybeSingle();
    S.profile = r.data || null;
    var a = await sb.rpc('is_admin');
    S.admin = a.data === true;
    S.queue = 0;
    if (S.profile) {
      var n = await sb.from('notifications').select('id', { count: 'exact', head: true }).is('read_at', null);
      S.unread = n.count || 0;
      if (S.admin) {
        var q1 = await sb.from('listings').select('id', { count: 'exact', head: true }).eq('status', 'pending');
        var q2 = await sb.from('requests').select('id', { count: 'exact', head: true }).eq('status', 'new');
        S.queue = (q1.count || 0) + (q2.count || 0);
      }
    } else { S.unread = 0; }
  }
  async function refreshSession() {
    var r = await sb.auth.getSession();
    S.session = r.data.session || null;
    await loadProfile();
    var ro = await sb.rpc('registration_open');
    S.regOpen = ro.error ? true : ro.data === true;
  }
  sb.auth.onAuthStateChange(function (_e, session) {
    var had = S.session && S.session.user.id;
    S.session = session || null;
    if (!session || had !== session.user.id) {
      loadProfile().then(function () { chrome(); });
    }
  });
  function needsProfile() { return S.session && !S.profile; }
  function go(hash) { location.hash = hash; }

  /* ---------- chrome (header/footer labels) ---------- */
  function chrome() {
    var nav = document.getElementById('nav');
    if (!nav) return;
    var me = S.profile;
    nav.innerHTML = h`
      <a href="#/" data-nav="browse">${t('nav.browse')}</a>
      <a href="#/how" data-nav="how">${t('nav.how')}</a>
      ${me ? raw(h`<a href="#/account" data-nav="account">${t('nav.account')}${S.unread ? raw(' <b class="dot">' + esc(S.unread) + '</b>') : raw('')}</a>`) : raw('')}
      ${S.admin ? raw(h`<a href="#/admin" data-nav="admin">${t('nav.admin')}${S.queue ? raw(' <b class="dot">' + esc(S.queue) + '</b>') : raw('')}</a>`) : raw('')}
      ${me
        ? raw(h`<a href="#" data-act="logout">${t('nav.logout')}</a>`)
        : raw(h`<a href="#/login" data-nav="login">${t('nav.login')}</a>${S.regOpen ? raw(h`<a class="cta" href="#/signup">${t('nav.signup')}</a>`) : raw('')}`)}
    `;
    var brand = document.getElementById('brand');
    if (brand) {
      brand.innerHTML = h`<a class="mark" href="#/">${t('brand')}</a><span class="sub">${t('brand_sub')}</span>`;
    }
    var foot = document.getElementById('foot');
    if (foot) foot.textContent = t('common.footer');
  }

  window.MP = { sb: sb, t: t, h: h, esc: esc, raw: raw, money: money, dateStr: dateStr,
    vocab: vocab, vocabList: vocabList, LANG: function () { return LANG; }, S: S };

  /* ---------- shared bits ---------- */
  function card(l) {
    var p = l.profiles || {};
    return h`
      <article class="card">
        <a class="card-link" href="#/l/${l.id}">
          <h3>${l.title}</h3>
          ${l.logline ? raw(h`<p class="logline">${l.logline}</p>`) : raw('')}
        </a>
        <p class="meta">
          <span>${vocab('formats', l.format)}</span>
          <span>${vocab('languages', l.language)}</span>
          ${l.pages ? raw(h`<span>${l.pages} ${t('listing.pages')}</span>`) : raw('')}
          ${l.genres && l.genres.length ? raw(h`<span>${vocabList('genres', l.genres)}</span>`) : raw('')}
        </p>
        <p class="foot">
          <span class="price">${money(l.price_amount, l.price_currency)}</span>
          <span class="by"><a href="#/w/${p.username || ''}">${p.display_name || ''}</a></span>
        </p>
      </article>`;
  }

  function selectOpts(kind, cur, allLabel) {
    var out = allLabel ? h`<option value="">${allLabel}</option>` : '';
    (window.VOCAB[kind] || []).forEach(function (r) {
      out += h`<option value="${r[0]}" ${raw(r[0] === cur ? 'selected' : '')}>${LANG === 'ar' ? r[1] : r[2]}</option>`;
    });
    return raw(out);
  }

  function chipSet(kind, field, cur) {
    var out = '<div class="chips" data-chips="' + field + '">';
    (window.VOCAB[kind] || []).forEach(function (r) {
      var on = (cur || []).indexOf(r[0]) !== -1;
      out += h`<label class="chip ${raw(on ? 'on' : '')}">
        <input type="checkbox" value="${r[0]}" ${raw(on ? 'checked' : '')}>
        <span>${LANG === 'ar' ? r[1] : r[2]}</span>
      </label>`;
    });
    return raw(out + '</div>');
  }

  /* ---------- browse ---------- */
  var F = { q: '', genre: '', lang: '', format: '', rights: '' };

  async function viewBrowse() {
    PAGE = 0;
    return browseBody(await browseFetch(true));
  }
  async function browseFetch(reset) {
    var q = sb.from('listings')
      .select('id,title,logline,genres,format,language,pages,price_amount,price_currency,created_at,writer_id,profiles(username,display_name)', { count: 'exact' })
      .eq('status', 'approved')
      .order('created_at', { ascending: false });
    if (F.q) {
      var safe = F.q.replace(/[,()*%\\"']/g, ' ').trim();
      if (safe) q = q.or('title.ilike.%' + safe + '%,logline.ilike.%' + safe + '%');
    }
    if (F.genre) q = q.contains('genres', [F.genre]);
    if (F.lang) q = q.eq('language', F.lang);
    if (F.format) q = q.eq('format', F.format);
    if (F.rights) q = q.contains('rights', [F.rights]);
    if (reset) { q = q.range(0, PER - 1); } else { q = q.range(PAGE * PER, PAGE * PER + PER - 1); }
    var r = await q;
    if (r.error) return { rows: [], count: 0, error: r.error };
    return { rows: r.data || [], count: r.count || 0 };
  }
  function browseBody(res) {
    var rows = res.rows || [];
    var any = res.count || 0;
    var cards = rows.map(card).join('');
    return h`
      <section class="hero">
        <h1>${t('browse.title')}</h1>
        <p class="lede">${t('browse.sub')}</p>
        <p class="note">${t('browse.free_note')}</p>
        <p class="note">${t('browse.ownership_note')}</p>
        <p class="note">${t('browse.admin_note')}</p>
      </section>
      <section class="filters">
        <form class="search" data-form="search">
          <input type="search" name="q" value="${F.q}" placeholder="${t('browse.search')}" aria-label="${t('browse.search')}">
          <button type="submit">${t('browse.search_btn')}</button>
        </form>
        <div class="selects">
          <label>${t('browse.genre')}<select data-filter="genre">${selectOpts('genres', F.genre, t('browse.all'))}</select></label>
          <label>${t('browse.language')}<select data-filter="lang">${selectOpts('languages', F.lang, t('browse.all'))}</select></label>
          <label>${t('browse.format')}<select data-filter="format">${selectOpts('formats', F.format, t('browse.all'))}</select></label>
          <label>${t('browse.rights')}<select data-filter="rights">${selectOpts('rights', F.rights, t('browse.all'))}</select></label>
          <button class="ghost" data-act="clear-filters">${t('browse.clear')}</button>
        </div>
      </section>
      <section class="results">
        <p class="count">${t('browse.count', { n: any })}</p>
        ${res.error ? raw(h`<p class="empty">${t('common.error')}</p>`) : raw('')}
        ${cards ? raw(h`<div class="grid">${raw(cards)}</div>`) : raw(h`<p class="empty">${any === 0 && !F.q && !F.genre && !F.lang && !F.format && !F.rights ? t('browse.none_any') : t('browse.none')}</p>`)}
        ${rows.length < any ? raw(h`<button class="ghost more" data-act="more">${t('browse.more')}</button>`) : raw('')}
      </section>`;
  }

  /* ---------- one listing ---------- */
  async function viewListing(id) {
    if (!id) return h`<p class="empty">${t('listing.not_found')}</p>`;
    var r = await sb.from('listings')
      .select('*,profiles!listings_writer_id_fkey(id,username,display_name,photo_url,bio,languages,writes,country)')
      .eq('id', id).maybeSingle();
    if (r.error || !r.data) return h`<p class="empty">${t('listing.not_found')}</p>`;
    var l = r.data, p = l.profiles || {};
    var mine = S.profile && S.profile.id === l.writer_id;
    var canAct = S.profile && !mine;
    return h`
      <section class="detail">
        <p class="crumbs"><a href="#/">${t('nav.browse')}</a></p>
        <h1>${l.title}</h1>
        ${l.logline ? raw(h`<p class="lede">${l.logline}</p>`) : raw('')}
        <p class="byline">${t('listing.by')} <a href="#/w/${p.username}">${p.display_name}</a></p>

        ${l.synopsis ? raw(h`<div class="block"><h2>${t('listing.synopsis')}</h2><p class="prose">${l.synopsis}</p></div>`) : raw('')}

        <div class="block">
          <h2>${t('listing.details')}</h2>
          <dl class="facts">
            <dt>${t('listing.format')}</dt><dd>${vocab('formats', l.format)}</dd>
            <dt>${t('listing.language')}</dt><dd>${vocab('languages', l.language)}</dd>
            ${l.pages ? raw(h`<dt>${t('listing.pages')}</dt><dd>${l.pages}</dd>`) : raw('')}
            ${l.genres && l.genres.length ? raw(h`<dt>${t('listing.genres')}</dt><dd>${vocabList('genres', l.genres)}</dd>`) : raw('')}
            <dt>${t('listing.complete')}</dt><dd>${l.script_complete ? t('listing.complete_yes') : t('listing.complete_no')}</dd>
            <dt>${t('listing.price')}</dt><dd>${money(l.price_amount, l.price_currency)}${l.price_note ? raw(h` — ${l.price_note}`) : raw('')}</dd>
          </dl>
        </div>

        <div class="block">
          <h2>${t('listing.rights')}</h2>
          <ul class="tags">${raw((l.rights || []).map(function (k) { return '<li>' + esc(vocab('rights', k)) + '</li>'; }).join(''))}</ul>
        </div>

        ${l.sample_text ? raw(h`
        <div class="block sample">
          <h2>${t('listing.sample')}</h2>
          <div class="sample-body">${l.sample_text}</div>
        </div>`) : raw('')}

        <div class="block actions">
          <h2>${t('enq.title')}</h2>
          <p class="note">${t('enq.note')}</p>
          <form class="box" data-form="enquiry" data-id="${l.id}" data-nego="0" data-cur="${l.price_currency || 'EGP'}">
            <div class="row">
              <label>${t('enq.name')}<input type="text" name="name" maxlength="80" required></label>
              <label>${t('enq.email')}<input type="email" name="email" maxlength="190" required></label>
            </div>
            <div class="nego">
              <button type="button" class="ghost" data-act="nego-toggle">${t('enq.nego_btn')}</button>
              <div class="negofields" hidden>
                <p class="note">${t('enq.nego_hint', { p: money(l.price_amount, l.price_currency) })}</p>
                <label>${t('enq.offer_amount')}<input type="number" name="offer_amount" min="1" step="1" inputmode="decimal"></label>
              </div>
            </div>
            <label>${t('enq.message')}<textarea name="message" rows="5" maxlength="2000" required></textarea></label>
            <div class="trapfield" aria-hidden="true">
              <label>Website<input type="text" name="trap" tabindex="-1" autocomplete="off"></label>
            </div>
            <div class="row end"><button type="submit">${t('enq.send')}</button></div>
          </form>
          <div id="enqbox"></div>
          ${mine ? raw(h`<p class="note">${t('listing.mine')} <a href="#/edit/${l.id}">${t('form.edit_title')}</a></p>`) : raw('')}
          ${!S.session ? raw(h`<p class="note"><a href="#/login">${t('listing.login_first')}</a></p>`) : raw('')}
          ${canAct ? raw(h`
            <div class="two">
              <button data-act="ask" data-kind="full_script" data-id="${l.id}">${t('listing.request_full')}</button>
              <button class="alt" data-act="ask" data-kind="offer" data-id="${l.id}">${t('listing.make_offer')}</button>
            </div>`) : raw('')}
          <div id="reqbox"></div>
        </div>
      </section>`;
  }

  function requestForm(l, kind) {
    return h`
      <form class="box" data-form="request" data-id="${l.id}" data-kind="${kind}">
        <h3>${kind === 'offer' ? t('req.title_offer') : t('req.title_full')}</h3>
        ${kind === 'offer' ? raw(h`
          <div class="row">
            <label>${t('req.offer_amount')}<input type="number" name="offer_amount" min="0" step="1" inputmode="decimal"></label>
            <label>${t('req.currency')}<select name="offer_currency">${selectOpts('currencies', l.price_currency, '')}</select></label>
          </div>`) : raw('')}
        <label>${t('req.message')}<textarea name="message" rows="5" maxlength="2000" placeholder="${t('req.message_hint')}"></textarea></label>
        <div class="row end">
          <button type="button" class="ghost" data-act="cancel-req">${t('common.cancel')}</button>
          <button type="submit">${t('req.send')}</button>
        </div>
      </form>`;
  }

  /* ---------- writer portfolio ---------- */
  async function viewWriter(username) {
    var u = (username || '').toLowerCase();
    var pr = await sb.from('profiles')
      .select('id,username,display_name,photo_url,bio,languages,writes,country,created_at')
      .eq('username', u).maybeSingle();
    if (pr.error || !pr.data) return h`<p class="empty">${t('listing.not_found')}</p>`;
    var p = pr.data;
    var ls = await sb.from('listings')
      .select('id,title,logline,genres,format,language,pages,price_amount,price_currency,created_at,writer_id,profiles(username,display_name)')
      .eq('writer_id', p.id).eq('status', 'approved')
      .order('created_at', { ascending: false });
    var rows = ls.data || [];
    return h`
      <section class="portfolio">
        <div class="phead">
          ${p.photo_url ? raw(h`<img class="avatar" src="${p.photo_url}" alt="" referrerpolicy="no-referrer">`) : raw(h`<div class="avatar empty">${(p.display_name || '?').slice(0, 1)}</div>`)}
          <div>
            <h1>${p.display_name}</h1>
            <p class="handle">@${p.username}${p.country ? raw(h` · ${p.country}`) : raw('')}</p>
            ${p.languages && p.languages.length ? raw(h`<p class="meta">${vocabList('languages', p.languages)}</p>`) : raw('')}
            ${p.writes && p.writes.length ? raw(h`<p class="meta">${vocabList('genres', p.writes)}</p>`) : raw('')}
          </div>
        </div>
        ${p.bio ? raw(h`<p class="prose">${p.bio}</p>`) : raw('')}
        <h2>${t('acc.tab_listings')}</h2>
        ${rows.length ? raw(h`<div class="grid">${raw(rows.map(card).join(''))}</div>`) : raw(h`<p class="empty">${t('acc.no_listings')}</p>`)}
      </section>`;
  }

  function viewHow() {
    return h`
      <section class="prose-page">
        <h1>${t('how.title')}</h1>
        <p>${t('how.p1')}</p>
        <p>${t('how.p2')}</p>
        <p>${t('how.p3')}</p>
        <p>${t('how.p4')}</p>
        <p>${t('how.p5')}</p>
        <p>${t('how.p6')}</p>
        <p><a href="#/">${t('nav.browse')}</a></p>
      </section>`;
  }

  /* ---------- sign in / sign up ---------- */
  function viewLogin() {
    return h`
      <section class="authbox">
        <h1>${t('auth.login_title')}</h1>
        <form data-form="login">
          <label>${t('auth.identifier')}<input type="text" name="identifier" autocomplete="username" required></label>
          <label>${t('auth.password')}<input type="password" name="password" autocomplete="current-password" required></label>
          <button type="submit">${t('auth.login_btn')}</button>
        </form>
        <p class="swap">${S.regOpen ? raw(h`${t('auth.no_account')} <a href="#/signup">${t('nav.signup')}</a>`) : raw(h`${t('soon.banner')}`)}</p>
      </section>`;
  }

  function viewSignup() {
    if (!S.regOpen) {
      return h`
        <section class="authbox">
          <h1>${t('soon.title')}</h1>
          <p class="note">${t('soon.body')}</p>
          <p class="swap"><a href="#/login">${t('soon.login_link')}</a></p>
        </section>`;
    }
    return h`
      <section class="authbox">
        <h1>${t('auth.signup_title')}</h1>
        <form data-form="signup">
          <label>${t('auth.email')}<input type="email" name="email" autocomplete="email" required></label>
          <label>${t('auth.password')}<input type="password" name="password" autocomplete="new-password" minlength="8" required>
            <span class="hint">${t('auth.password_hint')}</span></label>
          <label>${t('onb.username')}<input type="text" name="username" pattern="[a-z0-9_]{3,24}" autocomplete="off" required>
            <span class="hint">${t('onb.username_hint')}</span></label>
          <label>${t('onb.display')}<input type="text" name="display_name" maxlength="60" required></label>
          <div class="roles">
            <label class="check"><input type="checkbox" name="is_writer" checked><span>${t('onb.writer')}</span></label>
            <label class="check"><input type="checkbox" name="is_buyer"><span>${t('onb.buyer')}</span></label>
          </div>
          <button type="submit">${t('auth.signup_btn')}</button>
        </form>
        <p class="swap">${t('auth.have_account')} <a href="#/login">${t('nav.login')}</a></p>
      </section>`;
  }

  function viewOnboarding() {
    return h`
      <section class="authbox">
        <h1>${t('onb.title')}</h1>
        <p class="hint">${t('onb.sub')}</p>
        <form data-form="onboard">
          <label>${t('onb.username')}<input type="text" name="username" pattern="[a-z0-9_]{3,24}" autocomplete="off" required>
            <span class="hint">${t('onb.username_hint')}</span></label>
          <label>${t('onb.display')}<input type="text" name="display_name" maxlength="60" required></label>
          <div class="roles">
            <label class="check"><input type="checkbox" name="is_writer" checked><span>${t('onb.writer')}</span></label>
            <label class="check"><input type="checkbox" name="is_buyer"><span>${t('onb.buyer')}</span></label>
          </div>
          <button type="submit">${t('onb.save')}</button>
        </form>
      </section>`;
  }

  /* ---------- account ---------- */
  var TAB = 'profile';

  async function viewAccount() {
    if (!S.session) return viewLogin();
    if (needsProfile()) return viewOnboarding();
    var p = S.profile;
    var tabs = h`
      <nav class="tabs">
        <a href="#/account" data-tab="profile" class="${raw(TAB === 'profile' ? 'on' : '')}">${t('acc.tab_profile')}</a>
        <a href="#/account/listings" data-tab="listings" class="${raw(TAB === 'listings' ? 'on' : '')}">${t('acc.tab_listings')}</a>
        <a href="#/account/requests" data-tab="requests" class="${raw(TAB === 'requests' ? 'on' : '')}">${t('acc.tab_requests')}</a>
        <a href="#/account/notes" data-tab="notes" class="${raw(TAB === 'notes' ? 'on' : '')}">${t('acc.tab_notes')}${S.unread ? raw(' <b class="dot">' + esc(S.unread) + '</b>') : raw('')}</a>
      </nav>`;

    if (TAB === 'profile') {
      return h`<section class="panel">${raw(tabs)}
        <h1>${t('acc.title')}</h1>
        <form class="form" data-form="profile">
          <div class="prow">
            ${p.photo_url ? raw(h`<img class="avatar" src="${p.photo_url}" alt="" referrerpolicy="no-referrer">`) : raw(h`<div class="avatar empty">${(p.display_name || '?').slice(0, 1)}</div>`)}
            <div>
              <label class="file">${t('acc.upload')}<input type="file" accept="image/jpeg,image/png,image/webp" data-act="photo"></label>
              <p class="hint">${t('acc.photo_hint')}</p>
            </div>
          </div>
          <label>${t('onb.display')}<input type="text" name="display_name" maxlength="60" value="${p.display_name}" required></label>
          <p class="hint">@${p.username} · <a href="#/w/${p.username}">${t('listing.portfolio')}</a></p>
          <label>${t('acc.bio')}<textarea name="bio" rows="6" maxlength="1200">${p.bio || ''}</textarea>
            <span class="hint">${t('acc.bio_hint')}</span></label>
          <label>${t('acc.country')}<input type="text" name="country" maxlength="60" value="${p.country || ''}"></label>
          <p class="lbl">${t('acc.languages')}</p>
          ${chipSet('languages', 'languages', p.languages)}
          <p class="lbl">${t('acc.writes')}</p>
          ${chipSet('genres', 'writes', p.writes)}
          <div class="roles">
            <label class="check"><input type="checkbox" name="is_writer" ${raw(p.is_writer ? 'checked' : '')}><span>${t('onb.writer')}</span></label>
            <label class="check"><input type="checkbox" name="is_buyer" ${raw(p.is_buyer ? 'checked' : '')}><span>${t('onb.buyer')}</span></label>
          </div>
          <button type="submit">${t('acc.save')}</button>
        </form>
      </section>`;
    }

    if (TAB === 'listings') {
      var ls = await sb.from('listings')
        .select('id,title,status,moderation_note,created_at,price_amount,price_currency')
        .eq('writer_id', p.id).order('created_at', { ascending: false });
      var rows = ls.data || [];
      return h`<section class="panel">${raw(tabs)}
        <div class="head-row">
          <h1>${t('acc.tab_listings')}</h1>
          <a class="btn" href="#/new">${t('acc.new_listing')}</a>
        </div>
        ${rows.length ? raw(h`<ul class="rows">${raw(rows.map(function (l) {
          return h`<li>
            <a href="#/l/${l.id}">${l.title}</a>
            <span class="badge s-${l.status}">${t('status.' + l.status)}</span>
            <span class="dim">${dateStr(l.created_at)}</span>
            ${l.moderation_note ? raw(h`<p class="why">${l.moderation_note}</p>`) : raw('')}
            <a class="dim" href="#/edit/${l.id}">${t('form.edit_title')}</a>
          </li>`;
        }).join(''))}</ul>`) : raw(h`<p class="empty">${t('acc.no_listings')}</p>`)}
      </section>`;
    }

    if (TAB === 'requests') {
      var inc = await sb.from('requests')
        .select('id,kind,status,message,offer_amount,offer_currency,created_at,listings(title),profiles!requests_buyer_id_fkey(username,display_name)')
        .eq('writer_id', p.id).order('created_at', { ascending: false });
      var out = await sb.from('requests')
        .select('id,kind,status,message,offer_amount,offer_currency,created_at,listings(title),profiles!requests_writer_id_fkey(username,display_name)')
        .eq('buyer_id', p.id).order('created_at', { ascending: false });
      function row(r, other) {
        return h`<li>
          <span class="badge s-${r.status}">${t('reqstatus.' + r.status)}</span>
          <b>${t('reqkind.' + r.kind)}</b>
          <span>· ${(r.listings && r.listings.title) || ''}</span>
          <span class="dim">· ${(other && other.display_name) || ''}${other && other.username ? raw(h` (<a href="#/w/${other.username}">@${other.username}</a>)`) : raw('')}</span>
          ${r.offer_amount != null ? raw(h`<span class="dim"> · ${money(r.offer_amount, r.offer_currency)}</span>`) : raw('')}
          <p class="dim">${dateStr(r.created_at)}</p>
          ${r.message ? raw(h`<p class="msg">${r.message}</p>`) : raw('')}
        </li>`;
      }
      return h`<section class="panel">${raw(tabs)}
        <h1>${t('acc.tab_requests')}</h1>
        <h2>${t('acc.incoming')}</h2>
        ${(inc.data || []).length ? raw(h`<ul class="rows">${raw((inc.data || []).map(function (r) { return row(r, r.profiles); }).join(''))}</ul>`) : raw(h`<p class="empty">${t('acc.no_requests')}</p>`)}
        <h2>${t('acc.outgoing')}</h2>
        ${(out.data || []).length ? raw(h`<ul class="rows">${raw((out.data || []).map(function (r) { return row(r, r.profiles); }).join(''))}</ul>`) : raw(h`<p class="empty">${t('acc.no_requests')}</p>`)}
      </section>`;
    }

    var ns = await sb.from('notifications')
      .select('id,kind,created_at,read_at,listing_id,request_id')
      .order('created_at', { ascending: false }).limit(100);
    var list = ns.data || [];
    return h`<section class="panel">${raw(tabs)}
      <div class="head-row">
        <h1>${t('acc.tab_notes')}</h1>
        ${S.unread ? raw(h`<button class="ghost" data-act="read-notes">${t('acc.mark_read')}</button>`) : raw('')}
      </div>
      ${list.length ? raw(h`<ul class="rows">${raw(list.map(function (n) {
        return h`<li class="${raw(n.read_at ? '' : 'unread')}">
          <b>${noteText(n.kind)}</b>
          <span class="dim">${dateStr(n.created_at)}</span>
          ${n.listing_id ? raw(h`<a class="dim" href="#/l/${n.listing_id}">${t('nav.browse')}</a>`) : raw('')}
        </li>`;
      }).join(''))}</ul>`) : raw(h`<p class="empty">${t('acc.no_notes')}</p>`)}
    </section>`;
  }

  function noteText(kind) {
    var m = {
      request_new_full_script: ['طلب جديد للسيناريو الكامل', 'New request for the full script'],
      request_new_offer: ['عرض شراء جديد', 'New purchase offer'],
      request_status_reviewing: ['طلبك قيد المراجعة', 'Your request is being reviewed'],
      request_status_released: ['تم التعريف بين الطرفين', 'The two sides were introduced'],
      request_status_declined: ['رُفض الطلب', 'Request declined'],
      request_status_closed: ['أُغلق الطلب', 'Request closed'],
      listing_approved: ['اعتُمد إعلانك ونُشر', 'Your listing was approved and published'],
      listing_rejected: ['رُفض إعلانك', 'Your listing was rejected'],
      listing_hidden: ['أُخفي إعلانك', 'Your listing was hidden'],
      listing_pending: ['إعلانك في المراجعة', 'Your listing is in review']
    }[kind];
    if (!m) return kind;
    return LANG === 'ar' ? m[0] : m[1];
  }

  /* ---------- listing form ---------- */
  async function viewForm(id) {
    if (!S.session) return viewLogin();
    if (needsProfile()) return viewOnboarding();
    var l = { title: '', logline: '', synopsis: '', genres: [], format: 'feature', pages: '',
      language: 'ar', rights: [], script_complete: false, price_amount: '', price_currency: 'EGP',
      price_note: '', status: 'pending' };
    if (id) {
      var r = await sb.from('listings').select('*').eq('id', id).maybeSingle();
      if (r.error || !r.data || r.data.writer_id !== S.profile.id) return h`<p class="empty">${t('listing.not_found')}</p>`;
      l = r.data;
    }
    return h`
      <section class="panel form-panel">
        <h1>${id ? t('form.edit_title') : t('form.new_title')}</h1>
        <form class="form" data-form="listing" data-id="${id || ''}">
          <label>${t('form.title')}<input type="text" name="title" maxlength="160" required value="${l.title}"></label>
          <label>${t('form.logline')}<textarea name="logline" rows="3" maxlength="400">${l.logline}</textarea>
            <span class="hint">${t('form.logline_hint')}</span></label>
          <label>${t('form.synopsis')}<textarea name="synopsis" rows="9" maxlength="4000">${l.synopsis || ''}</textarea>
            <span class="hint">${t('form.synopsis_hint')}</span></label>
          <p class="lbl">${t('form.genres')}</p>
          ${chipSet('genres', 'genres', l.genres)}
          <div class="row">
            <label>${t('form.format')}<select name="format">${selectOpts('formats', l.format, '')}</select></label>
            <label>${t('form.language')}<select name="language">${selectOpts('languages', l.language, '')}</select></label>
            <label>${t('form.pages')}<input type="number" name="pages" min="1" max="400" step="1" value="${l.pages == null ? '' : l.pages}"></label>
          </div>
          <p class="lbl">${t('form.rights')}</p>
          ${chipSet('rights', 'rights', l.rights)}
          <label class="check"><input type="checkbox" name="script_complete" ${raw(l.script_complete ? 'checked' : '')}><span>${t('form.complete')}</span></label>
          <div class="row">
            <label>${t('form.price')}<input type="number" name="price_amount" min="0" step="1" inputmode="decimal" value="${l.price_amount == null ? '' : l.price_amount}">
              <span class="hint">${t('form.price_hint')}</span></label>
            <label>${t('form.currency')}<select name="price_currency">${selectOpts('currencies', l.price_currency, '')}</select></label>
          </div>
          <label>${t('form.price_note')}<input type="text" name="price_note" maxlength="120" value="${l.price_note || ''}"></label>
          <div class="row end">
            ${id ? raw(h`<button type="button" class="danger ghost" data-act="del-listing" data-id="${id}">${t('form.delete')}</button>`) : raw('')}
            <button type="button" class="ghost" data-act="save-draft">${t('form.save_draft')}</button>
            <button type="submit">${t('form.save')}</button>
          </div>
        </form>
      </section>`;
  }

  /* ---------- admin ---------- */
  async function viewAdmin() {
    if (!S.session) return viewLogin();
    if (!S.admin) return h`<p class="empty">${t('admin.not_admin')}</p>`;
    var pend = await sb.from('listings')
      .select('id,title,logline,status,created_at,profiles(username,display_name)')
      .eq('status', 'pending').order('created_at', { ascending: true });
    var reqs = await sb.from('requests')
      .select('id,kind,status,message,offer_amount,offer_currency,created_at,listing_id,listings(title),profiles!requests_buyer_id_fkey(username,display_name),w:profiles!requests_writer_id_fkey(username,display_name)')
      .order('created_at', { ascending: false }).limit(100);

    var queue = (pend.data || []).map(function (l) {
      var p = l.profiles || {};
      return h`<li class="qrow">
        <div>
          <a href="#/l/${l.id}"><b>${l.title}</b></a>
          <span class="dim">· @${p.username || ''} · ${dateStr(l.created_at)}</span>
          ${l.logline ? raw(h`<p class="logline">${l.logline}</p>`) : raw('')}
        </div>
        <div class="qacts">
          <input type="text" class="why-in" maxlength="500" placeholder="${t('admin.reason')}">
          <button data-act="lstatus" data-id="${l.id}" data-status="approved">${t('admin.approve')}</button>
          <button class="ghost" data-act="lstatus" data-id="${l.id}" data-status="rejected">${t('admin.reject')}</button>
        </div>
      </li>`;
    }).join('');

    var rrows = (reqs.data || []).map(function (r) {
      var b = r.profiles || {}, w = r.w || {};
      return h`<li class="qrow">
        <div>
          <span class="badge s-${r.status}">${t('reqstatus.' + r.status)}</span>
          <b>${t('reqkind.' + r.kind)}</b>
          <span class="dim">· ${(r.listings && r.listings.title) || ''}</span>
          <p class="dim">${t('admin.buyer')}: <a href="#/w/${b.username || ''}">${b.display_name || ''}</a> ·
             ${t('admin.writer')}: <a href="#/w/${w.username || ''}">${w.display_name || ''}</a></p>
          ${r.offer_amount != null ? raw(h`<p class="dim">${t('admin.offer')}: ${money(r.offer_amount, r.offer_currency)}</p>`) : raw('')}
          ${r.message ? raw(h`<p class="msg">${r.message}</p>`) : raw('')}
          <p class="dim">${dateStr(r.created_at)}</p>
          <div class="contacts" data-contacts="${r.id}"></div>
        </div>
        <div class="qacts">
          <input type="text" class="why-in" maxlength="500" placeholder="${t('admin.note')}">
          <button class="ghost" data-act="show-contacts" data-id="${r.id}">${t('admin.show_contacts')}</button>
          <button data-act="rstatus" data-id="${r.id}" data-status="released">${t('admin.release')}</button>
          <button class="ghost" data-act="rstatus" data-id="${r.id}" data-status="reviewing">${t('admin.pending_again')}</button>
          <button class="ghost" data-act="rstatus" data-id="${r.id}" data-status="declined">${t('admin.decline')}</button>
        </div>
      </li>`;
    }).join('');

    var enq = await sb.from('enquiries')
      .select('id,name,email,message,status,created_at,listing_id,kind,offer_amount,offer_currency,listings(title)')
      .order('created_at', { ascending: false }).limit(100);
    var enqRows = (enq.data || []).map(function (q) {
      return h`<li class="qrow">
        <div>
          <span class="badge s-${q.status === 'new' ? 'pending' : 'approved'}">${q.status === 'new' ? t('admin.enq_open') : t('admin.enq_replied')}</span>
          ${q.kind === 'price_offer' ? raw(h`<span class="badge">${t('admin.enq_offer')}</span> <b>${money(q.offer_amount, q.offer_currency)}</b> `) : raw('')}
          <b>${q.name}</b> <span class="dim">· <code>${q.email}</code></span>
          <p class="dim">${t('admin.enq_from')} ${(q.listings && q.listings.title) || ''} · ${dateStr(q.created_at)}</p>
          <p class="msg">${q.message}</p>
        </div>
        <div class="qacts">
          ${q.status === 'new' ? raw(h`<button data-act="enq-status" data-id="${q.id}" data-status="read">${t('admin.enq_replied')}</button>`) : raw('')}
        </div>
      </li>`;
    }).join('');

    var inv = await sb.rpc('admin_list_invites');
    var invites = (inv.data || []).map(function (v) {
      return h`<li><code>${v.email}</code> <button class="ghost" data-act="rm-invite" data-email="${v.email}">${t('admin.remove')}</button></li>`;
    }).join('');

    var adm = await sb.rpc('admin_list_admins');
    var admins = (adm.data || []).map(function (a) {
      return h`<li><code>${a.email}</code>${a.note ? raw(h` <span class="dim">· ${a.note}</span>`) : raw('')}</li>`;
    }).join('');

    var all = await sb.from('listings')
      .select('id,title,status,created_at,profiles(username,display_name)')
      .order('created_at', { ascending: false }).limit(200);
    var arows = (all.data || []).map(function (l) {
      var p = l.profiles || {};
      return h`<li class="qrow">
        <div>
          <span class="badge s-${l.status}">${t('status.' + l.status)}</span>
          <a href="#/l/${l.id}"><b>${l.title}</b></a>
          <span class="dim">· @${p.username || ''} · ${dateStr(l.created_at)}</span>
        </div>
        <div class="qacts">
          ${l.status !== 'approved' ? raw(h`<button class="ghost" data-act="lstatus" data-id="${l.id}" data-status="approved">${t('admin.approve')}</button>`) : raw('')}
          ${l.status === 'approved' ? raw(h`<button class="ghost" data-act="lstatus" data-id="${l.id}" data-status="hidden">${t('admin.hide')}</button>`) : raw('')}
          ${l.status === 'hidden' ? raw(h`<button class="ghost" data-act="lstatus" data-id="${l.id}" data-status="pending">${t('admin.pending_again')}</button>`) : raw('')}
        </div>
      </li>`;
    }).join('');

    return h`
      <section class="panel admin">
        <h1>${t('admin.title')}</h1>
        <h2>${t('admin.enquiries')}</h2>
        ${enqRows ? raw(h`<ul class="qlist">${raw(enqRows)}</ul>`) : raw(h`<p class="empty">${t('admin.enq_none')}</p>`)}
        <h2>${t('admin.registration')}</h2>
        <p class="dim">
          <span class="badge ${raw(S.regOpen ? 's-approved' : 's-rejected')}">${S.regOpen ? t('admin.reg_open') : t('admin.reg_closed')}</span>
          <button data-act="toggle-reg" data-open="${S.regOpen ? 'false' : 'true'}">${S.regOpen ? t('admin.reg_close_btn') : t('admin.reg_open_btn')}</button>
        </p>
        <p class="hint">${t('admin.reg_hint')}</p>
        <p class="note">${t('admin.reg_provider')}</p>
        <h2>${t('admin.invites')}</h2>
        <p class="hint">${t('admin.invite_hint')}</p>
        <ul class="rows">${invites || raw(h`<li class="dim">${t('admin.invite_none')}</li>`)}</ul>
        <form class="row" data-form="invite">
          <label style="flex:1 1 260px">${t('admin.invite_add')}
            <input type="email" name="email" maxlength="200" required></label>
          <button type="submit">${t('admin.add')}</button>
        </form>
        <h2>${t('admin.queue')}</h2>
        ${queue ? raw(h`<ul class="qlist">${raw(queue)}</ul>`) : raw(h`<p class="empty">${t('admin.empty')}</p>`)}
        <h2>${t('admin.requests')}</h2>
        ${rrows ? raw(h`<ul class="qlist">${raw(rrows)}</ul>`) : raw(h`<p class="empty">${t('admin.empty')}</p>`)}
        <h2>${t('admin.all')}</h2>
        ${arows ? raw(h`<ul class="qlist">${raw(arows)}</ul>`) : raw(h`<p class="empty">${t('admin.empty')}</p>`)}
        <h2>${t('admin.admins')}</h2>
        <ul class="rows">${raw(admins)}</ul>
        <form class="row" data-form="add-admin">
          <label style="flex:1 1 260px">${t('admin.add_admin')}
            <input type="email" name="email" maxlength="200" required></label>
          <button type="submit">${t('admin.add')}</button>
        </form>
      </section>`;
  }

  /* ---------- router ---------- */
  function route() {
    var s = location.hash.replace(/^#\/?/, '');
    var parts = s.split('/');
    return { seg: parts[0] || 'browse', arg: parts[1] ? decodeURIComponent(parts[1]) : '' };
  }
  async function render() {
    chrome();
    var r = route(), seg = r.seg;
    if (seg === 'account') { TAB = ['listings', 'requests', 'notes'].indexOf(r.arg) >= 0 ? r.arg : 'profile'; }
    app.innerHTML = h`<p class="loading">${t('common.loading')}</p>`;
    var html;
    try {
      if (seg === 'browse' || seg === '') html = await viewBrowse();
      else if (seg === 'l') html = await viewListing(r.arg);
      else if (seg === 'w') html = await viewWriter(r.arg);
      else if (seg === 'how') html = viewHow();
      else if (seg === 'login') html = S.session ? await viewAccount() : viewLogin();
      else if (seg === 'signup') html = S.session ? await viewAccount() : viewSignup();
      else if (seg === 'account') html = await viewAccount();
      else if (seg === 'new') html = await viewForm('');
      else if (seg === 'edit') html = await viewForm(r.arg);
      else if (seg === 'admin') html = await viewAdmin();
      else html = h`<p class="empty">${t('listing.not_found')}</p>`;
    } catch (e) { html = h`<p class="empty">${msgFor(e)}</p>`; }
    app.innerHTML = html;
  }

  /* ---------- helpers for forms ---------- */
  function chips(field) {
    var box = document.querySelector('[data-chips="' + field + '"]');
    if (!box) return [];
    return $all('input:checked', box).map(function (i) { return i.value; });
  }
  function val(fd, k) { var v = fd.get(k); return v == null ? '' : String(v).trim(); }
  function num(v) { return v === '' ? null : Number(v); }

  function payloadFromForm(fd) {
    return {
      title: val(fd, 'title'),
      logline: val(fd, 'logline'),
      synopsis: val(fd, 'synopsis') || null,
      genres: chips('genres'),
      format: val(fd, 'format') || 'feature',
      pages: num(val(fd, 'pages')),
      language: val(fd, 'language') || 'ar',
      rights: chips('rights'),
      script_complete: fd.get('script_complete') === 'on',
      price_amount: num(val(fd, 'price_amount')),
      price_currency: val(fd, 'price_currency') || 'EGP',
      price_note: val(fd, 'price_note') || null
    };
  }

  async function saveListing(form, isDraft) {
    var fd = new FormData(form);
    var p = payloadFromForm(fd);
    if (p.title.length < 2) { toast(t('form.need_title'), true); return; }
    if (p.logline.length < 10) { toast(t('form.need_logline'), true); return; }
    if (!p.rights.length) { toast(t('form.need_rights'), true); return; }
    p.status = isDraft ? 'draft' : 'pending';
    var id = form.getAttribute('data-id');
    var r;
    if (id) r = await sb.from('listings').update(p).eq('id', id).select('id').maybeSingle();
    else {
      p.writer_id = S.profile.id;
      r = await sb.from('listings').insert(p).select('id').maybeSingle();
    }
    if (r.error) { toast(msgFor(r.error), true); return; }
    toast(isDraft ? t('form.saved_draft') : t('form.sent'));
    go('#/account/listings');
    render();
  }

  /* ---------- events: clicks ---------- */
  document.addEventListener('click', async function (e) {
    var a = e.target.closest('[data-act]');
    if (!a) return;
    var act = a.getAttribute('data-act');

    if (act === 'lang') { e.preventDefault(); setLang(LANG === 'ar' ? 'en' : 'ar'); return; }

    if (act === 'logout') {
      e.preventDefault();
      await sb.auth.signOut();
      S.session = null; S.profile = null; S.admin = false; S.unread = 0;
      go('#/'); render(); return;
    }

    if (act === 'clear-filters') {
      e.preventDefault();
      F = { q: '', genre: '', lang: '', format: '', rights: '' };
      go('#/'); render(); return;
    }

    if (act === 'more') {
      e.preventDefault();
      PAGE++;
      var res = await browseFetch(false);
      var grid = $('.grid', app);
      if (grid) grid.insertAdjacentHTML('beforeend', res.rows.map(card).join(''));
      if ($all('.card', app).length >= res.count) a.remove();
      return;
    }

    if (act === 'ask') {
      e.preventDefault();
      if (!S.session) { go('#/login'); return; }
      if (needsProfile()) { go('#/account'); return; }
      var id = a.getAttribute('data-id');
      var kind = a.getAttribute('data-kind');
      var lr = await sb.from('listings').select('id,price_currency').eq('id', id).maybeSingle();
      $('#reqbox').innerHTML = requestForm(lr.data || { id: id, price_currency: 'EGP' }, kind);
      $('#reqbox').scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }

    if (act === 'cancel-req') { e.preventDefault(); $('#reqbox').innerHTML = ''; return; }
    if (act === 'nego-toggle') {
      e.preventDefault();
      var nf1 = a.closest('form'); if (!nf1) return;
      var on = nf1.getAttribute('data-nego') === '1';
      nf1.setAttribute('data-nego', on ? '0' : '1');
      var box = nf1.querySelector('.negofields'); if (box) box.hidden = on;
      var sbtn = nf1.querySelector('button[type=submit]'); if (sbtn) sbtn.textContent = on ? t('enq.send') : t('enq.nego_send');
      if (!on) { var ai = nf1.querySelector('input[name=offer_amount]'); if (ai) ai.focus(); }
      return;
    }

    if (act === 'read-notes') {
      e.preventDefault();
      await sb.rpc('mark_notifications_read');
      await refreshSession(); render(); return;
    }

    if (act === 'save-draft') {
      e.preventDefault();
      await saveListing(a.closest('form'), true); return;
    }

    if (act === 'del-listing') {
      e.preventDefault();
      if (!confirm(t('form.delete_confirm'))) return;
      var dr = await sb.from('listings').delete().eq('id', a.getAttribute('data-id'));
      if (dr.error) { toast(msgFor(dr.error), true); return; }
      go('#/account/listings'); render(); return;
    }

    if (act === 'toggle-reg') {
      e.preventDefault();
      var want = a.getAttribute('data-open') === 'true';
      var tr = await sb.rpc('admin_set_registration', { p_open: want });
      if (tr.error) { toast(msgFor(tr.error), true); return; }
      S.regOpen = want;
      toast(want ? t('admin.reg_open_toast') : t('acc.saved')); render(); return;
    }

    if (act === 'enq-status') {
      e.preventDefault();
      var es = await sb.rpc('admin_set_enquiry_status', { p_id: a.getAttribute('data-id'), p_status: a.getAttribute('data-status') });
      if (es.error) { toast(msgFor(es.error), true); return; }
      toast(t('acc.saved')); render(); return;
    }

    if (act === 'rm-invite') {
      e.preventDefault();
      var ri = await sb.rpc('admin_remove_invite', { p_email: a.getAttribute('data-email') });
      if (ri.error) { toast(msgFor(ri.error), true); return; }
      toast(t('acc.saved')); render(); return;
    }

    if (act === 'lstatus') {
      e.preventDefault();
      var note = $('.why-in', a.closest('.qrow'));
      var st = a.getAttribute('data-status');
      if (st === 'rejected' && note && !note.value.trim()) { note.focus(); return; }
      var r1 = await sb.rpc('admin_set_listing_status', {
        p_id: a.getAttribute('data-id'), p_status: st, p_note: note ? note.value.trim() : null });
      if (r1.error) { toast(msgFor(r1.error), true); return; }
      toast(t('acc.saved')); await loadProfile(); render(); return;
    }

    if (act === 'rstatus') {
      e.preventDefault();
      var note2 = $('.why-in', a.closest('.qrow'));
      var r2 = await sb.rpc('admin_set_request_status', {
        p_id: a.getAttribute('data-id'), p_status: a.getAttribute('data-status'),
        p_note: note2 ? note2.value.trim() : null });
      if (r2.error) { toast(msgFor(r2.error), true); return; }
      toast(t('acc.saved')); await loadProfile(); render(); return;
    }

    if (act === 'show-contacts') {
      e.preventDefault();
      var rid = a.getAttribute('data-id');
      var c = await sb.rpc('admin_request_contacts', { p_request_id: rid });
      var box = document.querySelector('[data-contacts="' + rid + '"]');
      if (c.error) { toast(msgFor(c.error), true); return; }
      var row = (c.data || [])[0];
      if (!box) return;
      if (!row) { box.textContent = t('common.error'); return; }
      box.innerHTML = h`<p class="hint">${t('admin.contacts_hint')}</p>
        <p>${t('admin.buyer')}: <b>${row.buyer_name}</b> — <code>${row.buyer_email}</code></p>
        <p>${t('admin.writer')}: <b>${row.writer_name}</b> — <code>${row.writer_email}</code></p>`;
      return;
    }
  });

  /* ---------- events: change (photo) ---------- */
  document.addEventListener('change', async function (e) {
    var fs = e.target.closest('select[data-filter]');
    if (fs) {
      F[fs.getAttribute('data-filter')] = fs.value;
      PAGE = 0;
      render();
      return;
    }
    var inp = e.target.closest('input[data-act="photo"]');
    if (!inp || !inp.files || !inp.files[0]) return;
    var f = inp.files[0];
    if (f.size > 2 * 1024 * 1024) { toast(t('acc.photo_hint'), true); inp.value = ''; return; }
    var ext = (f.name.split('.').pop() || 'jpg').toLowerCase();
    if (['jpg', 'jpeg', 'png', 'webp'].indexOf(ext) < 0) { toast(t('acc.photo_hint'), true); inp.value = ''; return; }
    var path = S.profile.id + '/' + Date.now() + '.' + ext;
    var up = await sb.storage.from('avatars').upload(path, f, { upsert: true, contentType: f.type || 'image/jpeg' });
    if (up.error) { toast(msgFor(up.error), true); return; }
    var pub = sb.storage.from('avatars').getPublicUrl(path).data.publicUrl;
    var ur = await sb.from('profiles').update({ photo_url: pub }).eq('id', S.profile.id);
    if (ur.error) { toast(msgFor(ur.error), true); return; }
    await refreshSession(); render();
  });

  /* ---------- events: submit ---------- */
  document.addEventListener('submit', async function (e) {
    var form = e.target.closest('form[data-form]');
    if (!form) return;
    e.preventDefault();
    var kind = form.getAttribute('data-form');
    var fd = new FormData(form);
    var btn = $('button[type="submit"]', form);
    if (btn) { btn.disabled = true; }

    try {
      if (kind === 'search') {
        F.q = val(fd, 'q');
        PAGE = 0;
        render();
        return;
      }

      if (kind === 'login') {
        var ident = val(fd, 'identifier');
        var pw = val(fd, 'password');
        if (!ident || !pw) return;
        var email = ident;
        if (ident.indexOf('@') === -1) {
          var lr = await sb.rpc('login_by_username', { p_identifier: ident, p_password: pw });
          if (lr.error) { toast(msgFor(lr.error), true); return; }
          if (!lr.data) { toast(t('auth.wrong'), true); return; }
          email = lr.data;
        }
        var res = await sb.auth.signInWithPassword({ email: email, password: pw });
        if (res.error) { toast(msgFor(res.error), true); return; }
        await refreshSession();
        go('#/account'); render();
        return;
      }

      if (kind === 'signup') {
        if (!S.regOpen) { toast(t('soon.title'), true); go('#/signup'); render(); return; }
        var em = val(fd, 'email'), pw2 = val(fd, 'password');
        var un = val(fd, 'username').toLowerCase(), dn = val(fd, 'display_name');
        var isW = fd.get('is_writer') === 'on', isB = fd.get('is_buyer') === 'on';
        if (!/^[a-z0-9_]{3,24}$/.test(un)) { toast(t('onb.invalid'), true); return; }
        if (!isW && !isB) { toast(t('onb.writer'), true); return; }
        var su = await sb.auth.signUp({
          email: em, password: pw2,
          options: { data: { username: un, display_name: dn, is_writer: String(isW), is_buyer: String(isB) } }
        });
        if (su.error) { toast(msgFor(su.error), true); return; }
        if (!su.data.session) { toast(t('auth.confirm_sent')); go('#/login'); return; }
        await refreshSession();
        var cp = await sb.rpc('create_my_profile', {
          p_username: un, p_display_name: dn, p_is_writer: isW, p_is_buyer: isB });
        if (cp.error) { toast(msgFor(cp.error), true); }
        await refreshSession();
        go('#/account'); render();
        return;
      }

      if (kind === 'onboard') {
        var un2 = val(fd, 'username').toLowerCase(), dn2 = val(fd, 'display_name');
        if (!/^[a-z0-9_]{3,24}$/.test(un2)) { toast(t('onb.invalid'), true); return; }
        var cp2 = await sb.rpc('create_my_profile', {
          p_username: un2, p_display_name: dn2,
          p_is_writer: fd.get('is_writer') === 'on', p_is_buyer: fd.get('is_buyer') === 'on' });
        if (cp2.error) {
          if (/registration_closed/.test(String(cp2.error.message))) {
            await sb.auth.signOut();
            S.session = null; S.profile = null; S.admin = false; S.unread = 0;
            toast(t('soon.title'), true);
            go('#/signup'); render();
            return;
          }
          toast(msgFor(cp2.error), true); return;
        }
        await refreshSession(); go('#/account'); render();
        return;
      }

      if (kind === 'profile') {
        var patch = {
          display_name: val(fd, 'display_name'),
          bio: val(fd, 'bio') || null,
          country: val(fd, 'country') || null,
          languages: chips('languages'),
          writes: chips('writes'),
          is_writer: fd.get('is_writer') === 'on',
          is_buyer: fd.get('is_buyer') === 'on'
        };
        if (patch.display_name.length < 2) { toast(t('onb.invalid'), true); return; }
        var pr = await sb.from('profiles').update(patch).eq('id', S.profile.id);
        if (pr.error) { toast(msgFor(pr.error), true); return; }
        await refreshSession(); toast(t('acc.saved')); render();
        return;
      }

      if (kind === 'invite') {
        var ie = val(fd, 'email');
        var ir = await sb.rpc('admin_invite', { p_email: ie, p_note: null });
        if (ir.error) { toast(/invalid_email/.test(String(ir.error.message)) ? t('admin.bad_email') : msgFor(ir.error), true); return; }
        toast(t('admin.added')); render();
        return;
      }

      if (kind === 'add-admin') {
        var ae = val(fd, 'email');
        var ar = await sb.rpc('admin_add_admin', { p_email: ae });
        if (ar.error) { toast(/invalid_email/.test(String(ar.error.message)) ? t('admin.bad_email') : msgFor(ar.error), true); return; }
        toast(t('admin.added')); render();
        return;
      }

      if (kind === 'listing') {
        await saveListing(form, false);
        return;
      }

      if (kind === 'enquiry') {
        var en = val(fd, 'name'), ee = val(fd, 'email'), em2 = val(fd, 'message');
        var et = val(fd, 'trap');
        var nego = form.getAttribute('data-nego') === '1';
        var amt = num(val(fd, 'offer_amount'));
        if (en.length < 2 || em2.length < 10) { toast(t('enq.need'), true); return; }
        if (!/^[^@\s]{1,64}@[^@\s]{1,190}\.[a-zA-Z]{2,20}$/.test(ee)) { toast(t('enq.bad_email'), true); return; }
        if (nego && (amt === null || isNaN(amt) || amt <= 0)) { toast(t('enq.nego_need'), true); return; }
        var er = await sb.from('enquiries').insert({
          listing_id: form.getAttribute('data-id'),
          name: en, email: ee, message: em2, trap: et,
          kind: nego ? 'price_offer' : 'enquiry',
          offer_amount: nego ? amt : null,
          offer_currency: nego ? (form.getAttribute('data-cur') || 'EGP') : null
        });
        if (er.error) { toast(msgFor(er.error), true); return; }
        form.reset();
        form.setAttribute('data-nego', '0');
        var nf0 = form.querySelector('.negofields'); if (nf0) nf0.hidden = true;
        var sb0 = form.querySelector('button[type=submit]'); if (sb0) sb0.textContent = t('enq.send');
        var eb = document.getElementById('enqbox');
        if (eb) eb.innerHTML = h`<p class="thanks">${nego ? t('enq.offer_done') : t('enq.done')}</p>`;
        return;
      }

      if (kind === 'request') {
        var lid = form.getAttribute('data-id');
        var rk = form.getAttribute('data-kind');
        var msg = val(fd, 'message');
        var amt = num(val(fd, 'offer_amount'));
        if (msg.length < 3) { toast(t('req.need_message'), true); return; }
        if (rk === 'offer' && (amt === null || isNaN(amt))) { toast(t('req.need_amount'), true); return; }
        var ins = await sb.from('requests').insert({
          listing_id: lid, buyer_id: S.profile.id, kind: rk,
          message: msg,
          offer_amount: rk === 'offer' ? amt : null,
          offer_currency: rk === 'offer' ? (val(fd, 'offer_currency') || 'EGP') : null
        });
        if (ins.error) { toast(msgFor(ins.error), true); return; }
        $('#reqbox').innerHTML = h`<p class="thanks">${t('req.done')}</p>`;
        return;
      }
    } finally {
      if (btn) { btn.disabled = false; }
    }
  });

  /* ---------- boot ---------- */
  async function boot() {
    document.documentElement.lang = LANG;
    document.documentElement.dir = LANG === 'ar' ? 'rtl' : 'ltr';
    document.body.classList.toggle('en', LANG === 'en');
    await refreshSession();
    render();
  }
  window.addEventListener('hashchange', render);
  boot();
})();
