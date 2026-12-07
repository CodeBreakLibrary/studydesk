/* Shared helpers: DOM, dates, dialogs, files. */
window.App = window.App || {};

(function () {
  const U = {};

  /* Build elements without innerHTML, so anything a student types stays plain text. */
  U.h = function (tag, props, ...kids) {
    const el = document.createElement(tag);
    let value;
    for (const [k, v] of Object.entries(props || {})) {
      if (v === null || v === undefined || v === false) continue;
      if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else if (k === 'class') el.className = v;
      else if (k === 'vars') for (const [n, val] of Object.entries(v)) el.style.setProperty(n, val);
      else if (k === 'value') value = v;
      else if (k === 'checked' || k === 'selected' || k === 'disabled' || k === 'hidden') el[k] = !!v;
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (const kid of kids.flat(Infinity)) {
      if (kid === null || kid === undefined || kid === false) continue;
      el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
    }
    if (value !== undefined) el.value = value;
    return el;
  };
  const h = U.h;

  U.uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  U.plural = (n, word, many) => `${n} ${n === 1 ? word : many || `${word}s`}`;

  /* Dates are stored as 'YYYY-MM-DD' strings and calculated in UTC to avoid clock shifts. */
  const pad = (n) => String(n).padStart(2, '0');
  U.today = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
  U.parse = (s) => new Date(s + 'T00:00:00Z');
  U.str = (d) => d.toISOString().slice(0, 10);
  U.isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || '') && !isNaN(U.parse(s)) && U.str(U.parse(s)) === s;
  U.isTime = (s) => /^([01]\d|2[0-3]):[0-5]\d$/.test(s || '');
  U.addDays = (s, n) => { const d = U.parse(s); d.setUTCDate(d.getUTCDate() + n); return U.str(d); };
  U.addMonths = (s, n) => { const d = U.parse(s); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + n); return U.str(d); };
  U.dow = (s) => U.parse(s).getUTCDay();
  U.diffDays = (a, b) => Math.round((U.parse(b) - U.parse(a)) / 864e5);
  U.fmt = (s, opts) => U.parse(s).toLocaleDateString(undefined, { ...opts, timeZone: 'UTC' });
  U.fmtTime = (t) => {
    const [h_, m] = t.split(':').map(Number);
    return new Date(Date.UTC(2000, 0, 1, h_, m)).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' });
  };
  U.relative = (s) => {
    const n = U.diffDays(U.today(), s);
    if (n === 0) return 'Today';
    if (n === 1) return 'Tomorrow';
    if (n === -1) return 'Yesterday';
    return n > 0 ? `In ${n} days` : `${-n} days ago`;
  };

  U.fmtSize = (b) => b < 1024 ? `${b} B` : b < 1048576 ? `${Math.round(b / 1024)} KB` : `${(b / 1048576).toFixed(1)} MB`;

  /* File types students can upload. The type is always decided by the extension. */
  const OOXML = 'application/vnd.openxmlformats-officedocument.';
  const TYPES = {
    pdf: ['PDF', 'application/pdf', 'pdf'],
    doc: ['DOC', 'application/msword', 'office'],
    docx: ['DOCX', OOXML + 'wordprocessingml.document', 'office'],
    ppt: ['PPT', 'application/vnd.ms-powerpoint', 'office'],
    pptx: ['PPTX', OOXML + 'presentationml.presentation', 'office'],
    xls: ['XLS', 'application/vnd.ms-excel', 'office'],
    xlsx: ['XLSX', OOXML + 'spreadsheetml.sheet', 'office'],
    odt: ['ODT', 'application/vnd.oasis.opendocument.text', 'office'],
    odp: ['ODP', 'application/vnd.oasis.opendocument.presentation', 'office'],
    txt: ['TXT', 'text/plain', 'text'],
    csv: ['CSV', 'text/csv', 'text'],
    png: ['PNG', 'image/png', 'image'],
    jpg: ['JPG', 'image/jpeg', 'image'],
    jpeg: ['JPG', 'image/jpeg', 'image'],
    gif: ['GIF', 'image/gif', 'image'],
    webp: ['WEBP', 'image/webp', 'image'],
  };
  U.accept = Object.keys(TYPES).map((e) => '.' + e).join(',');
  U.extFor = (mime) => Object.keys(TYPES).find((e) => TYPES[e][1] === mime) || '';
  U.ext = (name) => (String(name).match(/\.([a-z0-9]+)$/i) || [, ''])[1].toLowerCase();
  U.fileType = (name) => {
    const t = Object.prototype.hasOwnProperty.call(TYPES, U.ext(name)) ? TYPES[U.ext(name)] : null;
    return t ? { label: t[0], mime: t[1], kind: t[2] } : null;
  };

  U.safeUrl = (value) => {
    try {
      const u = new URL(String(value).trim());
      return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : null;
    } catch { return null; }
  };
  U.external = (href, props, ...kids) =>
    h('a', { ...props, href, target: '_blank', rel: 'noopener noreferrer', referrerpolicy: 'no-referrer' }, ...kids);

  let toastTimer;
  U.toast = (message) => {
    const t = document.getElementById('toast');
    t.textContent = message;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 3800);
  };
  U.errorText = (err) => err && err.name === 'QuotaExceededError'
    ? 'This device is out of storage space for the app. Remove some files and try again.'
    : 'That didn’t save. Try again.';
  U.guard = (fn) => async (...args) => {
    try { return await fn(...args); } catch (err) { console.error(err); U.toast(U.errorText(err)); }
  };

  /* Shows a spinner on a button while its task runs, and ignores repeat taps. */
  U.busy = async (button, run) => {
    if (button.disabled) return;
    button.disabled = true;
    button.classList.add('busy');
    button.setAttribute('aria-busy', 'true');
    let failed = false;
    try { await run(); } catch (err) { failed = true; throw err; } finally {
      button.disabled = false;
      button.classList.remove('busy');
      button.removeAttribute('aria-busy');
      /* A brief tick shows it worked. */
      if (!failed && button.isConnected) {
        button.classList.add('ok');
        setTimeout(() => button.classList.remove('ok'), 1100);
      }
    }
  };

  U.progress = (title) => {
    const bar = h('progress', { max: 1, value: 0, 'aria-label': title });
    const percent = h('strong', {}, '0%');
    const detail = h('p', { class: 'muted break', role: 'status' }, 'Starting\u2026');
    const m = U.modal({ title, content: [bar, percent, detail, h('p', { class: 'muted' }, 'Keep the app open until this finishes.')] });
    return {
      update(done, total, text) {
        bar.value = total ? done / total : 0;
        percent.textContent = `${Math.round(bar.value * 100)}%`;
        detail.textContent = text;
      },
      close: m.close,
    };
  };

  /* Dialogs. onSubmit may return a string to show it as an error and stay open. */
  U.modal = ({ title, content, submitLabel = 'Save', onSubmit, danger, extra, onClose }) => {
    const error = h('p', { class: 'error', role: 'alert', hidden: true });
    let closed = false;
    const close = () => {
      if (closed) return;
      closed = true;
      if (dlg.open) dlg.close();
      dlg.remove();
      if (onClose) onClose();
    };
    const submit = onSubmit && h('button', { type: 'submit', class: 'btn ' + (danger ? 'danger solid' : 'primary') }, submitLabel);
    const form = h('form', { class: 'sheet', novalidate: true },
      h('h2', {}, title), content, error,
      h('div', { class: 'actions' }, extra, h('span', { class: 'grow' }),
        h('button', { type: 'button', class: 'btn', onclick: close }, onSubmit ? 'Cancel' : 'Close'), submit));
    const dlg = h('dialog', { 'aria-label': title }, form);
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!onSubmit || submit.disabled) return;
      error.hidden = true;
      submit.disabled = true;
      try {
        const message = await onSubmit(form);
        if (typeof message === 'string') { error.textContent = message; error.hidden = false; return; }
        close();
      } catch (err) {
        console.error(err);
        error.textContent = U.errorText(err);
        error.hidden = false;
      } finally { submit.disabled = false; }
    });
    dlg.addEventListener('cancel', (e) => { e.preventDefault(); close(); });
    dlg.closeModal = close;
    document.body.append(dlg);
    dlg.showModal();
    return { close, form };
  };

  U.confirm = (title, message, okLabel) => new Promise((resolve) => {
    let ok = false;
    U.modal({ title, content: h('p', {}, message), submitLabel: okLabel, danger: true,
      onSubmit: () => { ok = true; }, onClose: () => resolve(ok) });
  });

  U.menu = (title, items) => {
    const list = h('div', { class: 'menu' });
    const m = U.modal({ title, content: list });
    for (const item of items) {
      list.append(h('button', { type: 'button', class: 'btn' + (item.danger ? ' danger' : ''),
        onclick: () => { m.close(); item.run(); } }, item.label));
    }
  };

  U.field = (label, control, hint) =>
    h('label', { class: 'field' }, h('span', {}, label), control, hint && h('small', {}, hint));

  U.askText = ({ title, label, value = '', submitLabel = 'Save', onSave }) => {
    const input = h('input', { id: 'ask-text', type: 'text', maxlength: 120, value, autocomplete: 'off' });
    U.modal({ title, submitLabel, content: U.field(label, input), onSubmit: async () => {
      const v = input.value.trim();
      if (!v) return `Enter a ${label.toLowerCase()}.`;
      await onSave(v);
    } });
    input.select();
  };

  /* Saving a file. The preview on claude.ai needs the viewer's download helper. */
  U.inPreview = () => !!(window.claude && window.claude.use);
  U.saveFile = async (blob, filename) => {
    if (U.inPreview()) {
      const downloads = await window.claude.use('downloads');
      if (!downloads) { U.toast('This preview can’t save files. The hosted app can.'); return; }
      try { await downloads.save({ filename, data: blob }); } catch (err) {
        if (err.code !== 'declined') U.toast('This preview couldn’t save that file. The hosted app can.');
      }
      return;
    }
    const url = URL.createObjectURL(blob);
    const a = h('a', { href: url, download: filename });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  };

  /* Debounced autosave used by the note editors. */
  U.autosave = (save, status) => {
    let timer = null;
    let dirty = false;
    let chain = Promise.resolve();
    const flush = () => {
      clearTimeout(timer);
      if (!dirty) return chain;
      dirty = false;
      chain = chain.then(save).then(
        () => { status.textContent = App.store.persistent ? 'Saved on this device' : 'Not saved: this browser blocks storage'; },
        (err) => { dirty = true; status.textContent = U.errorText(err); });
      return chain;
    };
    const touch = () => { dirty = true; status.textContent = 'Saving…'; clearTimeout(timer); timer = setTimeout(flush, 500); };
    return { touch, flush };
  };

  App.u = U;
})();
