/* Runs before the page is drawn, so a chosen background doesn't flash the default one first. */
(function () {
  try {
    const saved = JSON.parse(localStorage.getItem('study-desk-look') || 'null');
    if (!saved) return;
    const root = document.documentElement;
    if (saved.theme === 'light' || saved.theme === 'dark') root.dataset.theme = saved.theme;
    const dark = saved.theme === 'dark' || (saved.theme !== 'light' && window.matchMedia('(prefers-color-scheme: dark)').matches);
    for (const [name, value] of Object.entries((dark ? saved.dark : saved.light) || {})) {
      if (/^--bg(-image|-size)?$/.test(name) && typeof value === 'string' && value.length < 600 && !/url\(/i.test(value)) root.style.setProperty(name, value);
    }
  } catch { /* storage blocked: the default look is used */ }
}());
