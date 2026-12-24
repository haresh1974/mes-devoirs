/* Faint name watermark for signed-in students (never for a teacher, nor for the teacher's demo student): if a screenshot is shared, the name on it shows whose it is. */
(function () {
  if (window.top !== window.self) return; // pages shown inside another page get the outer page's mark only
  var last = 0;
  function run() {
    last = Date.now();
    fetch('/api/me', { credentials: 'same-origin' })
    .then(function (r) { return r.json(); })
    .then(function (m) {
      if (!m || m.role !== 'student' || !m.name || m.name === 'Demo Student' || document.getElementById('wm-student')) return;
      var name = String(m.name).replace(/[<>&"']/g, '');
      var svg = '<svg xmlns="http://www.w3.org/2000/svg" width="280" height="170"><g transform="rotate(-24 140 85)" font-family="sans-serif" font-size="17" font-weight="700" text-anchor="middle">' +
        '<text x="140" y="85" fill="rgba(0,0,0,0.075)">' + name + '</text><text x="141" y="86" fill="rgba(255,255,255,0.075)">' + name + '</text></g></svg>';
      var d = document.createElement('div');
      d.id = 'wm-student';
      d.setAttribute('aria-hidden', 'true');
      d.style.cssText = 'position:fixed;left:0;top:0;right:0;bottom:0;z-index:2147483000;pointer-events:none;user-select:none;background-image:url("data:image/svg+xml,' + encodeURIComponent(svg) + '");background-repeat:repeat';
      document.documentElement.appendChild(d);
    })
    .catch(function () {});
  }
  run();
  // the app signs a student in without reloading the page, so look again when the screen changes
  window.addEventListener('hashchange', function () { if (!document.getElementById('wm-student') && Date.now() - last > 20000) run(); });
})();
