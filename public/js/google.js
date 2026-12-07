/* Google plugin: Docs, Sheets, Slides, Drive and Classroom. The browser talks to Google directly. */
(function () {
  const U = App.u;
  const h = U.h;
  const S = App.store;
  const AUTH = 'https://www.googleapis.com/auth/';
  /* drive.file only covers files this app creates or the student picks. */
  const DRIVE = [AUTH + 'drive.file'];
  /* Only asked for when the student chooses "Allow all": it lets the app read every file in their Drive. */
  const DRIVE_ALL = [AUTH + 'drive.file', AUTH + 'drive.readonly'];
  const CLASSROOM = ['classroom.courses.readonly', 'classroom.coursework.me.readonly',
    'classroom.courseworkmaterials.readonly', 'classroom.announcements.readonly'].map((s) => AUTH + s);
  const KINDS = {
    doc: ['Google Doc', 'application/vnd.google-apps.document'],
    sheet: ['Google Sheet', 'application/vnd.google-apps.spreadsheet'],
    slides: ['Google Slides', 'application/vnd.google-apps.presentation'],
  };

  const config = () => (window.STUDY_CONFIG || {}).google || {};
  const enabled = () => !!config().clientId && !U.inPreview();
  const pickerEnabled = () => enabled() && !!config().apiKey && !!config().projectNumber;

  /* ---------- Sign-in ---------- */
  const scripts = new Map();
  function load(src) {
    if (!scripts.has(src)) {
      scripts.set(src, new Promise((resolve, reject) => {
        const el = h('script', { src, async: true });
        el.onload = resolve;
        el.onerror = () => { scripts.delete(src); el.remove(); reject(new Error('offline')); };
        document.head.append(el);
      }));
    }
    return scripts.get(src);
  }
  const loadSignIn = () => load('https://accounts.google.com/gsi/client');
  let token = null; // kept in memory only, never saved

  const hasToken = (scopes) => token && Date.now() < token.expires && scopes.every((s) => token.scopes.includes(s));

  function requestToken(scopes) {
    return new Promise((resolve, reject) => {
      const client = google.accounts.oauth2.initTokenClient({
        client_id: config().clientId,
        scope: scopes.join(' '),
        callback: (response) => {
          if (response.error) { reject(new Error(response.error)); return; }
          token = { value: response.access_token, scopes: String(response.scope || '').split(' '),
            expires: Date.now() + (Number(response.expires_in) - 60) * 1000 };
          resolve();
        },
        error_callback: (err) => reject(new Error(err.type || 'popup_failed')),
      });
      client.requestAccessToken();
    });
  }

  function explain(err) {
    console.error(err);
    const message = String(err.message);
    if (message === 'offline') return 'Couldn’t reach Google. Check your connection.';
    if (message === 'popup_closed' || message === 'access_denied') return 'Google sign-in was cancelled.';
    if (message === 'popup_failed_to_open') return 'The sign-in window was blocked. Allow pop-ups, then try again.';
    if (err.status === 403) return 'Google refused this. A school account may need your administrator to allow Study Desk.';
    if (err.status === 401) { token = null; return 'Your Google sign-in ran out. Try again.'; }
    return 'That didn’t work with Google. Try again.';
  }

  /* Sign-in pop-ups must open straight from a tap, so if Google's script isn't ready yet we ask for one more tap. */
  async function withAccess(scopes, work) {
    const go = async () => {
      try {
        if (!hasToken(scopes)) await requestToken(scopes);
        await work();
      } catch (err) { U.toast(explain(err)); }
    };
    if (hasToken(scopes) || (window.google && google.accounts && google.accounts.oauth2)) { await go(); return; }
    try { await loadSignIn(); } catch (err) { U.toast(explain(err)); return; }
    U.modal({ title: 'Continue with Google', submitLabel: 'Continue', content: h('p', {}, 'Google will ask which account to use.'),
      onSubmit: () => { go(); } });
  }

  async function request(url, options = {}) {
    const response = await fetch(url, { ...options, headers: { ...options.headers, Authorization: `Bearer ${token.value}` } });
    if (!response.ok) throw Object.assign(new Error(`Google ${response.status}`), { status: response.status });
    return response;
  }
  const api = async (url, options) => (await request(url, options)).json();

  /* ---------- Docs, Sheets, Slides, Drive ---------- */
  const saveLink = (cls, title, url) => S.put('notes', { id: U.uid(), classId: cls.id, title: title.slice(0, 160), body: '', kind: 'gdoc', url, updatedAt: Date.now() });

  function createDialog(cls) {
    const kind = h('select', { id: 'new-kind', value: 'doc' }, Object.entries(KINDS).map(([v, k]) => h('option', { value: v }, k[0])));
    const name = h('input', { id: 'new-name', type: 'text', maxlength: 120, value: `${cls.name} notes` });
    U.modal({ title: 'Create in Google Drive', submitLabel: 'Continue', content: [U.field('Type', kind), U.field('File name', name)],
      onSubmit: () => {
        const title = name.value.trim();
        if (!title) return 'Enter a file name.';
        const mimeType = KINDS[kind.value][1];
        /* Not awaited: the dialog closes while Google's sign-in window opens from this same tap. */
        withAccess(DRIVE, async () => {
          U.toast('Creating your file\u2026');
          const file = await api('https://www.googleapis.com/drive/v3/files?fields=id,name,webViewLink', {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: title, mimeType }) });
          const url = U.safeUrl(file.webViewLink);
          if (!url) throw new Error('No link returned');
          await saveLink(cls, file.name || title, url);
          await App.refresh();
          U.modal({ title: 'Created', content: [h('p', {}, `${file.name || title} is in your Google Drive and linked to this class.`),
            U.external(url, { class: 'btn primary' }, 'Open it ↗')] });
        });
        return undefined;
      } });
  }

  async function loadPicker() {
    await load('https://apis.google.com/js/api.js');
    await new Promise((resolve, reject) => gapi.load('picker', { callback: resolve, onerror: () => reject(new Error('offline')) }));
  }

  function showPicker(view, title, onPicked) {
    new google.picker.PickerBuilder()
      .setAppId(config().projectNumber)
      .setDeveloperKey(config().apiKey)
      .setOAuthToken(token.value)
      .setTitle(title)
      .addView(view)
      .enableFeature(google.picker.Feature.MULTISELECT_ENABLED)
      .setCallback(U.guard(async (data) => {
        if (data.action === google.picker.Action.PICKED) await onPicked(data.docs);
      }))
      .build()
      .setVisible(true);
  }

  const pick = (cls) => withAccess(DRIVE, async () => {
    await loadPicker();
    showPicker(google.picker.ViewId.DOCS, 'Attach from Drive', async (docs) => {
      let added = 0;
      for (const doc of docs) {
        const url = U.safeUrl(doc.url);
        if (url) { await saveLink(cls, doc.name || 'Drive file', url); added++; }
      }
      App.refresh();
      U.toast(`${U.plural(added, 'file')} attached`);
    });
  });

  /* ---------- Saving Drive lessons into the app ---------- */
  const DRIVE_FILES = 'https://www.googleapis.com/drive/v3/files';
  const NATIVE = 'application/vnd.google-apps.';
  const MAX_FILE = 50 * 1024 * 1024;
  const BATCH = 50;
  const TEMP = 'Study Desk temporary copy';

  function driveId(value) {
    const safe = U.safeUrl(value);
    if (!safe) return null;
    const url = new URL(safe);
    if (url.hostname !== 'drive.google.com' && url.hostname !== 'docs.google.com') return null;
    if (url.pathname.startsWith('/forms/')) return null;
    const found = url.searchParams.get('id') || (url.pathname.match(/\/d\/([\w-]+)/) || [])[1];
    return found && /^[\w-]+$/.test(found) ? found : null;
  }

  const savable = (lessons) => (pickerEnabled() ? lessons.filter((l) => (l.kind === 'link' || !S.hasFile(l.id)) && driveId(l.url)) : []);

  const download = async (url) => (await request(url)).blob();
  const exportPdf = (id) => download(`${DRIVE_FILES}/${encodeURIComponent(id)}/export?mimeType=application/pdf`);

  /* Word and PowerPoint files can't be drawn in a browser, so Drive turns a temporary copy into a PDF. */
  async function convertToPdf(id, kind) {
    const copy = await api(`${DRIVE_FILES}/${encodeURIComponent(id)}/copy?fields=id&supportsAllDrives=true`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: TEMP, mimeType: NATIVE + kind, parents: ['root'], appProperties: { studydesk: 'temp' } }) });
    try { return await exportPdf(copy.id); } finally { await discard(copy.id); }
  }
  /* Only ever given the id of a temporary file this app has just made. */
  const discard = async (id) => {
    for (let attempt = 0; attempt < 2; attempt++) {
      try { await request(`${DRIVE_FILES}/${encodeURIComponent(id)}`, { method: 'DELETE' }); return true; } catch (err) {
        if (err.status === 404) return true; // already gone
        console.warn(err);
      }
    }
    return false;
  };

  /* Finds temporary copies this app made and didn't manage to remove. Only files owned by the student are touched. */
  async function findTemporary(everything) {
    const tagged = "appProperties has { key='studydesk' and value='temp' }";
    const q = `${everything ? `name = '${TEMP}'` : tagged} and 'me' in owners and trashed = false`;
    const data = await api(`${DRIVE_FILES}?q=${encodeURIComponent(q)}&fields=files(id)&pageSize=100`);
    return (data.files || []).map((f) => f.id).filter((id) => /^[\w-]+$/.test(id));
  }
  async function sweepTemporary(everything) {
    let gone = 0;
    for (const id of await findTemporary(everything)) if (await discard(id)) gone++;
    return gone;
  }

  function cleanUpDialog() {
    withAccess(DRIVE, async () => {
      const ids = await findTemporary(true);
      if (!ids.length) { U.toast('No temporary copies found in your Drive.'); return; }
      U.modal({ title: 'Remove temporary copies?', submitLabel: 'Remove', danger: true,
        content: h('p', {}, `${U.plural(ids.length, 'file')} named \u201c${TEMP}\u201d ${ids.length === 1 ? 'is' : 'are'} in your Drive. Study Desk makes these to turn Word and PowerPoint files into PDFs. Removing them can\u2019t be undone.`),
        onSubmit: async () => {
          let gone = 0;
          for (const id of ids) if (await discard(id)) gone++;
          U.toast(`${U.plural(gone, 'copy', 'copies')} removed`);
        } });
    });
  }

  /* If Drive won't copy a teacher's file, upload the downloaded bytes as the temporary file instead. */
  async function uploadToPdf(blob, kind) {
    const start = await request('https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Upload-Content-Type': blob.type || 'application/octet-stream' },
      body: JSON.stringify({ name: TEMP, mimeType: NATIVE + kind, appProperties: { studydesk: 'temp' } }) });
    const copy = await api(start.headers.get('Location'), { method: 'PUT', body: blob });
    try { return await exportPdf(copy.id); } finally { await discard(copy.id); }
  }

  const refuse = (reason) => Object.assign(new Error(reason), { reason });

  async function fetchFile(id) {
    const meta = await api(`${DRIVE_FILES}/${encodeURIComponent(id)}?fields=name,mimeType,size,capabilities/canDownload&supportsAllDrives=true`);
    if (meta.capabilities && meta.capabilities.canDownload === false) throw refuse('downloading is turned off for this file');
    const name = String(meta.name || 'Drive file').slice(0, 150);
    const mime = String(meta.mimeType || '');
    const asPdf = (blob) => ({ blob, fileName: `${name.replace(/\.(docx?|pptx?|od[tp])$/i, '')}.pdf` });
    let result;
    if (mime.startsWith(NATIVE)) {
      if (!['document', 'presentation', 'spreadsheet'].includes(mime.slice(NATIVE.length))) throw refuse('this kind of Google file can only be opened in Drive');
      result = asPdf(await exportPdf(id));
    } else {
      const fileName = U.fileType(name) ? name : U.extFor(mime) && `${name}.${U.extFor(mime)}`;
      if (!fileName) throw refuse('this file type can only be opened in Drive');
      if (Number(meta.size) > MAX_FILE) throw refuse('larger than 50 MB');
      const ext = U.ext(fileName);
      const target = ['doc', 'docx', 'odt'].includes(ext) ? 'document' : ['ppt', 'pptx', 'odp'].includes(ext) ? 'presentation' : '';
      if (target && S.settings().convert === false) throw refuse('Word and PowerPoint files stay in Drive (PDF copies are turned off)');
      if (target) {
        try { result = asPdf(await convertToPdf(id, target)); } catch (err) {
          if (err.status === 401) throw err;
          console.warn(err);
        }
      }
      if (!result) {
        const original = await download(`${DRIVE_FILES}/${encodeURIComponent(id)}?alt=media&supportsAllDrives=true`);
        if (target) {
          try { result = asPdf(await uploadToPdf(original, target)); } catch (err) {
            if (err.status === 401) throw err;
            console.warn(err);
          }
        }
        if (!result) result = { blob: original, fileName };
      }
    }
    if (result.blob.size > MAX_FILE) throw refuse('larger than 50 MB');
    return result;
  }

  /* Saving runs behind a banner too, a few files at a time, so the app stays usable. */
  let saving = false;
  async function storeFiles(docs, lessons) {
    if (saving) { U.toast('Files are already being saved.'); return; }
    const todo = docs.filter((doc) => lessons.some((l) => driveId(l.url) === doc.id));
    if (!todo.length) return;
    saving = true;
    const banner = importBanner('Saving files in the app');
    const failed = [];
    const left = [];
    const queue = [...todo];
    let saved = 0;
    let finished = 0;
    let expired = false;
    const worker = async () => {
      while (queue.length && !expired) {
        const doc = queue.shift();
        const matches = lessons.filter((l) => driveId(l.url) === doc.id);
        const title = matches[0].title;
        banner.update(finished, todo.length, `${finished} of ${todo.length} files saved. Getting ${title}`);
        try {
          const file = await fetchFile(doc.id);
          for (const match of matches) {
            const current = S.get('lessons', match.id);
            if (!current) continue;
            await S.putFile(current.id, file.blob);
            await S.put('lessons', { ...current, kind: 'file', fileName: file.fileName, size: file.blob.size });
            saved++;
          }
        } catch (err) {
          if (err.status === 401) { expired = true; token = null; left.push(doc.id); } else {
            console.warn(err);
            failed.push(`${title}: ${err.reason || (err.name === 'QuotaExceededError' ? 'this device is out of storage space' : 'Google didn\u2019t allow the download')}`);
          }
        }
        finished++;
        banner.update(finished, todo.length, `${finished} of ${todo.length} files saved`);
        await refreshQuietly();
      }
    };
    try {
      await Promise.all([worker(), worker(), worker()]);
      left.push(...queue.map((d) => d.id));
    } finally {
      saving = false;
    }
    /* Anything a failed conversion left behind is removed. */
    let stray = 0;
    if (!expired) stray = await sweepTemporary(false).catch(() => 0);
    await refreshQuietly();
    if (stray) console.warn(`Removed ${stray} leftover temporary copies`);

    const details = () => U.modal({ title: 'Files that stay in Drive', content: [h('p', {}, 'These still open from Drive:'), h('ul', {}, failed.map((f) => h('li', { class: 'break' }, f)))] });
    const buttons = [failed.length > 0 && h('button', { type: 'button', class: 'btn', onclick: details }, 'See which')];
    if (expired) {
      const again = lessons.filter((l) => left.includes(driveId(l.url)));
      banner.finish('Google sign-in ran out', `${U.plural(saved, 'file')} saved. Sign in again to save the other ${left.length}.`,
        [h('button', { type: 'button', class: 'btn primary', onclick: () => saveFiles(again) }, 'Try again')]);
      return;
    }
    banner.finish('Files saved', `${U.plural(saved, 'file')} saved in the app.${failed.length ? ` ${failed.length} still open from Drive.` : ''}`, buttons);
  }

  function saveFiles(lessons) {
    const all = savable(lessons);
    if (!all.length) return;
    const fast = h('button', { type: 'button', class: 'btn primary', onclick: () => { choice.close(); allowAll(all); } }, 'Allow all (faster)');
    const manual = h('button', { type: 'button', class: 'btn', onclick: () => { choice.close(); pickMyself(all); } }, 'Pick files myself (more private)');
    const choice = U.modal({ title: 'Show files in the app', content: [
      h('p', {}, 'Copies are saved on this device, and the Drive links stay as a backup.'),
      fast, h('p', { class: 'muted' }, 'Every file starts ticked. Google will ask to let Study Desk see and download all your Drive files, including ones unrelated to class. The app only downloads what you leave ticked.'),
      manual, h('p', { class: 'muted' }, `You tap each file in Google\u2019s window, up to ${BATCH} at a time. The app can only read the ones you choose.`),
      h('label', { class: 'check' }, h('input', { id: 'convert', type: 'checkbox', checked: S.settings().convert !== false, onchange: (e) => { S.saveSettings({ convert: e.target.checked }); } }),
        h('span', {}, 'Also save Word and PowerPoint files',
          h('small', { class: 'muted block' }, 'Drive makes a temporary copy for a few seconds to turn each into a PDF, then deletes it. Turn this off and those files stay as Drive links.')))] });
  }

  /* Must be called straight from a tap so Google's window can open. */
  const allowAll = (lessons) => withAccess(DRIVE_ALL, async () => {
    if (!hasToken(DRIVE_ALL)) { token = null; U.toast('Drive access wasn\u2019t fully allowed. Try again, or pick files yourself.'); return; }
    checklist(lessons);
  });

  function checklist(lessons) {
    const files = [...new Map(lessons.map((l) => [driveId(l.url), l]))];
    const boxes = files.map(([id]) => h('input', { type: 'checkbox', checked: true, value: id }));
    const toggle = (on) => h('button', { type: 'button', class: 'btn', onclick: () => { for (const box of boxes) box.checked = on; } }, on ? 'Tick all' : 'Untick all');
    U.modal({ title: 'Choose files to save', submitLabel: 'Save files',
      content: [h('div', { class: 'row' }, toggle(true), toggle(false)),
        files.map(([, l], i) => h('label', { class: 'check' }, boxes[i], h('span', { class: 'break' }, [l.title, (S.get('classes', l.classId) || {}).name].filter(Boolean).join(' \u00b7 '))))],
      onSubmit: () => {
        const docs = boxes.filter((box) => box.checked).map((box) => ({ id: box.value }));
        if (!docs.length) return 'Tick at least one file.';
        const run = () => storeFiles(docs, lessons).catch((err) => U.toast(explain(err)));
        if (hasToken(DRIVE_ALL)) run(); else withAccess(DRIVE_ALL, run);
        return undefined;
      } });
  }

  /* Without the broad permission, the app can only read a teacher's file after the student selects it in Google's own window. */
  function pickMyself(all) {
    const ids = [...new Set(all.map((l) => driveId(l.url)))];
    withAccess(DRIVE, async () => {
      U.toast('Opening your files\u2026');
      await loadPicker();
      const view = new google.picker.DocsView().setFileIds(ids.slice(0, BATCH).join(','));
      showPicker(view, ids.length > BATCH ? `Tap each file, then Select (first ${BATCH} of ${ids.length})` : 'Tap each file, then Select',
        (docs) => storeFiles(docs, all).catch((err) => U.toast(explain(err))));
    });
  }

  function noteButtons(cls) {
    if (!enabled()) return null;
    return [h('button', { type: 'button', class: 'btn', onclick: () => createDialog(cls) }, 'New Doc, Sheet or Slides'),
      pickerEnabled() && h('button', { type: 'button', class: 'btn', onclick: (e) => U.busy(e.currentTarget, () => pick(cls)) }, 'Attach from Drive')];
  }

  /* ---------- Classroom import ---------- */
  /* Many requests at once can hit Google's rate limit, so a busy answer is retried a couple of times. */
  async function apiRetry(url) {
    for (let attempt = 0; ; attempt++) {
      try { return await api(url); } catch (err) {
        if (attempt >= 2 || (err.status !== 429 && err.status !== 503)) throw err;
        await new Promise((resolve) => { setTimeout(resolve, 800 * (attempt + 1)); });
      }
    }
  }

  async function listAll(path, key) {
    const out = [];
    let page = '';
    do {
      const url = new URL(`https://classroom.googleapis.com/v1/${path}`);
      url.searchParams.set('pageSize', '100');
      if (page) url.searchParams.set('pageToken', page);
      const data = await apiRetry(url.href);
      out.push(...(data[key] || []));
      page = data.nextPageToken || '';
    } while (page);
    return out;
  }
  const listCourses = () => listAll('courses?studentId=me&courseStates=ACTIVE', 'courses');

  /* Stable ids mean importing again updates instead of duplicating. */
  function stableId(prefix, text) {
    let a = 2166136261;
    let b = 5381;
    for (let i = 0; i < text.length; i++) {
      a = Math.imul(a ^ text.charCodeAt(i), 16777619) >>> 0;
      b = (Math.imul(b, 33) + text.charCodeAt(i)) >>> 0;
    }
    return prefix + a.toString(36) + b.toString(36);
  }

  function attachments(item) {
    return (item.materials || []).map((m) => {
      const file = m.driveFile && m.driveFile.driveFile;
      const found = file ? [file.title, file.alternateLink]
        : m.youtubeVideo ? [m.youtubeVideo.title, m.youtubeVideo.alternateLink]
          : m.link ? [m.link.title, m.link.url]
            : m.form ? [m.form.title, m.form.formUrl] : [];
      const url = U.safeUrl(found[1]);
      return url && { url, title: found[0] };
    }).filter(Boolean);
  }

  /* Classroom gives due dates in UTC; the calendar shows the student's local time. */
  function dueFields(work) {
    const d = work.dueDate;
    if (!d || !d.year) return null;
    const pad = (n) => String(n).padStart(2, '0');
    if (!work.dueTime) return { date: `${d.year}-${pad(d.month)}-${pad(d.day)}`, allDay: true, start: '08:00', end: '09:00' };
    const local = new Date(Date.UTC(d.year, d.month - 1, d.day, work.dueTime.hours || 0, work.dueTime.minutes || 0));
    const end = Math.max(30, local.getHours() * 60 + local.getMinutes());
    const clock = (m) => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
    return { date: `${local.getFullYear()}-${pad(local.getMonth() + 1)}-${pad(local.getDate())}`, allDay: false, start: clock(end - 30), end: clock(end) };
  }

  /* The class cell is made first, so it shows up in the app while its lessons are still on the way. */
  async function ensureClass(course) {
    const existing = S.where('classes', 'gc', course.id)[0];
    if (existing) return existing;
    const cls = { id: stableId('gc', course.id), createdAt: Date.now(), name: String(course.name || 'Class').slice(0, 80),
      teacher: '', section: String(course.section || '').slice(0, 80), color: App.COLORS[S.all('classes').length % App.COLORS.length], gc: course.id };
    await S.put('classes', cls);
    return cls;
  }

  async function importCourse(course, step) {
    const parts = [['courseWorkMaterials', 'courseWorkMaterial', 'materials'], ['courseWork', 'courseWork', 'classwork'], ['announcements', 'announcements', 'announcements']];
    const results = {};
    const failed = [];
    /* The three lists are independent, so they download side by side. */
    await Promise.all(parts.map(async ([path, key, label]) => {
      try { results[path] = await listAll(`courses/${encodeURIComponent(course.id)}/${path}`, key); } catch (err) {
        if (err.status === 401) throw err;
        console.warn(err);
        results[path] = [];
        failed.push(label);
      }
      step(label);
    }));

    const cls = await ensureClass(course);
    await saveStream(cls.id, course.id, results, failed);
    /* Anything imported before and since removed by the student stays removed. */
    const seen = new Set(S.get('classes', cls.id).gcSeen || []);
    let lessons = 0;
    let deadlines = 0;

    for (const item of [...results.courseWorkMaterials, ...results.courseWork, ...results.announcements]) {
      for (const a of attachments(item)) {
        const id = stableId('gm', `${course.id}|${item.id}|${a.url}`);
        if (seen.has(id) || S.get('lessons', id)) { seen.add(id); continue; }
        const title = a.title || item.title || String(item.text || 'Classroom link').split('\n')[0];
        await S.put('lessons', { id, classId: cls.id, title: title.slice(0, 160), kind: 'link', fileName: '', size: 0, url: a.url, note: '',
          addedAt: Date.parse(item.creationTime) || Date.now() });
        seen.add(id);
        lessons++;
      }
    }

    for (const work of results.courseWork) {
      const due = dueFields(work);
      if (!due) continue;
      const id = stableId('gw', `${course.id}|${work.id}`);
      const old = S.get('events', id);
      if (old) { await S.put('events', { ...old, task: true, ...(old.edited ? {} : due) }); continue; }
      if (seen.has(id)) continue;
      await S.put('events', { id, classId: cls.id, typeId: 'due', title: String(work.title || 'Classwork').slice(0, 120), repeat: 'none', days: [], until: '', skip: [],
        location: '', notes: U.safeUrl(work.alternateLink) || '', task: true, done: false, edited: false, ...due });
      seen.add(id);
      deadlines++;
    }

    await S.put('classes', { ...S.get('classes', cls.id), gcSeen: [...seen] });
    step('saving');
    return { lessons, deadlines, failed, name: cls.name };
  }

  /* ---------- Stream ---------- */
  /* Teachers' posts are kept on this device only: they aren't synced to the account or put in backups. */
  const POSTS = { announcements: 'Announcement', courseWork: 'Classwork', courseWorkMaterials: 'Material' };
  const streamKey = (classId) => `stream${classId}`;

  async function readStream(classId) {
    const buffer = await S.getFile(streamKey(classId));
    if (!buffer) return null;
    try { return JSON.parse(new TextDecoder().decode(buffer)); } catch (err) { console.warn(err); return null; }
  }

  async function saveStream(classId, courseId, results, failed) {
    if (failed.length === 3) return;
    const old = await readStream(classId);
    const unread = { materials: 'courseWorkMaterials', classwork: 'courseWork', announcements: 'announcements' };
    const kept = old ? old.posts.filter((p) => failed.some((f) => unread[f] === p.type)) : [];
    const fresh = Object.keys(POSTS).flatMap((type) => (results[type] || []).map((item) => {
      const due = type === 'courseWork' && dueFields(item);
      return { type, id: String(item.id), title: String(item.title || '').slice(0, 200), text: String(item.text || item.description || '').slice(0, 5000),
        at: Date.parse(item.creationTime) || 0, url: U.safeUrl(item.alternateLink) || '',
        due: due ? { date: due.date, time: due.allDay ? '' : due.end } : null,
        links: attachments(item).map((a) => ({ url: a.url, title: String(a.title || 'Attachment').slice(0, 160), lesson: stableId('gm', `${courseId}|${item.id}|${a.url}`) })) };
    }));
    const posts = [...fresh, ...kept].sort((a, b) => b.at - a.at).slice(0, 200);
    await S.putFile(streamKey(classId), new Blob([JSON.stringify({ at: Date.now(), posts })]));
  }

  const when = (ms) => new Date(ms).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

  function postCard(post) {
    const url = U.safeUrl(post.url);
    return h('article', { class: 'panel post' },
      h('small', { class: 'muted' }, [POSTS[post.type], post.at && when(post.at)].filter(Boolean).join(' \u00b7 ')),
      post.title && h('h2', { class: 'break' }, post.title),
      post.due && h('p', {}, h('strong', {}, `Due ${new Date(`${post.due.date}T${post.due.time || '00:00'}`).toLocaleString(undefined, post.due.time ? { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' } : { month: 'short', day: 'numeric' })}`)),
      post.text && h('p', { class: 'post-text' }, post.text),
      h('div', { class: 'row' },
        post.links.map((l) => (S.get('lessons', l.lesson) ? h('a', { class: 'btn break', href: `#lesson-${l.lesson}` }, l.title)
          : U.safeUrl(l.url) && U.external(U.safeUrl(l.url), { class: 'btn break' }, `${l.title} \u2197`))),
        url && U.external(url, { class: 'btn' }, 'Open in Classroom \u2197')));
  }

  function renderStream(view, cls) {
    const box = h('div', { class: 'stream' }, h('p', { class: 'muted' }, 'Loading\u2026'));
    const status = h('p', { class: 'muted' });
    view.append(h('div', { class: 'row tools' },
      enabled() && h('button', { type: 'button', class: 'btn primary', onclick: (e) => U.busy(e.currentTarget, () => updateClass(cls)) }, 'Refresh stream')), status, box);
    const turn = App.token;
    readStream(cls.id).catch((err) => { console.error(err); return null; }).then((data) => {
      if (turn !== App.token) return;
      if (!data) { box.replaceChildren(h('div', { class: 'empty' }, h('p', {}, 'The stream isn\u2019t on this device yet. Tap Refresh stream to get it from Classroom.'))); return; }
      status.textContent = `Updated ${when(data.at)}. It doesn\u2019t update by itself.`;
      box.replaceChildren(...(data.posts.length ? data.posts.map(postCard) : [h('div', { class: 'empty' }, h('p', {}, 'Nothing has been posted in this class.'))]));
    });
  }

  /* ---------- Importing in the background ---------- */
  let importing = false;
  const loading = new Set(); // class ids whose lessons are still being downloaded

  const countClasses = (n) => `${n} ${n === 1 ? 'class' : 'classes'}`;

  /* The import runs behind a small banner, so the student can keep using the app. */
  function importBanner(heading = 'Importing from Classroom') {
    const bar = h('progress', { max: 1, value: 0, 'aria-label': heading });
    const title = h('strong', {}, heading);
    const detail = h('p', { class: 'muted break', role: 'status' }, 'Starting\u2026');
    const actions = h('div', { class: 'row' });
    const box = h('div', { class: 'notice import' }, title, bar, detail, actions);
    document.getElementById('notices').append(box);
    return {
      update(done, total, text) { bar.value = total ? done / total : 0; detail.textContent = text; },
      remove: () => box.remove(),
      finish(heading, text, buttons) {
        title.textContent = heading;
        detail.textContent = text;
        bar.hidden = true;
        actions.replaceChildren(...buttons.filter(Boolean), h('button', { type: 'button', class: 'btn', onclick: () => box.remove() }, 'Dismiss'));
      },
    };
  }

  /* Show newly arrived classes unless the student is in the middle of typing or has a dialog open. */
  function refreshQuietly() {
    const field = document.activeElement;
    const typing = field && (field.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(field.tagName));
    const route = (location.hash.slice(1) || 'classes').split('-')[0];
    if (typing || document.querySelector('dialog[open]') || route === 'note' || route === 'lesson') return Promise.resolve();
    return App.refresh();
  }

  async function runImport(courses) {
    if (importing) { U.toast('An import is already running.'); return; }
    importing = true;
    const banner = importBanner();
    const total = courses.length * 4; // three downloads and one save per class
    const results = new Array(courses.length);
    const problems = [];
    let steps = 0;
    let ready = 0;
    let expired = false;
    try {
      /* Make every class cell first, so they can all be opened straight away. */
      const cells = [];
      for (const course of courses) cells.push(await ensureClass(course));
      for (const cls of cells) loading.add(cls.id);
      await refreshQuietly();

      const queue = courses.map((course, i) => i);
      const worker = async () => {
        while (queue.length && !expired) {
          const i = queue.shift();
          const course = courses[i];
          try {
            results[i] = await importCourse(course, (what) => {
              steps++;
              banner.update(steps, total, `${ready} of ${courses.length} classes ready. ${course.name}: ${what}`);
            });
          } catch (err) {
            if (err.status === 401) { expired = true; token = null; } else { console.error(err); problems.push(course.name); }
          }
          loading.delete(cells[i].id);
          if (results[i]) ready++;
          banner.update(steps, total, `${ready} of ${courses.length} classes ready`);
          await refreshQuietly();
        }
      };
      await Promise.all([worker(), worker(), worker()]);
    } catch (err) {
      console.error(err);
      problems.push('the rest');
    } finally {
      importing = false;
      loading.clear();
    }
    await refreshQuietly();

    const done = results.filter(Boolean);
    if (expired || problems.length) {
      const left = courses.filter((c, i) => !results[i]);
      banner.finish(expired ? 'Google sign-in ran out' : 'Import didn\u2019t finish',
        `${countClasses(done.length)} imported. ${expired ? 'Sign in again to get the other ' + left.length + '.' : 'Couldn\u2019t import ' + problems.join(', ') + '.'}`,
        [h('button', { type: 'button', class: 'btn primary', onclick: (e) => U.busy(e.currentTarget, () => withAccess(CLASSROOM, async () => { banner.remove(); await runImport(left); })) }, 'Try again')]);
      return;
    }

    const classIds = new Set(S.all('classes').filter((c) => courses.some((x) => x.id === c.gc)).map((c) => c.id));
    const links = savable(S.all('lessons').filter((l) => classIds.has(l.classId)));
    const lessons = done.reduce((n, r) => n + r.lessons, 0);
    const deadlines = done.reduce((n, r) => n + r.deadlines, 0);
    const details = () => {
      U.modal({ title: 'Import finished', content: h('ul', {}, done.map((r) => h('li', {},
        `${r.name}: ${U.plural(r.lessons, 'new lesson')}, ${U.plural(r.deadlines, 'new deadline')}`,
        r.failed.length ? `. Couldn\u2019t read ${r.failed.join(', ')}.` : ''))) });
    };
    banner.finish('Import finished', `${countClasses(done.length)}: ${U.plural(lessons, 'new lesson')}, ${U.plural(deadlines, 'new deadline')}.${done.some((r) => r.failed.length) ? ' Some parts couldn\u2019t be read.' : ''}`,
      [h('button', { type: 'button', class: 'btn', onclick: details }, 'Details'),
        links.length > 0 && h('button', { type: 'button', class: 'btn primary', onclick: () => saveFiles(links) }, 'Show Drive files in the app')]);
  }

  function chooseCourses() {
    return withAccess(CLASSROOM, async () => {
      U.toast('Getting your classes\u2026');
      const courses = await listCourses();
      if (!courses.length) { U.toast('No active classes where this account is a student.'); return; }
      const boxes = courses.map((c) => h('input', { type: 'checkbox', checked: true, value: c.id }));
      U.modal({ title: 'Choose classes to import', submitLabel: 'Import',
        content: courses.map((c, i) => h('label', { class: 'check' }, boxes[i], h('span', { class: 'break' }, [c.name, c.section].filter(Boolean).join(' · ')))),
        onSubmit: () => {
          const chosen = courses.filter((c, i) => boxes[i].checked);
          if (!chosen.length) return 'Choose at least one class.';
          runImport(chosen).catch((err) => U.toast(explain(err)));
          return undefined;
        } });
    });
  }

  const updateClass = (cls) => withAccess(CLASSROOM, async () => {
    U.toast('Checking Classroom\u2026');
    const course = (await listCourses()).find((c) => c.id === cls.gc);
    if (!course) { U.toast('This class isn’t active in that Google account.'); return; }
    await runImport([course]);
  });

  const classroomButton = () => enabled() && h('button', { type: 'button', class: 'btn', onclick: (e) => U.busy(e.currentTarget, chooseCourses) }, 'Import from Google Classroom');

  function panel() {
    if (U.inPreview()) return null;
    if (!enabled()) {
      return h('section', { class: 'panel' }, h('h2', {}, 'Google'), h('p', {}, 'The Google Drive and Classroom connection isn’t switched on for this copy of the app yet.'));
    }
    return h('section', { class: 'panel' }, h('h2', {}, 'Google'),
      h('p', {}, 'Create Docs, Sheets and Slides from a class’s My notes tab, or import your Classroom classes. Your device talks to Google directly.'),
      h('div', { class: 'row' }, classroomButton(),
        h('button', { type: 'button', class: 'btn', onclick: cleanUpDialog }, 'Remove temporary copies'),
        h('button', { type: 'button', class: 'btn', onclick: () => {
          if (!token) { U.toast('Not connected right now.'); return; }
          google.accounts.oauth2.revoke(token.value, () => U.toast('Google disconnected'));
          token = null;
        } }, 'Disconnect')));
  }

  /* Fetch Google's sign-in script early so the first tap can open the window. */
  const prepare = () => { if (enabled() && navigator.onLine) loadSignIn().catch(() => {}); };

  App.google = { enabled, prepare, noteButtons, classroomButton, updateClass, panel, savable, saveFiles, renderStream, loading: (id) => loading.has(id) };
})();
