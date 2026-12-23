// The Robinson platform shell for pages outside the main app (the Briefs screen): the same top bar and sidebar, with every item going to its screen in the main app.
// Items and icons mirror the main app's sidebar (ui_reference/robinson_v4_index.html: sidebar(), MODS, ICN). The main app opens a screen from the page hash.
(function (root) {
  'use strict';
  var ICN = {
    menu: '<path d="M10 16H46M10 28H46M10 40H46"/>',
    home: '<path d="M8 26L28 8L48 26V48H8Z"/>',
    cal: '<rect x="8" y="12" width="40" height="36" rx="6"/><path d="M8 24H48M18 6V16M38 6V16"/>',
    act: '<circle cx="28" cy="28" r="21"/><path d="M28 15V28L37 34"/>',
    harness: '<rect x="8" y="8" width="17" height="17" rx="3"/><rect x="31" y="8" width="17" height="17" rx="3"/><rect x="8" y="31" width="17" height="17" rx="3"/><rect x="31" y="31" width="17" height="17" rx="3"/>',
    pm: '<path d="M8 8H28L48 28L28 48L8 28Z"/><circle cx="19" cy="19" r="3"/>',
    social: '<circle cx="14" cy="28" r="6"/><circle cx="42" cy="14" r="6"/><circle cx="42" cy="42" r="6"/><path d="M19 25L37 17M19 31L37 39"/>',
    comp: '<path d="M12 8V50M12 10H42L35 20L42 30H12"/>',
    perf: '<path d="M10 46V30M24 46V18M38 46V26M50 46V8"/>',
    rx: '<circle cx="28" cy="28" r="21"/><path d="M28 17V39M17 28H39"/>',
    out: '<path d="M22 8H10V48H22"/><path d="M24 28H50M40 17L51 28L40 39"/>'
  };
  // [label, icon, where it goes in the main app]. A page hash opens a screen there; stub: opens a module that is not built yet.
  var ITEMS = [
    ['Home', 'home', '/proto#home'], ['Calendar', 'cal', '/proto#cal'], ['Log', 'act', '/proto#activity'], ['Briefs', 'harness', null],
    'Modules',
    ['Brand Harness', 'harness', '/proto#harness'], ['Product Marketing', 'pm', '/proto#stub:Product%20Marketing'], ['Social Media', 'social', '/proto#sm'],
    ['Competition', 'comp', '/proto#stub:Competition'], ['Performance', 'perf', '/proto#stub:Performance'], ['Brand RX', 'rx', '/proto#stub:Brand%20RX']
  ];
  function svg(name, size) { return '<span class="ic"><svg width="' + size + '" height="' + size + '" viewBox="0 0 56 56" fill="none" stroke="currentColor" stroke-width="' + (size > 20 ? 2.6 : 3) + '" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + ICN[name] + '</svg></span>'; }
  function el(tag, cls, html) { var e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }

  // mount(target, { active: 'Briefs', clientName }) -> { setClient(name) }
  function mount(target, opts) {
    var open = false, wide = function () { return window.innerWidth >= 1180; };
    var scrim = el('div', 'pn-scrim'), side = el('nav', 'side'), top = el('div', 'top');
    side.setAttribute('aria-label', 'Main');
    side.appendChild(el('h1', null, 'Robinson'));
    ITEMS.forEach(function (it) {
      if (typeof it === 'string') { side.appendChild(el('div', 'grp', esc(it))); return; }
      var on = it[0] === opts.active, a = el('a', 'nav' + (on ? ' on' : ''), svg(it[1], 22) + esc(it[0]));
      a.href = it[2] || '#'; if (on) { a.setAttribute('aria-current', 'page'); a.addEventListener('click', function (e) { e.preventDefault(); set(false); }); }
      side.appendChild(a);
    });
    var so = el('button', 'nav so', svg('out', 22) + 'Sign out'); so.type = 'button'; so.disabled = true; so.title = 'Available when accounts are added'; side.appendChild(so);
    var burger = el('button', 'rb', svg('menu', 20)); burger.type = 'button';
    var chip = el('span', 'rb pn-client', esc(opts.clientName || ''));
    top.appendChild(burger); top.appendChild(el('span', 'sp')); top.appendChild(chip);
    function set(v) { open = v; side.classList.toggle('open', v); document.body.classList.toggle('sb', v); scrim.style.display = v && !wide() ? 'block' : 'none'; burger.setAttribute('aria-label', v ? 'Hide sidebar' : 'Show sidebar'); burger.setAttribute('aria-expanded', v ? 'true' : 'false'); }
    burger.addEventListener('click', function () { set(!open); });
    scrim.addEventListener('click', function () { set(false); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && open && !wide()) set(false); });
    window.addEventListener('resize', function () { if (open) set(true); });
    target.appendChild(top); target.appendChild(scrim); target.appendChild(side); set(false);
    return { setClient: function (n) { chip.innerHTML = esc(n || ''); } };
  }
  root.PlatformNav = { mount: mount };
})(window);
