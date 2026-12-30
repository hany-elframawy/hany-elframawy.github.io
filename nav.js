/* قائمة الأقسام: طيّها على الموبايل فقط. بدون جافاسكربت تفضل القائمة ظاهرة زي ما هي. */
(function () {
  var html = document.documentElement;
  html.className += (html.className ? ' ' : '') + 'js';

  function init() {
    var nav = document.querySelector('.site-nav');
    if (!nav) return;
    var btn = nav.querySelector('.nav-btn');
    var panel = nav.querySelector('.nav-panel');
    if (!btn || !panel) return;

    function set(open) {
      nav.classList.toggle('is-open', open);
      btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    }

    btn.addEventListener('click', function (e) {
      e.preventDefault();
      set(!nav.classList.contains('is-open'));
    });

    panel.addEventListener('click', function (e) {
      if (e.target.closest('a')) set(false);
    });

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && nav.classList.contains('is-open')) {
        set(false);
        btn.focus();
      }
    });

    document.addEventListener('click', function (e) {
      if (nav.classList.contains('is-open') && !e.target.closest('.site-nav')) set(false);
    });

    var wide = window.matchMedia('(min-width: 761px)');
    function onWide() { if (wide.matches) set(false); }
    if (wide.addEventListener) wide.addEventListener('change', onWide);
    else if (wide.addListener) wide.addListener(onWide);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
