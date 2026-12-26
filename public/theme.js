// Runs before first paint so a saved theme never flashes. Kept external for the strict CSP.
(function () {
  var saved = null;
  try {
    saved = localStorage.getItem('krikbuzz-theme');
  } catch (e) {}
  var dark =
    saved === 'dark' ||
    (saved !== 'light' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
})();
