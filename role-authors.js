/* حلقة المؤلف: تربط اسم المؤلف بحسابه على الموقع، في أي صفحة فيها أسماء مؤلفين. */
(function () {
  var U = 'https://yjvwpdsirrdfumobttne.supabase.co';
  var K = 'sb_publishable_SVaffho9HRdfXtNFwbSePQ_ZhWsmi8J';
  var SELECTOR = '.shelf-card p.a, .cat-all-list li > span, .work-author';

  function run() {
    fetch(U + '/rest/v1/novels?select=author,owner_id&owner_id=not.is.null', {
      headers: { apikey: K, Authorization: 'Bearer ' + K }
    }).then(function (r) { return r.ok ? r.json() : []; }).then(function (rows) {
      var map = {};
      (rows || []).forEach(function (r) { if (r.author && r.owner_id) map[r.author.trim()] = r.owner_id; });
      var keys = Object.keys(map);
      if (!keys.length) return;
      var nodes = Array.prototype.slice.call(document.querySelectorAll(SELECTOR));
      nodes.forEach(function (n) {
        if (n.querySelector('.role-person')) return;
        var t = (n.textContent || '').trim();
        var owner = map[t];
        if (!owner) return;
        n.textContent = '';
        var w = document.createElement('span');
        w.className = 'role-person';
        w.setAttribute('data-user', owner);
        w.setAttribute('data-size', '26');
        w.innerHTML = '<span class="role-mark"></span><span class="role-person-txt"><span></span><span class="role-score" hidden></span></span>';
        n.appendChild(w);
        w.querySelector('.role-person-txt span').textContent = t;
      });
      if (window.SiteRole) window.SiteRole.paint(document);
    }).catch(function () {});
  }

  function start() { run(); setTimeout(run, 1500); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
