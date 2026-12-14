// Runs before the page paints: apply the saved (or system) light/dark choice.
(function () {
  try {
    var d = document.documentElement, t = localStorage.getItem('theme');
    var dark = t === 'dark' || (!t && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
    d.classList.toggle('dark', dark);
    d.style.colorScheme = dark ? 'dark' : 'light';
  } catch (e) {}
})();
