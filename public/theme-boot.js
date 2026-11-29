// Applies the last-used theme before the app bundle loads to avoid a white flash.
try {
  var t = localStorage.getItem('alf-theme') || 'system';
  if (t === 'system') t = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  document.documentElement.dataset.theme = t;
  var bg = localStorage.getItem('alf-bg');
  if (bg) document.documentElement.style.background = bg;
} catch (e) {}
