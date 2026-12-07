/* Appearance: background presets and custom colour, gradient or photo, saved on this device. */
(function () {
  const U = App.u;
  const h = U.h;
  const S = App.store;
  const root = document.documentElement;
  const CACHE = 'study-desk-look';

  const lines = (ink) => `linear-gradient(${ink} 1px, transparent 1px), linear-gradient(90deg, ${ink} 1px, transparent 1px)`;
  const tilt = (a, b, c, d) => ({ light: { bg: a, image: `linear-gradient(160deg, ${a}, ${b})` }, dark: { bg: c, image: `linear-gradient(160deg, ${c}, ${d})` } });
  /* Every preset has a light and a dark version; the device's theme picks which one shows. */
  const PRESETS = [
    ['plain', 'Plain', { light: { bg: '#edf0f6' }, dark: { bg: '#10131c' } }],
    ['paper', 'Paper', { light: { bg: '#f5efe3' }, dark: { bg: '#1c1915' } }],
    ['mint', 'Mint', { light: { bg: '#e3f3ec' }, dark: { bg: '#0f1a16' } }],
    ['sky', 'Sky', tilt('#d9e8ff', '#efe3ff', '#0f1a33', '#1e1236')],
    ['sunset', 'Sunset', tilt('#ffe2d3', '#ffd0e6', '#2b1621', '#1a1233')],
    ['ocean', 'Ocean', tilt('#d2f0f3', '#cfe0ff', '#0c2229', '#0f1c3a')],
    ['grid', 'Graph paper', { light: { bg: '#f3f6fb', image: lines('rgb(44 73 201 / .11)'), size: '24px 24px' }, dark: { bg: '#121724', image: lines('rgb(147 167 255 / .12)'), size: '24px 24px' } }],
    ['dots', 'Dots', { light: { bg: '#f6f3ee', image: 'radial-gradient(rgb(60 50 30 / .22) 1.3px, transparent 1.6px)', size: '20px 20px' }, dark: { bg: '#17161a', image: 'radial-gradient(rgb(230 225 255 / .2) 1.3px, transparent 1.6px)', size: '20px 20px' } }],
  ];

  const isDark = (theme) => theme === 'dark' || (theme !== 'light' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  const luminance = (hex) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };

  let photoUrl = '';
  let photoLight = null; // average brightness of the chosen photo, 0 to 1

  /* What one look turns into: a theme, plus the variables for the light and dark versions. */
  function build(look) {
    if (look.mode === 'color' || look.mode === 'gradient') {
      const dim = look.mode === 'color' ? luminance(look.color) : (luminance(look.color) + luminance(look.color2)) / 2;
      const theme = dim < 0.3 ? 'dark' : 'light'; // text colour follows the background so it stays readable
      const vars = look.mode === 'color' ? { '--bg': look.color }
        : { '--bg': look.color, '--bg-image': `linear-gradient(${look.angle}deg, ${look.color}, ${look.color2})`, '--bg-size': 'cover' };
      return { theme, light: vars, dark: vars };
    }
    if (look.mode === 'photo' && photoUrl) {
      const fade = `color-mix(in srgb, var(--bg) ${look.veil}%, transparent)`;
      const vars = { '--bg-image': `linear-gradient(${fade}, ${fade}), url("${photoUrl}")`, '--bg-size': 'cover' };
      return { theme: look.theme, light: vars, dark: vars, photo: true };
    }
    const preset = (PRESETS.find((p) => p[0] === look.preset) || PRESETS[0])[2];
    const vars = (v) => ({ '--bg': v.bg, '--bg-image': v.image || 'none', '--bg-size': v.size || 'cover' });
    return { theme: look.theme, light: vars(preset.light), dark: vars(preset.dark) };
  }

  function apply(look = S.look()) {
    const made = build(look);
    if (made.theme === 'auto') delete root.dataset.theme; else root.dataset.theme = made.theme;
    const vars = isDark(made.theme) ? made.dark : made.light;
    for (const name of ['--bg', '--bg-image', '--bg-size']) {
      if (vars[name]) root.style.setProperty(name, vars[name]); else root.style.removeProperty(name);
    }
    if (look.mode === 'preset' && look.preset === 'plain') for (const name of ['--bg', '--bg-image', '--bg-size']) root.style.removeProperty(name);
    const colour = vars['--bg'] || getComputedStyle(root).getPropertyValue('--bg').trim();
    for (const meta of document.querySelectorAll('meta[name="theme-color"]')) { if (colour) meta.setAttribute('content', colour); }
    try {
      /* Photos are kept out of this copy; it only has to be enough for the first paint. */
      const keep = (v) => Object.fromEntries(Object.entries(v).filter(([, x]) => !/url\(/.test(x)));
      localStorage.setItem(CACHE, JSON.stringify({ theme: made.theme === 'auto' ? 'auto' : made.theme, light: keep(made.light), dark: keep(made.dark) }));
    } catch { /* storage blocked */ }
  }

  async function loadPhoto() {
    if (photoUrl) { URL.revokeObjectURL(photoUrl); photoUrl = ''; }
    const buffer = S.hasFile('bgimage') ? await S.getFile('bgimage') : null;
    if (buffer) photoUrl = URL.createObjectURL(new Blob([buffer], { type: 'image/jpeg' }));
  }

  /* Photos are shrunk before they are kept, so a big camera picture doesn't fill the device. */
  async function shrink(file) {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    return new Promise((resolve, reject) => { canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('encode'))), 'image/jpeg', 0.82); });
  }

  async function init() {
    await loadPhoto();
    apply();
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => apply());
  }

  /* ---------- The Appearance panel ---------- */
  const swatchStyle = (look) => {
    const made = build(look);
    const v = isDark(made.theme) ? made.dark : made.light;
    return { '--sw-bg': v['--bg'] || 'var(--bg)', '--sw-image': v['--bg-image'] || 'none', '--sw-size': v['--bg-size'] === 'cover' ? 'cover' : (v['--bg-size'] || 'cover') };
  };

  function panel() {
    const box = h('section', { class: 'panel appearance' });
    const base = () => S.look();
    let draft = base();

    const save = U.guard(async (changes) => { draft = { ...draft, ...changes }; await S.saveLook(changes); apply(draft); draw(); });
    const preview = (changes) => { draft = { ...draft, ...changes }; apply(draft); };
    const commit = U.guard(async () => { await S.saveLook(draft); });

    const tile = (key, name, look, selected, onclick) => h('button', { type: 'button', class: 'tile', 'aria-pressed': String(selected), onclick },
      h('span', { class: 'sw', vars: swatchStyle(look), 'aria-hidden': 'true' }), h('span', { class: 'tile-name' }, name));

    function draw() {
      const look = draft;
      const preset = (id) => ({ ...look, mode: 'preset', preset: id });
      const tiles = PRESETS.map(([id, name]) => tile(id, name, preset(id), look.mode === 'preset' && look.preset === id, () => save({ mode: 'preset', preset: id })));
      const custom = [
        tile('color', 'Colour', { ...look, mode: 'color' }, look.mode === 'color', () => save({ mode: 'color' })),
        tile('gradient', 'Gradient', { ...look, mode: 'gradient' }, look.mode === 'gradient', () => save({ mode: 'gradient' })),
        tile('photo', 'Photo', photoUrl ? { ...look, mode: 'photo' } : { ...look, mode: 'preset', preset: 'plain' }, look.mode === 'photo', () => { if (photoUrl) save({ mode: 'photo' }); else pickPhoto.click(); }),
      ];
      const pickPhoto = h('input', { id: 'bg-photo', class: 'visually-hidden', type: 'file', accept: 'image/*', 'aria-label': 'Choose a background photo',
        onchange: async (e) => {
          const file = e.target.files[0];
          e.target.value = '';
          if (!file) return;
          try {
            await S.putFile('bgimage', await shrink(file));
            await loadPhoto();
            await save({ mode: 'photo' });
          } catch (err) { console.error(err); U.toast('That picture couldn’t be used. Try a JPEG or PNG.'); }
        } });
      const colorInput = (id, key, label) => h('label', { class: 'field inline' }, h('span', {}, label),
        h('input', { id, type: 'color', value: look[key], oninput: (e) => { preview({ [key]: e.target.value }); }, onchange: () => { commit().then(draw); } }));
      const controls = [];
      if (look.mode === 'color') controls.push(colorInput('bg-color', 'color', 'Background colour'));
      if (look.mode === 'gradient') {
        controls.push(colorInput('bg-color', 'color', 'From'), colorInput('bg-color2', 'color2', 'To'),
          h('label', { class: 'field' }, h('span', {}, 'Direction'), h('input', { id: 'bg-angle', type: 'range', min: 0, max: 360, step: 5, value: String(look.angle),
            oninput: (e) => preview({ angle: Number(e.target.value) }), onchange: () => { commit(); } })));
      }
      if (look.mode === 'photo') {
        controls.push(h('label', { class: 'field' }, h('span', {}, 'Fade the photo'), h('input', { id: 'bg-veil', type: 'range', min: 20, max: 95, step: 5, value: String(look.veil),
          oninput: (e) => preview({ veil: Number(e.target.value) }), onchange: () => { commit(); } }), h('small', {}, 'More fade makes text easier to read.')),
        h('div', { class: 'row' }, h('label', { class: 'btn file' }, 'Choose another photo', pickPhoto),
          h('button', { type: 'button', class: 'btn danger', onclick: U.guard(async () => { await S.removeFile('bgimage'); await loadPhoto(); await save({ mode: 'preset', preset: 'plain' }); }) }, 'Remove photo')));
      }
      const custom3 = look.mode === 'color' || look.mode === 'gradient';
      const theme = h('select', { id: 'theme', value: look.theme, disabled: custom3, onchange: (e) => { save({ theme: e.target.value }); } },
        h('option', { value: 'auto' }, 'Match my device'), h('option', { value: 'light' }, 'Light'), h('option', { value: 'dark' }, 'Dark'));
      const toggle = (id, key, label, hint) => h('label', { class: 'check' }, h('input', { id, type: 'checkbox', checked: look[key], onchange: (e) => { save({ [key]: e.target.checked }); } }),
        h('span', {}, label, hint && h('small', { class: 'muted block' }, hint)));

      box.replaceChildren(h('h2', {}, 'Appearance'),
        h('fieldset', { class: 'tiles' }, h('legend', {}, 'Background'), ...tiles),
        h('fieldset', { class: 'tiles' }, h('legend', {}, 'Make your own'), ...custom, !controls.some((c) => c.querySelector && c.querySelector('#bg-photo')) && pickPhoto),
        ...controls,
        U.field('Light or dark', theme, custom3 ? 'Text colour follows your colours, so this is set for you.' : undefined),
        toggle('haptics', 'haptics', 'Vibrate when you tap', 'Android phones only. iPhones don’t allow it.'),
        toggle('labels', 'labels', 'Show a button’s name while you hold it'),
        h('div', { class: 'row' }, h('button', { type: 'button', class: 'btn', onclick: () => save({ mode: 'preset', preset: 'plain', theme: 'auto' }) }, 'Back to plain')));
    }
    draw();
    return box;
  }

  App.look = { init, apply, panel, PRESETS };
}());
