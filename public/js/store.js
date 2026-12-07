/* Everything is saved in this browser (IndexedDB). Sign-in and sync can plug in here later. */
(function () {
  const U = App.u;
  const DB_NAME = 'study-desk';
  const RECORDS = ['classes', 'lessons', 'notes', 'events', 'meta'];
  const cache = Object.fromEntries(RECORDS.map((s) => [s, new Map()]));
  const memoryFiles = new Map();
  const fileIds = new Set(); // which lessons have their file on this device
  let db = null;

  App.COLORS = ['#3457d5', '#0f7b6c', '#2f7d32', '#a8620a', '#c2410c', '#b4235a', '#6d3fc0', '#475569'];
  const DEFAULT_TYPES = [
    { id: 'class', name: 'Class', color: '#3457d5' },
    { id: 'exam', name: 'Exam', color: '#c0262d' },
    { id: 'due', name: 'Deadline', color: '#b86e00' },
    { id: 'study', name: 'Study time', color: '#0f7b6c' },
    { id: 'other', name: 'Other', color: '#6d3fc0' },
  ];

  function open() {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Storage did not respond')), 5000);
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        for (const name of [...RECORDS, 'files']) req.result.createObjectStore(name, { keyPath: 'id' });
      };
      req.onsuccess = () => { clearTimeout(timer); resolve(req.result); };
      req.onerror = () => { clearTimeout(timer); reject(req.error); };
    });
  }

  function run(stores, mode, work) {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(stores, mode);
      const req = work(tx);
      tx.oncomplete = () => resolve(req && req.result);
      tx.onerror = tx.onabort = () => reject(tx.error || new Error('Storage failed'));
    });
  }

  async function erase(name, id) {
    if (db) await run(name, 'readwrite', (tx) => tx.objectStore(name).delete(id));
    cache[name].delete(id);
  }
  async function eraseFile(id) {
    if (db) await run('files', 'readwrite', (tx) => tx.objectStore('files').delete(id));
    memoryFiles.delete(id);
    fileIds.delete(id);
  }
  async function changed(name, id) {
    if (store.onChange && !(name === 'meta' && id === 'sync')) await store.onChange(name, id);
  }

  const store = {
    persistent: true,

    async init() {
      try {
        db = await open();
        for (const name of RECORDS) {
          const rows = await run(name, 'readonly', (tx) => tx.objectStore(name).getAll());
          for (const row of rows) cache[name].set(row.id, row);
        }
        for (const key of await run('files', 'readonly', (tx) => tx.objectStore('files').getAllKeys())) fileIds.add(key);
      } catch (err) {
        console.warn('Saving is unavailable:', err);
        db = null;
        store.persistent = false;
      }
    },

    all: (name) => [...cache[name].values()],
    get: (name, id) => cache[name].get(id),
    where: (name, key, value) => store.all(name).filter((r) => r[key] === value),

    async put(name, row) {
      if (db) await run(name, 'readwrite', (tx) => tx.objectStore(name).put(row));
      cache[name].set(row.id, row);
      await changed(name, row.id);
      return row;
    },
    async remove(name, id) {
      await erase(name, id);
      await changed(name, id);
    },
    /* A change arriving from the account: saved without being queued to send back. */
    async apply(name, id, row) {
      if (!RECORDS.includes(name) || id === 'sync') return false;
      const old = cache[name].get(id);
      if (row) {
        if (old && JSON.stringify(old) === JSON.stringify(row)) return false;
        if (db) await run(name, 'readwrite', (tx) => tx.objectStore(name).put(row));
        cache[name].set(id, row);
        return true;
      }
      if (name === 'lessons') await eraseFile(id);
      if (name === 'classes') await eraseFile(`stream${id}`);
      if (!old) return false;
      await erase(name, id);
      return true;
    },
    hasFile: (id) => fileIds.has(id),

    async putFile(id, blob) {
      const row = { id, buffer: await blob.arrayBuffer() };
      if (db) await run('files', 'readwrite', (tx) => tx.objectStore('files').put(row));
      else memoryFiles.set(id, row);
      fileIds.add(id);
    },
    async getFile(id) {
      const row = db ? await run('files', 'readonly', (tx) => tx.objectStore('files').get(id)) : memoryFiles.get(id);
      return row ? row.buffer : null;
    },
    async removeLesson(id) {
      await eraseFile(id);
      await store.remove('lessons', id);
    },
    async removeClass(id) {
      for (const l of store.where('lessons', 'classId', id)) await store.removeLesson(l.id);
      for (const n of store.where('notes', 'classId', id)) await store.remove('notes', n.id);
      for (const e of store.where('events', 'classId', id)) await store.remove('events', e.id);
      await eraseFile(`stream${id}`);
      await store.remove('classes', id);
    },

    /* Replace or clear everything in one transaction, so a failure leaves the old data intact. */
    async replaceAll(data, { keepSync = true } = {}) {
      const files = data.files || [];
      const link = keepSync && store.get('meta', 'sync');
      if (link) data = { ...data, meta: [...(data.meta || []).filter((m) => m.id !== 'sync'), link] };
      const touched = new Set(RECORDS.flatMap((name) => [...cache[name].keys(), ...(data[name] || []).map((r) => r.id)].map((id) => `${name} ${id}`)));
      if (db) {
        await run([...RECORDS, 'files'], 'readwrite', (tx) => {
          for (const name of [...RECORDS, 'files']) tx.objectStore(name).clear();
          for (const name of RECORDS) for (const row of data[name] || []) tx.objectStore(name).put(row);
          for (const row of files) tx.objectStore('files').put(row);
        });
      }
      for (const name of RECORDS) {
        cache[name].clear();
        for (const row of data[name] || []) cache[name].set(row.id, row);
      }
      memoryFiles.clear();
      if (!db) for (const row of files) memoryFiles.set(row.id, row);
      fileIds.clear();
      for (const row of files) fileIds.add(row.id);
      if (link) for (const key of touched) await changed(...key.split(' '));
    },
    /* Clears this device only. Nothing is deleted from the account. */
    wipe: () => store.replaceAll({ meta: [{ ...store.settings(), seeded: true }] }, { keepSync: false }),

    settings: () => ({ id: 'settings', weekStart: 1, calView: 'month', ...store.get('meta', 'settings') }),
    saveSettings: (changes) => store.put('meta', { ...store.settings(), ...changes }),
    types: () => (store.get('meta', 'types') || { list: DEFAULT_TYPES }).list,
    typeOf: (id) => store.types().find((t) => t.id === id) || store.types()[0],
    saveTypes: (list) => store.put('meta', { id: 'types', list }),
    links: () => (store.get('meta', 'links') || { list: [] }).list,
    saveLinks: (list) => store.put('meta', { id: 'links', list }),
    removeFile: (id) => eraseFile(id),
    look: () => store.cleanLook(store.get('meta', 'look') || {}),
    saveLook: (changes) => store.put('meta', { ...store.look(), ...changes, id: 'look' }),
  };

  /* ---------- Backup ---------- */
  const toBase64 = (buffer) => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(new Blob([buffer]));
  });
  const fromBase64 = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0)).buffer;

  store.exportBackup = async () => {
    const data = { app: 'study-desk', version: 1, exportedAt: new Date().toISOString() };
    for (const name of RECORDS) data[name] = store.all(name).filter((r) => !(name === 'meta' && r.id === 'sync'));
    data.files = [];
    for (const lesson of store.all('lessons')) {
      if (lesson.kind !== 'file') continue;
      const buffer = await store.getFile(lesson.id);
      if (buffer) data.files.push({ id: lesson.id, data: await toBase64(buffer) });
    }
    return new Blob([JSON.stringify(data)], { type: 'application/json' });
  };

  const text = (v, max = 200000) => (typeof v === 'string' ? v.slice(0, max) : '');
  const color = (v) => (/^#[0-9a-f]{6}$/i.test(v) ? v : App.COLORS[0]);
  const id = (v) => (/^[a-z0-9]{1,40}$/i.test(v) ? v : null);

  /* Appearance choices. Anything unknown falls back to the plain default. */
  store.cleanLook = (m) => {
    const hex = (v, fallback) => (/^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : fallback);
    const range = (v, lo, hi, fallback) => (Number.isFinite(Number(v)) && v !== '' && v !== null ? Math.min(hi, Math.max(lo, Math.round(Number(v)))) : fallback);
    return { id: 'look', mode: ['preset', 'color', 'gradient', 'photo'].includes(m.mode) ? m.mode : 'preset',
      preset: typeof m.preset === 'string' && /^[a-z]{1,20}$/.test(m.preset) ? m.preset : 'plain',
      color: hex(m.color, '#dfe8ff'), color2: hex(m.color2, '#f3e1ff'), angle: range(m.angle, 0, 360, 160), veil: range(m.veil, 20, 95, 60),
      theme: ['auto', 'light', 'dark'].includes(m.theme) ? m.theme : 'auto', haptics: m.haptics !== false, labels: m.labels !== false };
  };

  /* A backup is outside input, so every field is checked before it is stored. */
  store.readBackup = (json) => {
    let raw;
    try { raw = JSON.parse(json); } catch { return null; }
    if (!raw || raw.app !== 'study-desk' || raw.version !== 1) return null;
    const rows = (list) => (Array.isArray(list) ? list.filter((r) => r && typeof r === 'object') : []);
    const keep = (list, map) => rows(list).filter((r) => id(r.id)).map(map);
    const data = {
      classes: keep(raw.classes, (r) => ({ id: r.id, name: text(r.name, 80) || 'Class', teacher: text(r.teacher, 80),
        section: text(r.section, 80), color: color(r.color), createdAt: Number(r.createdAt) || 0, example: !!r.example, gc: text(r.gc, 40),
        gcSeen: Array.isArray(r.gcSeen) ? r.gcSeen.filter(id) : [] })),
      lessons: keep(raw.lessons, (r) => ({ id: r.id, classId: text(r.classId, 40), title: text(r.title, 160) || 'Lesson',
        kind: r.kind === 'link' ? 'link' : 'file', fileName: text(r.fileName, 200), size: Number(r.size) || 0,
        url: U.safeUrl(r.url) || '', note: text(r.note), addedAt: Number(r.addedAt) || 0 })),
      notes: keep(raw.notes, (r) => ({ id: r.id, classId: text(r.classId, 40), title: text(r.title, 160), body: text(r.body),
        kind: r.kind === 'gdoc' ? 'gdoc' : 'text', url: U.safeUrl(r.url) || '', updatedAt: Number(r.updatedAt) || 0 })),
      events: keep(raw.events, (r) => r).filter((r) => U.isDate(r.date)).map((r) => ({
        id: r.id, title: text(r.title, 120) || 'Event', typeId: text(r.typeId, 40), classId: text(r.classId, 40), date: r.date,
        allDay: !!r.allDay || !U.isTime(r.start) || !U.isTime(r.end), start: U.isTime(r.start) ? r.start : '08:00',
        end: U.isTime(r.end) ? r.end : '09:00', repeat: ['daily', 'weekly', 'monthly'].includes(r.repeat) ? r.repeat : 'none',
        days: Array.isArray(r.days) ? r.days.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6) : [],
        until: U.isDate(r.until) ? r.until : '', skip: Array.isArray(r.skip) ? r.skip.filter(U.isDate) : [],
        location: text(r.location, 120), notes: text(r.notes, 4000), task: !!r.task, done: !!r.done, edited: !!r.edited })),
      meta: [],
      files: [],
    };
    for (const m of rows(raw.meta)) {
      if (m.id === 'settings') data.meta.push({ id: 'settings', weekStart: m.weekStart === 0 ? 0 : 1,
        calView: ['month', 'week', 'upcoming'].includes(m.calView) ? m.calView : 'month', convert: m.convert !== false, seeded: !!m.seeded });
      if (m.id === 'types') {
        const list = keep(m.list, (t) => ({ id: t.id, name: text(t.name, 40) || 'Type', color: color(t.color) }));
        if (list.length) data.meta.push({ id: 'types', list });
      }
      if (m.id === 'look') data.meta.push(store.cleanLook(m));
      if (m.id === 'links') data.meta.push({ id: 'links', list: keep(m.list, (l) => ({ id: l.id, name: text(l.name, 60), url: U.safeUrl(l.url) })).filter((l) => l.url) });
    }
    try {
      data.files = keep(raw.files, (f) => ({ id: f.id, buffer: fromBase64(text(f.data, Infinity)) }));
    } catch { return null; }
    return data;
  };

  /* One record from outside, checked the same way as a backup. */
  store.clean = (name, row) => {
    const data = store.readBackup(JSON.stringify({ app: 'study-desk', version: 1, [name]: [row] }));
    return (data && data[name] && data[name][0]) || null;
  };

  /* ---------- Example content, clearly marked ---------- */
  store.loadExamples = async () => {
    const today = U.today();
    const make = async (name, colorValue) => store.put('classes', { id: U.uid(), name, teacher: 'Teacher name',
      section: 'Section A', color: colorValue, createdAt: Date.now(), example: true });
    const math = await make('General Mathematics', App.COLORS[0]);
    const bio = await make('Biology', App.COLORS[1]);
    const eng = await make('English', App.COLORS[5]);

    const lessonText = 'Functions and their graphs\n\n1. A function gives exactly one output for each input.\n2. Use the vertical line test on a graph.\n3. Domain is every allowed input. Range is every output.\n';
    const lessonId = U.uid();
    const blob = new Blob([lessonText], { type: 'text/plain' });
    await store.putFile(lessonId, blob);
    await store.put('lessons', { id: lessonId, classId: math.id, title: 'Lesson 1: Functions', kind: 'file',
      fileName: 'functions.txt', size: blob.size, url: '', note: 'Ask about the range of square root functions.', addedAt: Date.now() });
    await store.put('notes', { id: U.uid(), classId: math.id, title: 'Review before the quiz', kind: 'text', url: '',
      body: 'Domain: allowed x values\nRange: resulting y values\nPractice items 1 to 10', updatedAt: Date.now() });

    const event = (title, typeId, cls, date, extra) => store.put('events', { id: U.uid(), title, typeId, classId: cls.id, date,
      allDay: false, start: '08:00', end: '09:30', repeat: 'none', days: [], until: '', skip: [], location: '', notes: '', ...extra });
    await event('Math class', 'class', math, today, { repeat: 'weekly', days: [1, 3, 5], location: 'Room 204' });
    await event('Biology class', 'class', bio, today, { repeat: 'weekly', days: [2, 4], start: '10:00', end: '11:30' });
    await event('Functions quiz', 'exam', math, U.addDays(today, 5), { start: '13:00', end: '14:00' });
    await event('Essay draft due', 'due', eng, U.addDays(today, 2), { allDay: true, task: true });
    await store.saveSettings({ seeded: true });
  };

  store.removeExamples = async () => {
    for (const c of store.where('classes', 'example', true)) await store.removeClass(c.id);
  };

  App.store = store;
})();
