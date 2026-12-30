/* محرر السيناريو — الواجهة.
   الورقة عناصر منفصلة، كل عنصر contenteditable لوحده، عشان الإنتر والتاب
   والترقيم يبقوا تحت إيدنا مش تحت إيد المتصفح. */
(function (root) {
  'use strict';

  var SP = root.SP, SPP = root.SPP, SPPX = root.SPPX;
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };

  var K = 'sp:v1';
  var A = {
    projects: {}, project: null, an: null,
    tab: 'bd', filter: null, epFilter: null,
    epId: null, activeId: null, saveTimer: null, statTimer: null, sheet: null
  };

  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function toast(msg) {
    var t = $('#toast');
    t.textContent = msg;
    t.classList.add('on');
    clearTimeout(t._t);
    t._t = setTimeout(function () { t.classList.remove('on'); }, 2400);
  }

  /* ---------- تخزين ---------- */

  function loadAll() {
    try {
      var raw = localStorage.getItem(K);
      if (raw) {
        var d = JSON.parse(raw);
        A.projects = d.projects || {};
        A.project = A.projects[d.last] || null;
      }
    } catch (e) { A.projects = {}; }
    if (!A.project) {
      A.project = SP.newProject('film');
      A.projects[A.project.id] = A.project;
    }
    if (!A.project.episodes || !A.project.episodes.length) {
      A.project.episodes = [{ id: SP.uid('e'), title: '', logline: '', blocks: [] }];
    }
    if (!A.project.settings) A.project.settings = { digits: 'lat', numberScenes: true, showFrench: true };
    A.epId = A.project.episodes[0].id;
  }

  function persist() {
    try {
      localStorage.setItem(K, JSON.stringify({ v: 1, last: A.project.id, projects: A.projects }));
      return true;
    } catch (e) {
      setSave('المتصفح رفض الحفظ — نزّل نسخة');
      return false;
    }
  }

  function setSave(txt) { $('#save-state').textContent = txt; }

  function scheduleSave() {
    setSave('جارٍ الحفظ…');
    clearTimeout(A.saveTimer);
    A.saveTimer = setTimeout(saveNow, 450);
  }

  function saveNow() {
    clearTimeout(A.saveTimer);
    if (persist()) {
      var t = new Date();
      setSave('محفوظ ' + SP.num(String(t.getHours()).padStart(2, '0') + ':' + String(t.getMinutes()).padStart(2, '0'), A.project.settings.digits === 'ar'));
    }
  }

  /* ---------- المشروع الحالي ---------- */

  function curEp() {
    var eps = A.project.episodes;
    for (var i = 0; i < eps.length; i++) if (eps[i].id === A.epId) return eps[i];
    A.epId = eps[0].id;
    return eps[0];
  }

  function blocksOf() { return curEp().blocks; }

  function blockById(id) {
    var bs = blocksOf();
    for (var i = 0; i < bs.length; i++) if (bs[i].id === id) return bs[i];
    return null;
  }

  function indexOfBlock(id) {
    var bs = blocksOf();
    for (var i = 0; i < bs.length; i++) if (bs[i].id === id) return i;
    return -1;
  }

  /* ---------- الرسم ---------- */

  var PH = {
    scene: 'داخلي - المكان - ليل',
    action: 'الحركة: اللي بيتشال على الشاشة',
    character: 'اسم الشخصية',
    parenthetical: 'توجيه بين قوسين',
    dialogue: 'الحوار',
    transition: 'قطع إلى',
    shot: 'لقطة'
  };

  function blockEl(b) {
    /* اتجاه كل فقرة بيتسجل في البيانات نفسها، مش بيتفترض من الصفحة */
    if (!b.dir) b.dir = 'rtl';
    var d = document.createElement('div');
    d.className = 'blk t-' + b.type;
    d.setAttribute('contenteditable', 'true');
    d.setAttribute('data-id', b.id);
    d.setAttribute('data-type', b.type);
    d.setAttribute('data-ph', PH[b.type] || '');
    d.setAttribute('spellcheck', 'false');
    if (b.dir === 'ltr') d.setAttribute('data-dir', 'ltr');
    d.textContent = b.text || '';
    return d;
  }

  function renderPaper() {
    var paper = $('#paper');
    var ep = curEp();
    if (!ep.blocks.length) {
      ep.blocks.push({ id: SP.uid(), type: 'scene', text: '', auto: true });
    }
    var frag = document.createDocumentFragment();
    ep.blocks.forEach(function (b) { frag.appendChild(blockEl(b)); });
    paper.innerHTML = '';
    paper.appendChild(frag);
    applyNumbers();
    syncTools();
  }

  function applyNumbers() {
    var an = A.an;
    if (!an) return;
    var d = A.project.settings.digits === 'ar';
    var showFs = A.project.settings.showFrench !== false;
    $$('#paper .blk').forEach(function (el) {
      var info = an.byBlock[el.getAttribute('data-id')];
      if (el.getAttribute('data-type') === 'scene') {
        el.setAttribute('data-num', info && info.sceneNum ? SP.num(info.sceneNum, d) : '');
        el.classList.toggle('is-fs', !!(showFs && info && info.fsNum === 1 && info.sceneNum));
      } else {
        el.removeAttribute('data-num');
        el.classList.remove('is-fs');
      }
      if (A.filter) {
        var b = blockById(el.getAttribute('data-id'));
        var key = b && b.type === 'character' ? SP.normName(b.text) : null;
        var mine = false;
        if (A.filter) {
          var i = indexOfBlock(b ? b.id : '');
          var j = i;
          if (b && b.type === 'character') mine = SP.normName(b.text) === A.filter || (A.project.merges || {})[SP.normName(b.text)] === A.filter;
          if (b && (b.type === 'dialogue' || b.type === 'parenthetical')) {
            for (var k = i - 1; k >= 0; k--) {
              var prev = blocksOf()[k];
              if (prev.type === 'character') {
                var pk = (A.project.merges || {})[SP.normName(prev.text)] || SP.normName(prev.text);
                mine = pk === A.filter;
                break;
              }
              if (prev.type === 'scene' || prev.type === 'action') break;
            }
          }
        }
        el.classList.toggle('is-mine', !!mine);
        el.classList.toggle('is-dim', !!A.filter && !mine);
      } else {
        el.classList.remove('is-mine', 'is-dim');
      }
    });
  }

  function renderEpBar() {
    var bar = $('#epbar');
    if (A.project.kind !== 'series') { bar.hidden = true; bar.innerHTML = ''; return; }
    bar.hidden = false;
    var html = '';
    A.project.episodes.forEach(function (ep, i) {
      html += '<button type="button" data-act="switch-ep" data-ep="' + esc(ep.id) + '" aria-pressed="' + (ep.id === A.epId) + '">' +
        esc(ep.title || ('الحلقة ' + (i + 1))) + '</button>';
    });
    html += '<button type="button" class="sp-ep-add" data-act="add-ep">+ حلقة</button>';
    bar.innerHTML = html;
  }

  function renderTools() {
    var d = A.project.settings.digits === 'ar';
    var html = '';
    SP.TYPES.forEach(function (t) {
      html += '<button type="button" data-act="set-type" data-type="' + t + '" aria-pressed="false">' + SP.LABEL[t] + '</button>';
    });
    $('#tools-btns').innerHTML = html;
    syncTools();
  }

  function syncTools() {
    var el = document.activeElement && document.activeElement.closest ? document.activeElement.closest('.blk') : null;
    var type = el ? el.getAttribute('data-type') : null;
    $$('#tools-btns button').forEach(function (b) {
      b.setAttribute('aria-pressed', b.getAttribute('data-type') === type ? 'true' : 'false');
    });
    $('#btn-dir').textContent = el && el.getAttribute('data-dir') === 'ltr' ? 'اتجاه: لاتيني' : 'اتجاه السطر';
  }

  function renderBdBar() {
    var bar = $('#bdbar');
    var an = A.an;
    if (!an || !an.breakdown.total) { bar.innerHTML = '<span class="bd-chip">التفكيك هيبدأ مع أول عنوان مشهد</span>'; return; }
    var bd = an.breakdown, d = A.project.settings.digits === 'ar';
    var chips = [
      [SP.num(bd.total, d) + ' مشهد', 'bd'],
      ['داخلي ' + SP.num(bd.m.int_day + bd.m.int_night, d), 'bd'],
      ['خارجي ' + SP.num(bd.m.ext_day + bd.m.ext_night, d), 'bd'],
      ['ليل ' + SP.num(bd.night, d), 'bd'],
      [SP.num(bd.locationList.length, d) + ' مكان', 'bd'],
      ['≈ ' + SP.num(Math.max(1, an.totals.pages), d) + ' صفحة', 'bd']
    ];
    var un = bd.unstatedIo.length + bd.unstatedTime.length + bd.unstatedPlace.length;
    if (un) chips.push([SP.num(un, d) + ' غير مكتمل', 'bd-warn']);
    bar.innerHTML = chips.map(function (c) {
      return '<button type="button" class="bd-chip" data-act="open-tab" data-tab="bd" style="cursor:pointer' +
        (c[1] === 'bd-warn' ? ';border-color:#d9bf9a;background:#fdf6ec;color:#8a5a22' : '') + '">' + c[0] + '</button>';
    }).join('');
  }

  function renderPanels() {
    var an = A.an;
    if (!an) return;
    var html = '';
    if (A.tab === 'bd') html = SPP.breakdown(A, an);
    else if (A.tab === 'chars') html = SPP.characters(A, an);
    else if (A.tab === 'scenes') html = SPP.scenes(A, an);
    else html = SPPX.table(A, an);
    $('#panels').innerHTML = html;
    $$('#tabs button').forEach(function (b) {
      b.setAttribute('aria-selected', b.getAttribute('data-tab') === A.tab ? 'true' : 'false');
    });
  }

  function renderBar() {
    var inp = $('#proj-title');
    if (inp.value !== (A.project.title || '')) inp.value = A.project.title || '';
    $$('#kind button').forEach(function (b) {
      b.setAttribute('aria-pressed', b.getAttribute('data-kind') === A.project.kind ? 'true' : 'false');
    });
  }

  function renderAll() {
    renderBar();
    renderEpBar();
    renderTools();
    renderPaper();
    renderPanels();
    renderBdBar();
  }

  /* ---------- الحساب ---------- */

  function recompute() {
    A.an = SP.analyse(A.project);
    applyNumbers();
    renderPanels();
    renderBdBar();
  }

  function scheduleStats() {
    clearTimeout(A.statTimer);
    A.statTimer = setTimeout(recompute, 220);
  }

  /* ---------- المؤشر ---------- */

  function caretOffset(el) {
    var sel = window.getSelection();
    if (!sel || !sel.rangeCount) return 0;
    var r = sel.getRangeAt(0).cloneRange();
    var pre = document.createRange();
    pre.selectNodeContents(el);
    pre.setEnd(r.endContainer, r.endOffset);
    return pre.toString().length;
  }

  function setCaret(el, pos) {
    el.focus();
    var sel = window.getSelection();
    var r = document.createRange();
    var node = el.firstChild;
    if (!node) { r.setStart(el, 0); r.collapse(true); }
    else {
      var len = (node.textContent || '').length;
      r.setStart(node, Math.min(pos == null ? len : pos, len));
      r.collapse(true);
    }
    sel.removeAllRanges();
    sel.addRange(r);
  }

  function caretAtStart(el) {
    var sel = window.getSelection();
    if (!sel || !sel.rangeCount) return true;
    return caretOffset(el) === 0;
  }

  function caretAtEnd(el) {
    return caretOffset(el) >= (el.textContent || '').length;
  }

  function focusBlock(id, where) {
    var el = $('#paper .blk[data-id="' + id + '"]');
    if (!el) return;
    el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    setCaret(el, where === 'end' ? (el.textContent || '').length : 0);
    A.activeId = id;
  }

  function focusSibling(el, dir) {
    var sib = dir < 0 ? el.previousElementSibling : el.nextElementSibling;
    if (sib && sib.classList.contains('blk')) setCaret(sib, dir < 0 ? (sib.textContent || '').length : 0);
  }

  /* ---------- تعديل ---------- */

  function autoType(el, b) {
    if (b.auto === false) return;
    var t = b.text || '';
    if (!t.trim()) return;
    var next = b.type;
    if (SP.looksScene(t)) next = 'scene';
    else if (SP.looksTransition(t) && (b.type === 'action' || b.type === 'shot')) next = 'transition';
    else if (SP.looksShot(t) && b.type === 'action') next = 'shot';
    if (next !== b.type) setType(b, next, el);
  }

  function setType(b, type, el) {
    b.type = type;
    el = el || $('#paper .blk[data-id="' + b.id + '"]');
    if (!el) return;
    el.className = 'blk t-' + type;
    el.setAttribute('data-type', type);
    el.setAttribute('data-ph', PH[type] || '');
    syncTools();
  }

  function insertBlock(afterId, block, focus) {
    var bs = blocksOf();
    var i = afterId ? indexOfBlock(afterId) : bs.length - 1;
    bs.splice(i + 1, 0, block);
    var el = blockEl(block);
    var after = afterId ? $('#paper .blk[data-id="' + afterId + '"]') : $('#paper .blk:last-child');
    if (after && after.parentNode) after.parentNode.insertBefore(el, after.nextSibling);
    else $('#paper').appendChild(el);
    if (focus !== false) setCaret(el, 0);
    return el;
  }

  function onEnter(el, b) {
    var txt = el.textContent || '';
    if (!txt.trim()) {
      /* سطر فاضي: الحوار اللي بعده شخصية، والحركة تفضل حركة */
      if (b.type === 'dialogue') { setType(b, 'character', el); return; }
      if (b.type === 'character') { setType(b, 'action', el); return; }
    }
    var off = caretOffset(el);
    var before = txt.slice(0, off);
    var after = txt.slice(off);
    b.text = before;
    el.textContent = before;
    var nextType = SP.nextType(b.type, !before.trim());
    var nb = { id: SP.uid(), type: nextType, text: after, auto: true };
    insertBlock(b.id, nb);
    scheduleStats();
    scheduleSave();
  }

  function cycleType(el, b, dir) {
    setType(b, SP.cycleType(b.type, dir), el);
    b.auto = false;
    scheduleStats();
    scheduleSave();
  }

  function removeBlock(b) {
    var bs = blocksOf();
    if (bs.length <= 1) { b.text = ''; renderPaper(); setCaret($('#paper .blk'), 0); return; }
    var i = indexOfBlock(b.id);
    var prev = bs[i - 1];
    bs.splice(i, 1);
    var el = $('#paper .blk[data-id="' + b.id + '"]');
    if (el) el.remove();
    if (prev) {
      var pel = $('#paper .blk[data-id="' + prev.id + '"]');
      if (pel) setCaret(pel, (pel.textContent || '').length);
    }
    scheduleStats();
    scheduleSave();
  }

  /* ---------- أحداث الورقة ---------- */

  function onPaperInput(e) {
    var el = e.target.closest('.blk');
    if (!el) return;
    var b = blockById(el.getAttribute('data-id'));
    if (!b) return;
    var txt = (el.innerText || '').replace(/\u00a0/g, ' ');
    if (/\n/.test(txt)) {
      /* لصق بسطر جديد جوه العنصر: بنقسّمه عناصر */
      var parts = txt.split(/\n+/).filter(function (x) { return x.trim(); });
      b.text = parts[0] || '';
      el.textContent = b.text;
      var last = b;
      parts.slice(1).forEach(function (p) {
        var nb = { id: SP.uid(), type: SP.nextType(last.type, false), text: p, auto: true };
        insertBlock(last.id, nb, false);
        last = nb;
      });
      setCaret($('#paper .blk[data-id="' + last.id + '"]'), (last.text || '').length);
      autoType(el, b);
      scheduleStats();
      scheduleSave();
      return;
    }
    if (b.type === 'parenthetical') {
      var cleaned = txt.replace(/^[\s\(（]+/, '').replace(/[\s\)）]+$/, '');
      if (cleaned !== txt) { b.text = cleaned; el.textContent = cleaned; setCaret(el, cleaned.length); }
      else b.text = txt;
    } else {
      b.text = txt;
    }
    autoType(el, b);
    scheduleStats();
    scheduleSave();
  }

  function onPaperKeyDown(e) {
    var el = e.target.closest('.blk');
    if (!el) return;
    var b = blockById(el.getAttribute('data-id'));
    if (!b) return;

    if ((e.ctrlKey || e.metaKey) && (e.key === 's' || e.key === 'S')) { e.preventDefault(); saveNow(); return; }

    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); onEnter(el, b); return; }

    if (e.key === 'Tab') { e.preventDefault(); cycleType(el, b, e.shiftKey ? -1 : 1); return; }

    if (e.key === 'Backspace' && !(el.textContent || '').length) { e.preventDefault(); removeBlock(b); return; }

    if (e.key === 'ArrowUp' && caretAtStart(el)) { e.preventDefault(); focusSibling(el, -1); return; }
    if (e.key === 'ArrowDown' && caretAtEnd(el)) { e.preventDefault(); focusSibling(el, 1); return; }
  }

  function onPaperPaste(e) {
    var el = e.target.closest('.blk');
    if (!el) return;
    e.preventDefault();
    var text = (e.clipboardData || window.clipboardData).getData('text/plain');
    if (!text) return;
    var b = blockById(el.getAttribute('data-id'));

    if (!/\r?\n/.test(text)) {
      var off = caretOffset(el);
      var t = el.textContent || '';
      b.text = t.slice(0, off) + text + t.slice(off);
      el.textContent = b.text;
      setCaret(el, off + text.length);
      autoType(el, b);
      scheduleStats();
      scheduleSave();
      return;
    }

    var known = (A.an ? A.an.charList.map(function (c) { return c.name; }) : []);
    var parsed = SP.parseText(text, known);
    if (!parsed.length) return;

    var bs = blocksOf();
    var at = indexOfBlock(b.id);
    if (!(el.textContent || '').trim()) {
      bs.splice.apply(bs, [at, 1].concat(parsed));
      renderPaper();
      focusBlock(parsed[parsed.length - 1].id, 'end');
    } else {
      bs.splice.apply(bs, [at + 1, 0].concat(parsed));
      renderPaper();
      focusBlock(parsed[parsed.length - 1].id, 'end');
    }
    toast('اتحوّل لـ ' + SP.num(parsed.length, A.project.settings.digits === 'ar') + ' عنصر');
    scheduleStats();
    scheduleSave();
  }

  /* ---------- لوحة ---------- */

  function patchSlug(blockId, patch) {
    var b = blockById(blockId);
    if (!b) return;
    var s = SP.parseSlug(b.text);
    if (patch.io) s.io = patch.io;
    if (patch.time) s.time = patch.time;
    if (patch.place != null) s.place = patch.place;
    b.text = SP.buildSlug(s);
    var el = $('#paper .blk[data-id="' + blockId + '"]');
    if (el) el.textContent = b.text;
    recompute();
    scheduleSave();
  }

  function mergeChars(a, b) {
    if (!A.project.merges) A.project.merges = {};
    A.project.merges[a] = b;
    recompute();
    scheduleSave();
    toast('اتدمجوا');
  }

  function renameChar(key, newName) {
    var bs = blocksOf();
    var n = 0;
    bs.forEach(function (bl) {
      if (bl.type === 'character' && SP.normName(bl.text) === key) { bl.text = newName; n++; }
    });
    renderPaper();
    recompute();
    scheduleSave();
    toast('اتغيّر في ' + SP.num(n, A.project.settings.digits === 'ar') + ' سطر');
  }

  function onPanelsClick(e) {
    var t = e.target.closest('[data-act]');
    if (!t) return;
    var act = t.getAttribute('data-act');

    if (act === 'focus-block') { focusBlock(t.getAttribute('data-id'), 'start'); if (window.innerWidth <= 900) toggleSide(false); return; }
    if (act === 'fix-io') { patchSlug(t.getAttribute('data-id'), { io: t.getAttribute('data-val') }); return; }
    if (act === 'fix-time') { patchSlug(t.getAttribute('data-id'), { time: t.getAttribute('data-val') }); return; }
    if (act === 'char-toggle') {
      var key = t.getAttribute('data-key');
      if (e.target.closest('[data-act="char-rename"]')) return;
      A.filter = A.filter === key ? null : key;
      applyNumbers();
      renderPanels();
      return;
    }
    if (act === 'char-rename') {
      e.stopPropagation();
      var k = t.getAttribute('data-key');
      var row = t.closest('.ch-name');
      var cur = row ? row.textContent.replace('✎', '').trim() : '';
      var inp = document.createElement('input');
      inp.className = 'ch-ren-in';
      inp.value = cur;
      row.innerHTML = '';
      row.appendChild(inp);
      inp.focus();
      inp.select();
      function done(ok) {
        var v = inp.value.trim();
        if (ok && v && v !== cur) renameChar(k, v);
        else renderPanels();
      }
      inp.addEventListener('keydown', function (ev) {
        if (ev.key === 'Enter') { ev.preventDefault(); done(true); }
        if (ev.key === 'Escape') done(false);
      });
      inp.addEventListener('blur', function () { done(false); });
      return;
    }
    if (act === 'merge') { mergeChars(t.getAttribute('data-a'), t.getAttribute('data-b')); return; }
    if (act === 'dismiss') {
      if (!A.project.decided) A.project.decided = {};
      var a = t.getAttribute('data-a'), b = t.getAttribute('data-b');
      A.project.decided[a + '|' + b] = 1;
      A.an.suggestions = A.an.suggestions.filter(function (s) {
        return !(s.a.key === a && s.b.key === b) && !(s.a.key === b && s.b.key === a);
      });
      renderPanels();
      scheduleSave();
      return;
    }
    if (act === 'ep-filter') { A.epFilter = A.epFilter === t.getAttribute('data-ep') ? null : t.getAttribute('data-ep'); renderPanels(); return; }
    if (act === 'add-row') {
      var epId = t.getAttribute('data-ep');
      A.project.series.rows.push({ id: SP.uid('r'), epId: epId, io: '', place: '', time: '', chars: '', summary: '', pages: '' });
      renderPanels();
      var cells = $$('#panels .tbl td [contenteditable]');
      if (cells.length) { var last = cells[cells.length - 5]; if (last) last.focus(); }
      scheduleSave();
      return;
    }
    if (act === 'del-row') {
      var id = t.getAttribute('data-id');
      A.project.series.rows = A.project.series.rows.filter(function (r) { return r.id !== id; });
      renderPanels();
      scheduleSave();
      return;
    }
    if (act === 'add-ep') { addEpisode(); return; }
    if (act === 'csv') { SPPX.csv(A); return; }
    if (act === 'open-tab') { setTab(t.getAttribute('data-tab')); return; }
  }

  function addEpisode() {
    var n = A.project.episodes.length + 1;
    var ep = { id: SP.uid('e'), title: 'الحلقة ' + n, logline: '', blocks: [{ id: SP.uid(), type: 'scene', text: '', auto: true }] };
    A.project.episodes.push(ep);
    A.epId = ep.id;
    renderAll();
    focusBlock(ep.blocks[0].id, 'end');
    scheduleSave();
  }

  function setTab(tab) {
    A.tab = tab;
    renderPanels();
  }

  function toggleSide(open) {
    var side = $('#side');
    var btn = $('#btn-side');
    var isOpen = open == null ? !side.classList.contains('is-open') : open;
    side.classList.toggle('is-open', isOpen);
    btn.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
  }

  /* ---------- النافذة ---------- */

  function openSheet(kind) {
    A.sheet = kind;
    var body = $('#sheet-body');
    var title = 'تصدير';
    if (kind === 'proof') { title = 'تدقيق لغوي'; body.innerHTML = '<p class="pr-note">بنجهّز…</p>'; if (root.SPPRF) root.SPPRF.openWriterSheet(A); return; }
    if (kind === 'export') { title = 'تصدير'; body.innerHTML = SPPX.sheetExport(A); }
    else if (kind === 'projects') { title = 'مشاريعي'; body.innerHTML = SPPX.sheetProjects(A); }
    else { title = 'إعدادات المشروع'; body.innerHTML = SPPX.sheetSettings(A); }
    $('#sheet-title').textContent = title;
    $('#sheet').hidden = false;
  }

  function closeSheet() { $('#sheet').hidden = true; A.sheet = null; }

  /* صفحة الطباعة: بنقسّم السيناريو صفحات بنفسه، عشان كل صفحة يبقى ليها
     تذييل فيه ختم الدار ورقم الصفحة. وبعد الرسم بنقيس الارتفاع الحقيقي
     وننقل السطر الزايد للصفحة اللي بعدها، فالعدد ما يغلطش. */
  var PG_AVAIL = 700;   /* ارتفاع الصفحة بالنقط: A4 ناقص هامش ٢٫٤ سم */

  function pageEl() {
    var sec = document.createElement('section');
    sec.className = 'pg';
    var body = document.createElement('div');
    body.className = 'pg-body';
    var foot = document.createElement('div');
    foot.className = 'pg-foot';
    foot.innerHTML = '<span class="stamp" dir="ltr">' +
      '<img class="stamp-mark" src="mark-stamp.png" alt="" width="304" height="402">' +
      '<span class="stamp-t">' + esc(SP.STAMP) + '</span></span>' +
      '<span class="pn" dir="ltr"></span>';
    sec.appendChild(body);
    sec.appendChild(foot);
    return sec;
  }

  function printBlock(b, num) {
    var d = document.createElement('div');
    d.className = 'blk t-' + b.type;
    if (b.dir === 'ltr') d.setAttribute('dir', 'ltr');
    if (b.type === 'scene') {
      var n = document.createElement('span');
      n.className = 'pnum';
      n.textContent = String(num);
      d.appendChild(n);
    }
    d.appendChild(document.createTextNode(String(b.text || '')));
    return d;
  }

  function renumber(root) {
    var pages = $$('.pg', root);
    pages.forEach(function (pg, i) {
      var pn = pg.querySelector('.pn');
      if (pn) pn.textContent = (i + 1) + ' / ' + pages.length;
    });
  }

  /* لو صفحة طلعت أطول من الورقة، آخر سطر بينها بينزل للصفحة اللي بعدها */
  function rebalance(root) {
    var guard = 0;
    var pages = $$('.pg', root);
    for (var i = 0; i < pages.length; i++) {
      var pg = pages[i];
      var body = pg.querySelector('.pg-body');
      var foot = pg.querySelector('.pg-foot');
      var avail = PG_AVAIL - (foot ? foot.offsetHeight : 0) - 4;
      body.style.maxHeight = avail + 'pt';
      while (body.scrollHeight > body.clientHeight + 1 && body.children.length > 1 && guard++ < 300) {
        var next = pages[i + 1];
        if (!next) { next = pageEl(); pg.parentNode.appendChild(next); pages.push(next); }
        var nb = next.querySelector('.pg-body');
        nb.insertBefore(body.lastElementChild, nb.firstChild);
      }
      /* لو سطر واحد أطول من صفحة، منقصوصش نص: بنسيب الصفحة تمد */
      if (body.scrollHeight > body.clientHeight + 1) {
        body.style.overflow = 'visible';
        body.style.maxHeight = 'none';
      }
    }
  }

  function buildPrint() {
    var root = $('#print-root');
    if (!root) {
      root = document.createElement('div');
      root.id = 'print-root';
      $('#paper-wrap').appendChild(root);
    }
    var p = A.project;
    var eps = SP.episodeOf(p);
    root.innerHTML = '';

    var title = pageEl();
    title.querySelector('.pg-body').innerHTML = '<div class="pg-title"><h1>' + esc(p.title || 'بلا عنوان') + '</h1>' +
      '<p>' + esc([p.author, p.draft, p.date].filter(Boolean).join(' · ')) + '</p></div>';
    root.appendChild(title);

    eps.forEach(function (ep, i) {
      var sceneNo = 0;
      SP.paginate(ep.blocks || []).forEach(function (pg, pi) {
        var sec = pageEl();
        var body = sec.querySelector('.pg-body');
        if (pi === 0 && p.kind === 'series') {
          var h = document.createElement('div');
          h.className = 'pg-ep';
          h.textContent = ep.title || ('الحلقة ' + (i + 1));
          body.appendChild(h);
        }
        pg.blocks.forEach(function (b) {
          if (b.type === 'scene') sceneNo++;
          body.appendChild(printBlock(b, sceneNo));
        });
        root.appendChild(sec);
      });
    });

    /* الصور لازم تكون محمّلة قبل القياس، وإلا ارتفاع التذييل يتحسب غلط */
    var imgs = $$('img', root);
    var ready = Promise.all(imgs.map(function (im) {
      return im.decode ? im.decode().catch(function () {}) : Promise.resolve();
    }));
    return ready.then(function () {
      rebalance(root);
      renumber(root);
      return root;
    });
  }

  function printNow() {
    buildPrint().then(function () {
      setTimeout(function () { window.print(); }, 80);
    });
  }

  function dl(fmt) {
    var p = A.project;
    var name = SPPX.safeName(p.title);
    if (fmt === 'txt') SPPX.download(name + '.txt', SP.plain(p), 'text/plain;charset=utf-8');
    if (fmt === 'fountain') SPPX.download(name + '.fountain', SP.fountain(p), 'text/plain;charset=utf-8');
    if (fmt === 'fdx') SPPX.download(name + '.fdx', SP.fdx(p), 'application/xml;charset=utf-8');
    if (fmt === 'docx') {
      var bytes = root.SP_DOCX.build({
        project: p, episodes: p.episodes, numbering: p.settings.numberScenes !== false,
        stamp: SP.STAMP, mark: root.SPMARK && root.SPMARK.bytes
      });
      SPPX.download(name + '.docx', bytes, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    }
    if (fmt === 'html') SPPX.download(name + '.html', SPPX.htmlDoc(p), 'text/html;charset=utf-8');
    if (fmt === 'json') {
      SPPX.download(name + ' - مشروع.json', JSON.stringify(p, null, 1), 'application/json');
    }
    toast('اتنزّل');
  }

  function importFile() {
    var inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = '.json,.txt,.fountain,.fdx,text/plain,application/json';
    inp.addEventListener('change', function () {
      var f = inp.files && inp.files[0];
      if (!f) return;
      var r = new FileReader();
      r.onload = function () {
        var txt = String(r.result || '');
        if (/\.json$/i.test(f.name)) {
          try {
            var p = JSON.parse(txt);
            if (!p.episodes) throw new Error('bad');
            p.id = p.id || SP.uid('p');
            A.projects[p.id] = p;
            A.project = p;
            A.epId = p.episodes[0].id;
            if (!p.settings) p.settings = { digits: 'lat', numberScenes: true, showFrench: true };
            renderAll();
            recompute();
            saveNow();
            toast('اتفتح');
          } catch (e) { toast('الملف ده مش ملف مشروع'); }
          return;
        }
        var parsed = SP.parseText(txt);
        if (!parsed.length) { toast('مفيش نص في الملف'); return; }
        A.project = SP.newProject('film');
        A.project.title = f.name.replace(/\.[^.]+$/, '');
        A.project.episodes[0].blocks = parsed;
        A.projects[A.project.id] = A.project;
        A.epId = A.project.episodes[0].id;
        renderAll();
        recompute();
        saveNow();
        toast('اتفتح ' + SP.num(parsed.length, A.project.settings.digits === 'ar') + ' عنصر');
      };
      r.readAsText(f, 'utf-8');
    });
    inp.click();
  }

  function onSheetClick(e) {
    var t = e.target.closest('[data-act]');
    if (!t) return;
    var act = t.getAttribute('data-act');
    if (act === 'dl-pdf') { closeSheet(); printNow(); return; }
    if (act === 'dl-txt') { dl('txt'); closeSheet(); return; }
    if (act === 'dl-html') { dl('html'); closeSheet(); return; }
    if (act === 'dl-fountain') { dl('fountain'); closeSheet(); return; }
    if (act === 'dl-fdx') { dl('fdx'); closeSheet(); return; }
    if (act === 'dl-docx') { dl('docx'); closeSheet(); return; }
    if (act === 'proj-export') { dl('json'); return; }
    if (act === 'proj-new') {
      var p = SP.newProject(A.project.kind);
      A.projects[p.id] = p;
      A.project = p;
      A.epId = p.episodes[0].id;
      A.filter = null;
      renderAll();
      recompute();
      saveNow();
      closeSheet();
      return;
    }
    if (act === 'proj-open') {
      var id = t.getAttribute('data-id');
      if (A.projects[id]) {
        A.project = A.projects[id];
        A.epId = A.project.episodes[0].id;
        A.filter = null;
        renderAll();
        recompute();
        saveNow();
        closeSheet();
      }
      return;
    }
    if (act === 'proj-del') {
      var did = t.getAttribute('data-id');
      if (Object.keys(A.projects).length <= 1) { toast('مشروع واحد على الأقل'); return; }
      delete A.projects[did];
      if (A.project.id === did) {
        var k = Object.keys(A.projects)[0];
        A.project = A.projects[k];
        A.epId = A.project.episodes[0].id;
      }
      renderAll();
      recompute();
      saveNow();
      openSheet('projects');
      return;
    }
    if (act === 'proj-import') { closeSheet(); importFile(); return; }
  }

  function onSheetInput(e) {
    var t = e.target.closest('[data-set]');
    if (!t) return;
    var k = t.getAttribute('data-set');
    var v = t.value;
    if (k === 'digits') A.project.settings.digits = v;
    else if (k === 'numberScenes') A.project.settings.numberScenes = v === '1';
    else if (k === 'showFrench') A.project.settings.showFrench = v === '1';
    else A.project[k] = v;
    renderBar();
    recompute();
    renderPaper();
    scheduleSave();
  }

  /* ---------- الجدول ---------- */

  function onPanelInput(e) {
    var cell = e.target.closest('[contenteditable][data-row]');
    if (cell) {
      var id = cell.getAttribute('data-row');
      var col = cell.getAttribute('data-col');
      var row = (A.project.series.rows || []).filter(function (r) { return r.id === id; })[0];
      if (row) {
        row[col] = cell.innerText.replace(/\u00a0/g, ' ').replace(/\n/g, ' ').trim();
        scheduleSave();
      }
      return;
    }
    var epf = e.target.closest('[data-epf]');
    if (epf) {
      var epId = epf.getAttribute('data-ep');
      var field = epf.getAttribute('data-epf');
      var ep = A.project.episodes.filter(function (x) { return x.id === epId; })[0];
      if (ep) {
        ep[field] = epf.value;
        if (field === 'title') { renderEpBar(); renderBdBar(); }
        scheduleSave();
      }
    }
  }

  /* ---------- التشغيل ---------- */

  function seedDemo() {
    var p = SP.newProject('film');
    p.title = 'ليلة في الجمرك';
    p.author = 'هاني الفرماوي';
    p.draft = 'المسودة الثانية';
    var B = function (t, x) { return { id: SP.uid(), type: t, text: x }; };
    p.episodes[0].blocks = [
      B('scene', 'داخلي - مكتب الجمرك - ليل'),
      B('action', 'مكتب ضيق، لمبة نيون بتوشوش. سعيد قاعد ورا مكتب مليان أوراق، قصاده عبد ربه واقف شايل ملف.'),
      B('character', 'سعيد'),
      B('dialogue', 'الورق ده واقف من تلات شهور. مش هيمشي النهارده كمان.'),
      B('character', 'عبد ربه'),
      B('parenthetical', 'بيقلب الملف'),
      B('dialogue', 'الورق مش مشكلة يا باشمهندس. المشكلة في اللي مكتوب فيه.'),
      B('character', 'سعيد'),
      B('dialogue', 'اقرا اللي مكتوب بصوت عالي.'),
      B('character', 'عبد ربه'),
      B('dialogue', 'شحنة Dr. Watson، تلاتين كرتونة، ومفيش مستند ملكية.'),
      B('character', 'نعيمة'),
      B('dialogue', 'والست نعيمة اللي واقفة على الباب دي؟ مالهاش اسم هنا؟'),
      B('transition', 'قطع إلى'),
      B('scene', 'خارجي - رصيف الميناء - فجر'),
      B('action', 'الشمس بتطلع على حديد بارد، والعربيات واقفة في طابور.'),
      B('character', 'سعيد'),
      B('dialogue', 'كل حاجة ليها اسم. حتى الحديد.'),
      B('scene', 'داخلي - مكتب الجمرك - نهار'),
      B('action', 'نفس المكتب، لكن الشمس داخلة من الشباك، والأوراق اتحركت من مكانها.'),
      B('character', 'عبد ربه'),
      B('dialogue', 'النهارده فيه تفتيش من الوزارة.'),
      B('scene', 'داخلي - مكتب الجمرك'),
      B('action', 'الملف على المكتب، مفتوح على آخر ورقة.'),
      B('scene', 'خارجي - الشارع - ليل'),
      B('character', 'سعيد'),
      B('dialogue', 'الليل مش بيسيب حاجة مستخبية.'),
      B('scene', 'مونتاج - شوارع المدينة - ليل'),
      B('action', 'لقطات متتابعة: عربيات، شبابيك مقفولة، لمبات بتطفي.'),
      B('scene', 'داخلي/خارجي - العربية - مستمر'),
      B('action', 'سعيد بيسوق، والكاميرا معاه على الكرسي اللي جنبه.')
    ];
    A.project = p;
    A.projects[p.id] = p;
    A.epId = p.episodes[0].id;
  }

  function init() {
    loadAll();

    var q = new URLSearchParams(location.search);
    if (q.get('demo') === '1') {
      seedDemo();
      saveNow();
    }
    if (q.get('tab')) A.tab = q.get('tab');
    if (q.get('clean') === '1') { $('#intro').hidden = true; }

    A.an = SP.analyse(A.project);
    renderAll();
    setSave('محفوظ');

    /* مشروع فاضي: المؤشر على أول سطر، عشان الغوست يوري النوع المطلوب */
    var anyText = A.project.episodes.some(function (e) {
      return (e.blocks || []).some(function (b) { return String(b.text || '').trim(); });
    });
    if (!anyText) {
      var first = $('#paper .blk');
      if (first) setTimeout(function () { setCaret(first, 0); }, 60);
    }

    $('#proj-title').addEventListener('input', function (e) {
      A.project.title = e.target.value;
      scheduleSave();
    });

    $('#kind').addEventListener('click', function (e) {
      var b = e.target.closest('button[data-kind]');
      if (!b) return;
      var kind = b.getAttribute('data-kind');
      if (kind === A.project.kind) return;
      A.project.kind = kind;
      if (kind === 'series' && A.project.episodes.length === 1 && !A.project.episodes[0].title) {
        A.project.episodes[0].title = 'الحلقة 1';
      }
      if (!A.project.series) A.project.series = { rows: [] };
      renderAll();
      recompute();
      scheduleSave();
    });

    $('#paper').addEventListener('input', onPaperInput);
    $('#paper').addEventListener('keydown', onPaperKeyDown);
    $('#paper').addEventListener('paste', onPaperPaste);
    $('#paper').addEventListener('focusin', function (e) {
      var el = e.target.closest('.blk');
      if (el) A.activeId = el.getAttribute('data-id');
      syncTools();
    });
    $('#paper').addEventListener('click', function () { syncTools(); });

    $('#tools-btns').addEventListener('click', function (e) {
      var b = e.target.closest('button[data-type]');
      if (!b) return;
      var id = A.activeId;
      var bl = id ? blockById(id) : null;
      var el = id ? $('#paper .blk[data-id="' + id + '"]') : null;
      if (!bl || !el) { toast('اختار سطر الأول'); return; }
      setType(bl, b.getAttribute('data-type'), el);
      bl.auto = false;
      el.focus();
      scheduleStats();
      scheduleSave();
    });

    $('#btn-dir').addEventListener('click', function () {
      var id = A.activeId;
      var bl = id ? blockById(id) : null;
      var el = id ? $('#paper .blk[data-id="' + id + '"]') : null;
      if (!bl || !el) return;
      if (bl.dir === 'ltr') { delete bl.dir; el.removeAttribute('data-dir'); }
      else { bl.dir = 'ltr'; el.setAttribute('data-dir', 'ltr'); }
      syncTools();
      scheduleSave();
    });

    $('#btn-insert-scene').addEventListener('click', function () {
      var nb = { id: SP.uid(), type: 'scene', text: '', auto: false };
      insertBlock(A.activeId, nb);
      recompute();
      scheduleSave();
    });

    $('#btn-export').addEventListener('click', function () { openSheet('export'); });
    var bp = $('#btn-proof');
    if (bp) bp.addEventListener('click', function () { openSheet('proof'); });
    $('#btn-projects').addEventListener('click', function () { openSheet('projects'); });
    $('#btn-side').addEventListener('click', function () { toggleSide(); });
    $('#side-x').addEventListener('click', function () { toggleSide(false); });
    $('#sheet-x').addEventListener('click', closeSheet);
    $('#sheet').addEventListener('click', function (e) { if (e.target.id === 'sheet') closeSheet(); });
    $('#sheet-body').addEventListener('click', onSheetClick);
    $('#sheet-body').addEventListener('change', onSheetInput);
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !$('#sheet').hidden) closeSheet(); });

    $('#tabs').addEventListener('click', function (e) {
      var b = e.target.closest('button[data-tab]');
      if (b) setTab(b.getAttribute('data-tab'));
    });

    $('#panels').addEventListener('click', onPanelsClick);
    $('#panels').addEventListener('input', onPanelInput);
    $('#panels').addEventListener('change', onPanelInput);
    $('#bdbar').addEventListener('click', function (e) {
      var b = e.target.closest('[data-tab]');
      if (b) { setTab(b.getAttribute('data-tab')); if (window.innerWidth <= 900) toggleSide(true); }
    });
    $('#epbar').addEventListener('click', function (e) {
      var b = e.target.closest('button');
      if (!b) return;
      if (b.getAttribute('data-act') === 'add-ep') { addEpisode(); return; }
      var ep = b.getAttribute('data-ep');
      if (ep) {
        A.epId = ep;
        renderEpBar();
        renderPaper();
        recompute();
      }
    });

    var introHidden = localStorage.getItem('sp:intro') === '0';
    if (introHidden) $('#intro').hidden = true;
    $('#intro-hide').addEventListener('click', function () {
      $('#intro').hidden = true;
      localStorage.setItem('sp:intro', '0');
    });

    if (q.get('panel') === '1' && window.innerWidth <= 900) toggleSide(true);
    if (q.get('print') === '1') buildPrint();

    /* العلامة: ملف الموقع نفسه، بنقراه مرة واحدة للوورد ولنسخة الويب */
    root.SPMARK = { bytes: null, dataUrl: null };
    fetch('mark-stamp.png').then(function (r) { return r.arrayBuffer(); }).then(function (buf) {
      root.SPMARK.bytes = new Uint8Array(buf);
      var fr = new FileReader();
      fr.onload = function () { root.SPMARK.dataUrl = String(fr.result); };
      fr.readAsDataURL(new Blob([buf], { type: 'image/png' }));
    }).catch(function () { /* من غير علامة لو الملف مش موجود */ });

    window.addEventListener('beforeunload', function () { saveNow(); });
    document.addEventListener('visibilitychange', function () { if (document.hidden) saveNow(); });

    /* من بره: للاختبار واللقطات */
    root.SPA = {
      state: A, render: renderAll, recompute: recompute, save: saveNow,
      setType: setType, insertBlock: insertBlock, focusBlock: focusBlock,
      seedDemo: seedDemo, openSheet: openSheet, setTab: setTab, analyse: function () { return A.an; },
      buildPrint: buildPrint,
      toggleSide: toggleSide
    };
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})(window);
