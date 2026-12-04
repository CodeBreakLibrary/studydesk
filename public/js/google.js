/* Google plugin: Docs, Sheets, Slides, Drive and Classroom. The browser talks to Google directly. */
(function () {
  const U = App.u;
  const h = U.h;
  const S = App.store;
  const AUTH = 'https://www.googleapis.com/auth/';
  /* drive.file only covers files this app creates or the student picks. */
  const DRIVE = [AUTH + 'drive.file'];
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

  async function api(url, options = {}) {
    const response = await fetch(url, { ...options, headers: { ...options.headers, Authorization: `Bearer ${token.value}` } });
    if (!response.ok) throw Object.assign(new Error(`Google ${response.status}`), { status: response.status });
    return response.json();
  }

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

  function pick(cls) {
    return withAccess(DRIVE, async () => {
      await load('https://apis.google.com/js/api.js');
      await new Promise((resolve, reject) => gapi.load('picker', { callback: resolve, onerror: () => reject(new Error('offline')) }));
      new google.picker.PickerBuilder()
        .setAppId(config().projectNumber)
        .setDeveloperKey(config().apiKey)
        .setOAuthToken(token.value)
        .addView(google.picker.ViewId.DOCS)
        .enableFeature(google.picker.Feature.MULTISELECT_ENABLED)
        .setCallback(U.guard(async (data) => {
          if (data.action !== google.picker.Action.PICKED) return;
          let added = 0;
          for (const doc of data.docs) {
            const url = U.safeUrl(doc.url);
            if (url) { await saveLink(cls, doc.name || 'Drive file', url); added++; }
          }
          App.refresh();
          U.toast(`${U.plural(added, 'file')} attached`);
        }))
        .build()
        .setVisible(true);
    });
  }

  function noteButtons(cls) {
    if (!enabled()) return null;
    return [h('button', { type: 'button', class: 'btn', onclick: () => createDialog(cls) }, 'New Doc, Sheet or Slides'),
      pickerEnabled() && h('button', { type: 'button', class: 'btn', onclick: (e) => U.busy(e.currentTarget, () => pick(cls)) }, 'Attach from Drive')];
  }

  /* ---------- Classroom import ---------- */
  async function listAll(path, key) {
    const out = [];
    let page = '';
    do {
      const url = new URL(`https://classroom.googleapis.com/v1/${path}`);
      url.searchParams.set('pageSize', '100');
      if (page) url.searchParams.set('pageToken', page);
      const data = await api(url.href);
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

  async function importCourse(course, step) {
    const parts = [['courseWorkMaterials', 'courseWorkMaterial', 'materials'], ['courseWork', 'courseWork', 'classwork'], ['announcements', 'announcements', 'announcements']];
    const results = {};
    const failed = [];
    for (const [path, key, label] of parts) {
      step(`reading ${label}`);
      try { results[path] = await listAll(`courses/${encodeURIComponent(course.id)}/${path}`, key); } catch (err) {
        if (err.status === 401) throw err;
        console.warn(err);
        results[path] = [];
        failed.push(label);
      }
    }

    step('saving to this device');
    const existing = S.where('classes', 'gc', course.id)[0];
    const cls = existing || { id: stableId('gc', course.id), createdAt: Date.now(), name: String(course.name || 'Class').slice(0, 80),
      teacher: '', section: String(course.section || '').slice(0, 80), color: App.COLORS[S.all('classes').length % App.COLORS.length], gc: course.id };
    /* Anything imported before and since removed by the student stays removed. */
    const seen = new Set(cls.gcSeen || []);
    await S.put('classes', cls);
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
      if (old) { await S.put('events', { ...old, ...due }); continue; }
      if (seen.has(id)) continue;
      await S.put('events', { id, classId: cls.id, typeId: 'due', title: String(work.title || 'Classwork').slice(0, 120), repeat: 'none', days: [], until: '', skip: [],
        location: '', notes: U.safeUrl(work.alternateLink) || '', ...due });
      seen.add(id);
      deadlines++;
    }

    await S.put('classes', { ...S.get('classes', cls.id), gcSeen: [...seen] });
    return { lessons, deadlines, failed, name: cls.name };
  }

  let importing = false;
  async function runImport(courses) {
    if (importing) { U.toast('An import is already running.'); return; }
    importing = true;
    const progress = U.progress('Importing from Classroom');
    const total = courses.length * 4; // three downloads and one save per class
    const done = [];
    let steps = 0;
    try {
      for (const [i, course] of courses.entries()) {
        done.push(await importCourse(course, (what) => progress.update(steps++, total, `Class ${i + 1} of ${courses.length}: ${course.name}, ${what}`)));
      }
      progress.update(total, total, 'Done');
    } finally {
      importing = false;
      progress.close();
      await App.refresh();
    }
    U.modal({ title: 'Import finished', content: h('ul', {}, done.map((r) => h('li', {},
      `${r.name}: ${U.plural(r.lessons, 'new lesson')}, ${U.plural(r.deadlines, 'new deadline')}`,
      r.failed.length ? `. Couldn\u2019t read ${r.failed.join(', ')}.` : ''))) });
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
        h('button', { type: 'button', class: 'btn', onclick: () => {
          if (!token) { U.toast('Not connected right now.'); return; }
          google.accounts.oauth2.revoke(token.value, () => U.toast('Google disconnected'));
          token = null;
        } }, 'Disconnect')));
  }

  /* Fetch Google's sign-in script early so the first tap can open the window. */
  const prepare = () => { if (enabled() && navigator.onLine) loadSignIn().catch(() => {}); };

  App.google = { enabled, prepare, noteButtons, classroomButton, updateClass, panel };
})();
