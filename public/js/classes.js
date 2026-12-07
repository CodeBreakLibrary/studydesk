/* Class grid, class pages, lessons and notes. */
(function () {
  const U = App.u;
  const h = U.h;
  const S = App.store;
  const MAX_FILE = 50 * 1024 * 1024;

  const byName = (a, b) => a.createdAt - b.createdAt;

  function cover(cls, tag = 'h2') {
    const sub = [cls.teacher, cls.section].filter(Boolean).join(' · ');
    return h('div', { class: 'cover', vars: { '--c': cls.color } },
      h('div', { class: 'label' },
        h(tag, {}, cls.name),
        h('p', {}, sub || ' ')));
  }

  /* ---------- Class dialogs ---------- */
  function classDialog(cls) {
    const name = h('input', { id: 'class-name', type: 'text', maxlength: 80, value: cls ? cls.name : '', placeholder: 'e.g. General Mathematics' });
    const teacher = h('input', { id: 'class-teacher', type: 'text', maxlength: 80, value: cls ? cls.teacher : '' });
    const section = h('input', { id: 'class-section', type: 'text', maxlength: 80, value: cls ? cls.section : '' });
    const current = cls ? cls.color : App.COLORS[S.all('classes').length % App.COLORS.length];
    const swatches = h('fieldset', { class: 'swatches' }, h('legend', {}, 'Cover color'),
      App.COLORS.map((c, i) => h('label', { vars: { '--c': c } },
        h('input', { type: 'radio', name: 'color', value: c, checked: c === current, 'aria-label': `Color ${i + 1}` }), h('span', {}))));
    U.modal({
      title: cls ? 'Edit class' : 'Add class',
      submitLabel: cls ? 'Save' : 'Add class',
      content: [U.field('Class name', name), U.field('Teacher', teacher), U.field('Section', section), swatches],
      onSubmit: async (form) => {
        if (!name.value.trim()) return 'Enter a class name.';
        await S.put('classes', {
          ...(cls || { id: U.uid(), createdAt: Date.now() }),
          name: name.value.trim(), teacher: teacher.value.trim(), section: section.value.trim(),
          color: new FormData(form).get('color') || current,
        });
        App.refresh();
      },
    });
    if (!cls) name.focus();
  }

  async function removeClass(cls) {
    const lessons = S.where('lessons', 'classId', cls.id).length;
    const notes = S.where('notes', 'classId', cls.id).length;
    const events = S.where('events', 'classId', cls.id).length;
    const ok = await U.confirm(`Remove ${cls.name}?`,
      `This deletes ${U.plural(lessons, 'lesson')}, ${U.plural(notes, 'note')} and ${U.plural(events, 'calendar event')} ${App.sync.where()}. You can’t undo it.`,
      'Remove class');
    if (!ok) return;
    await U.guard(S.removeClass)(cls.id);
    if (location.hash === '#classes' || !location.hash) App.refresh(); else location.hash = '#classes';
  }

  const classMenu = (cls) => U.menu(cls.name, [
    { label: 'Rename', run: () => U.askText({ title: 'Rename class', label: 'Class name', value: cls.name,
      onSave: async (v) => { await S.put('classes', { ...cls, name: v.slice(0, 80) }); App.refresh(); } }) },
    { label: 'Edit details and color', run: () => classDialog(cls) },
    ...(cls.gc && App.google.enabled() ? [{ label: 'Update from Google Classroom', run: () => App.google.updateClass(cls) }] : []),
    { label: 'Remove class', danger: true, run: () => removeClass(cls) },
  ]);

  const moreButton = (label, onclick) => h('button', { type: 'button', class: 'more', 'aria-label': label, onclick }, '⋯');

  /* ---------- Class grid ---------- */
  function renderGrid(view) {
    const classes = S.all('classes').sort(byName);
    view.append(h('div', { class: 'head' }, h('h1', {}, 'Classes'),
      h('button', { type: 'button', class: 'btn primary', onclick: () => classDialog() }, 'Add class')));
    if (App.google.enabled()) view.append(h('div', { class: 'row' }, App.google.classroomButton()));

    if (!classes.length) {
      view.append(h('div', { class: 'empty' },
        h('p', {}, 'No classes yet. Add one for each subject, then upload your teacher’s files into it.'),
        h('div', { class: 'row' },
          h('button', { type: 'button', class: 'btn primary', onclick: () => classDialog() }, 'Add your first class'),
          h('button', { type: 'button', class: 'btn', onclick: (e) => U.busy(e.currentTarget, U.guard(async () => { await S.loadExamples(); await App.refresh(); })) }, 'Try with examples'))));
      return;
    }

    view.append(h('div', { class: 'grid' }, classes.map((cls) => {
      const next = App.calendar.nextFor(cls.id);
      return h('article', { class: 'cell' },
        h('a', { href: `#class-${cls.id}` },
          cover(cls),
          h('div', { class: 'cell-info' },
            h('p', {}, `${U.plural(S.where('lessons', 'classId', cls.id).length, 'lesson')} · ${U.plural(S.where('notes', 'classId', cls.id).length, 'note')}`),
            h('p', { class: 'next' }, next ? `${next.event.title}: ${U.relative(next.date).toLowerCase()}` : 'Nothing scheduled'),
            cls.example && h('span', { class: 'tag' }, 'Example'),
            App.google.loading(cls.id) && h('span', { class: 'tag' }, 'Getting lessons\u2026'))),
        moreButton(`Options for ${cls.name}`, () => classMenu(cls)));
    })));
  }

  /* ---------- One class ---------- */
  function renderClass(view, id, tab) {
    const cls = S.get('classes', id);
    if (!cls) return App.missing(view);
    const lessons = S.where('lessons', 'classId', id);
    const notes = S.where('notes', 'classId', id);
    const tabLink = (key, hash, label) => h('a', { href: `#${hash}-${id}`, 'aria-current': tab === key ? 'page' : null }, label);

    view.append(
      h('a', { class: 'back', href: '#classes' }, '← Classes'),
      h('div', { class: 'cell banner' }, cover(cls, 'h1'), moreButton(`Options for ${cls.name}`, () => classMenu(cls))),
      h('nav', { class: 'segment', 'aria-label': 'Class sections' },
        cls.gc && tabLink('stream', 'stream', 'Stream'),
        tabLink('lessons', 'class', `Lessons ${lessons.length || ''}`),
        tabLink('notes', 'notes', `My notes ${notes.length || ''}`),
        tabLink('schedule', 'plan', 'Schedule')));

    if (tab === 'lessons') renderLessons(view, cls, lessons);
    else if (tab === 'notes') renderNotes(view, cls, notes);
    else if (tab === 'stream' && cls.gc) App.google.renderStream(view, cls);
    else App.calendar.renderForClass(view, cls);
  }

  /* ---------- Lessons ---------- */
  async function addFiles(cls, files) {
    let added = 0;
    const skipped = [];
    for (const file of files) {
      if (!U.fileType(file.name)) { skipped.push(`${file.name}: file type not supported`); continue; }
      if (file.size > MAX_FILE) { skipped.push(`${file.name}: larger than 50 MB`); continue; }
      const id = U.uid();
      try {
        await S.putFile(id, file);
        await S.put('lessons', { id, classId: cls.id, title: file.name.replace(/\.[^.]+$/, '').slice(0, 160), kind: 'file',
          fileName: file.name, size: file.size, url: '', note: '', addedAt: Date.now() });
        added++;
      } catch (err) { console.error(err); skipped.push(`${file.name}: ${U.errorText(err)}`); }
    }
    App.refresh();
    if (skipped.length) U.modal({ title: 'Some files weren’t added', content: h('ul', {}, skipped.map((s) => h('li', {}, s))) });
    else if (added) U.toast(`${U.plural(added, 'lesson')} added`);
  }

  function linkDialog(cls) {
    const title = h('input', { id: 'link-title', type: 'text', maxlength: 160 });
    const url = h('input', { id: 'link-url', type: 'url', inputmode: 'url', placeholder: 'https://' });
    U.modal({ title: 'Add a lesson link', submitLabel: 'Add link', content: [U.field('Title', title), U.field('Link', url, 'For files your teacher shared on Drive, Slides or a website.')],
      onSubmit: async () => {
        const safe = U.safeUrl(url.value);
        if (!title.value.trim()) return 'Enter a title.';
        if (!safe) return 'Paste a full link that starts with https://';
        await S.put('lessons', { id: U.uid(), classId: cls.id, title: title.value.trim(), kind: 'link', fileName: '', size: 0, url: safe, note: '', addedAt: Date.now() });
        App.refresh();
      } });
  }

  async function removeLesson(lesson) {
    if (!await U.confirm(`Remove ${lesson.title}?`, `This deletes the lesson and your notes on it ${App.sync.where()}.`, 'Remove lesson')) return;
    await U.guard(S.removeLesson)(lesson.id);
    if (location.hash.startsWith('#lesson-')) location.hash = `#class-${lesson.classId}`; else App.refresh();
  }
  const renameLesson = (lesson) => U.askText({ title: 'Rename lesson', label: 'Title', value: lesson.title,
    onSave: async (v) => { await S.put('lessons', { ...S.get('lessons', lesson.id), title: v }); App.refresh(); } });

  function renderLessons(view, cls, lessons) {
    const input = h('input', { id: 'upload', class: 'visually-hidden', type: 'file', multiple: true, accept: U.accept,
      onchange: (e) => {
        const files = [...e.target.files];
        e.target.value = '';
        const label = e.target.parentNode;
        label.classList.add('busy');
        U.toast(`Adding ${U.plural(files.length, 'file')}\u2026`);
        addFiles(cls, files).finally(() => label.classList.remove('busy'));
      } });
    view.append(h('div', { class: 'row tools' },
      h('label', { class: 'btn primary file' }, 'Upload files', input),
      h('button', { type: 'button', class: 'btn', onclick: () => linkDialog(cls) }, 'Add link')));
    const links = App.google.savable(lessons);
    if (links.length) {
      view.append(h('div', { class: 'row tools' },
        h('button', { type: 'button', class: 'btn', onclick: () => App.google.saveFiles(links) }, `Show Drive files in the app (${links.length})`)));
    }

    if (!lessons.length) {
      view.append(h('div', { class: 'empty' }, h('p', {}, 'Upload the PDF, slides or documents your teacher posted. They stay on this device.')));
      return;
    }
    view.append(h('ul', { class: 'list' }, lessons.sort((a, b) => b.addedAt - a.addedAt).map((l) => {
      const type = l.kind === 'link' ? { label: 'LINK' } : U.fileType(l.fileName) || { label: 'FILE' };
      const detail = [l.kind === 'file' ? U.fmtSize(l.size) : new URL(U.safeUrl(l.url) || 'https://unknown').hostname,
        l.kind === 'file' && !S.hasFile(l.id) ? 'not on this device' : l.kind === 'file' && l.url && 'Drive backup',
        l.note && 'has your notes'].filter(Boolean).join(' · ');
      return h('li', {},
        h('a', { href: `#lesson-${l.id}` }, h('span', { class: 'badge' }, type.label),
          h('span', { class: 'main' }, h('strong', {}, l.title), h('small', {}, detail))),
        moreButton(`Options for ${l.title}`, () => U.menu(l.title, [
          { label: 'Rename', run: () => renameLesson(l) },
          { label: 'Remove lesson', danger: true, run: () => removeLesson(l) },
        ])));
    })));
  }

  /* ---------- Lesson reader ---------- */
  let pdfLibrary = null;
  function loadPdfLibrary() {
    if (!pdfLibrary) {
      const at = (path) => new URL(path, document.baseURI).href;
      pdfLibrary = import(at('vendor/pdf.min.js')).then((lib) => {
        lib.GlobalWorkerOptions.workerSrc = at('vendor/pdf.worker.min.js');
        return lib;
      }).catch((err) => { pdfLibrary = null; throw err; });
    }
    return pdfLibrary;
  }

  /* Draws pages only while they are near the screen, so long slide decks don't exhaust phone memory. */
  async function showPdf(box, buffer) {
    const lib = await loadPdfLibrary();
    const at = (path) => new URL(path, document.baseURI).href;
    const task = lib.getDocument({ data: new Uint8Array(buffer.slice(0)), isEvalSupported: false,
      standardFontDataUrl: at('vendor/standard_fonts/'), wasmUrl: at('vendor/wasm/') });
    const doc = await task.promise;
    const first = (await doc.getPage(1)).getViewport({ scale: 1 });
    const pages = h('div', { class: 'pages' });
    box.replaceChildren(h('p', { class: 'muted' }, U.plural(doc.numPages, 'page')), pages);

    const running = new Map();
    const release = (slot) => {
      const job = running.get(slot);
      if (job) { job.cancelled = true; if (job.render) job.render.cancel(); running.delete(slot); }
      slot.replaceChildren();
    };
    const draw = async (slot) => {
      if (running.has(slot)) return;
      const job = {};
      running.set(slot, job);
      try {
        const page = await doc.getPage(Number(slot.dataset.page));
        if (job.cancelled) return;
        const base = page.getViewport({ scale: 1 });
        slot.style.aspectRatio = `${base.width} / ${base.height}`;
        const scale = (slot.clientWidth || 600) / base.width * Math.min(window.devicePixelRatio || 1, 2);
        const viewport = page.getViewport({ scale });
        const canvas = h('canvas', { width: Math.floor(viewport.width), height: Math.floor(viewport.height) });
        job.render = page.render({ canvas, viewport });
        await job.render.promise;
        if (!job.cancelled) slot.replaceChildren(canvas);
      } catch (err) {
        if (!job.cancelled && err.name !== 'RenderingCancelledException') {
          console.error(err);
          slot.replaceChildren(h('p', {}, 'This page couldn’t be shown.'));
        }
      }
    };
    const observer = new IntersectionObserver((entries) => {
      for (const e of entries) (e.isIntersecting ? draw : release)(e.target);
    }, { rootMargin: '900px 0px' });
    for (let n = 1; n <= doc.numPages; n++) {
      const slot = h('div', { class: 'page', 'data-page': n, role: 'img', 'aria-label': `Page ${n}` });
      slot.style.aspectRatio = `${first.width} / ${first.height}`;
      pages.append(slot);
      observer.observe(slot);
    }
    return () => { observer.disconnect(); for (const slot of [...running.keys()]) release(slot); task.destroy(); };
  }

  /* Text for Ask AI. Scanned pages have none. */
  async function pdfText(buffer) {
    const lib = await loadPdfLibrary();
    const task = lib.getDocument({ data: new Uint8Array(buffer.slice(0)), isEvalSupported: false });
    try {
      const doc = await task.promise;
      let out = '';
      for (let n = 1; n <= doc.numPages && out.length < 30000; n++) {
        const content = await (await doc.getPage(n)).getTextContent();
        out += content.items.map((i) => (i.str || '') + (i.hasEOL ? '\n' : '')).join('') + '\n\n';
      }
      return out.trim();
    } finally { task.destroy(); }
  }

  /* For a lesson that synced from another device without its file. */
  function attachButton(lesson) {
    const input = h('input', { id: 'attach', class: 'visually-hidden', type: 'file', accept: U.accept,
      onchange: U.guard(async (e) => {
        const file = e.target.files[0];
        e.target.value = '';
        if (!file) return;
        if (!U.fileType(file.name) || file.size > MAX_FILE) { U.toast('Choose a supported file under 50 MB.'); return; }
        await S.putFile(lesson.id, file);
        await S.put('lessons', { ...S.get('lessons', lesson.id), fileName: file.name, size: file.size });
        await App.refresh();
      }) });
    return h('label', { class: 'btn file' }, 'Add the file here', input);
  }

  function renderLesson(view, id) {
    const lesson = S.get('lessons', id);
    if (!lesson) return App.missing(view);
    const token = App.token;
    const type = lesson.kind === 'file' ? U.fileType(lesson.fileName) : null;
    const preview = h('div', { class: 'preview' }, h('p', { class: 'muted' }, 'Opening…'));
    const status = h('small', { class: 'muted', role: 'status' }, 'Saves as you type');
    const area = h('textarea', { id: 'lesson-note', value: lesson.note, placeholder: 'Write your own notes about this lesson', 'aria-label': 'My notes on this lesson' });
    const saver = U.autosave(async () => {
      const current = S.get('lessons', id);
      if (current) await S.put('lessons', { ...current, note: area.value });
    }, status);
    area.addEventListener('input', saver.touch);
    const side = h('div', { class: 'side' }, h('h2', {}, 'My notes'), area, status);
    const reader = h('div', { class: 'reader show-file' }, preview, side);
    const pick = (which) => (e) => {
      reader.className = `reader show-${which}`;
      for (const b of e.target.parentNode.children) b.setAttribute('aria-pressed', String(b === e.target));
    };
    let readText = async () => '';
    const actions = h('div', { class: 'row tools' }, App.ai.button(() => ({ title: lesson.title, getContent: async () => {
      const parts = [await readText(), area.value && `My notes:\n${area.value}`, lesson.kind === 'link' && `Link: ${lesson.url}`];
      return parts.filter(Boolean).join('\n\n');
    } })));

    view.append(
      h('a', { class: 'back', href: `#class-${lesson.classId}` }, `← ${(S.get('classes', lesson.classId) || {}).name || 'Class'}`),
      h('div', { class: 'head' }, h('h1', {}, lesson.title),
        moreButton('Lesson options', () => U.menu(lesson.title, [
          { label: 'Rename', run: () => renameLesson(lesson) },
          { label: 'Remove lesson', danger: true, run: () => removeLesson(lesson) },
        ]))),
      actions,
      h('div', { class: 'segment phone-only', role: 'group', 'aria-label': 'Show' },
        h('button', { type: 'button', 'aria-pressed': 'true', onclick: pick('file') }, 'Lesson'),
        h('button', { type: 'button', 'aria-pressed': 'false', onclick: pick('notes') }, 'My notes')),
      reader);

    let cleanup = null;
    let objectUrl = null;
    App.flush = saver.flush;
    App.leave = async () => {
      await saver.flush();
      if (cleanup) cleanup();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };

    if (lesson.kind === 'link') {
      const url = U.safeUrl(lesson.url);
      const canSave = App.google.savable([lesson]).length > 0;
      preview.replaceChildren(h('div', { class: 'empty' }, h('p', { class: 'break' }, url || 'This link is no longer valid.'),
        h('div', { class: 'row' },
          canSave && h('button', { type: 'button', class: 'btn primary', onclick: () => App.google.saveFiles([lesson]) }, 'Show it in the app'),
          url && U.external(url, { class: canSave ? 'btn' : 'btn primary' }, 'Open link ↗'))));
      return;
    }
    const backup = U.safeUrl(lesson.url);
    if (backup) actions.append(U.external(backup, { class: 'btn' }, 'Open in Drive ↗'));

    (async () => {
      const buffer = await S.getFile(id);
      if (token !== App.token) return;
      if (!buffer || !type) {
        const canSave = App.google.savable([lesson]).length > 0;
        preview.replaceChildren(h('div', { class: 'empty' }, h('p', {}, 'This file isn’t on this device. Files don’t sync between devices.'),
          h('div', { class: 'row' },
            canSave && h('button', { type: 'button', class: 'btn primary', onclick: () => App.google.saveFiles([lesson]) }, 'Download again from Drive'),
            attachButton(lesson))));
        return;
      }
      const file = new File([buffer], lesson.fileName, { type: type.mime });
      actions.append(h('button', { type: 'button', class: 'btn', onclick: U.guard(() => U.saveFile(file, lesson.fileName)) }, 'Save a copy'));
      if (!U.inPreview() && navigator.canShare && navigator.canShare({ files: [file] })) {
        actions.append(h('button', { type: 'button', class: 'btn', onclick: () => navigator.share({ files: [file] }).catch((err) => {
          if (err.name !== 'AbortError') U.toast('Sharing isn’t allowed for this file. Use Save a copy.');
        }) }, 'Open in another app'));
      }
      if (type.kind === 'pdf') {
        readText = () => pdfText(buffer);
        const stop = await showPdf(preview, buffer);
        if (token !== App.token) stop(); else cleanup = stop;
      } else if (type.kind === 'image') {
        objectUrl = URL.createObjectURL(file);
        preview.replaceChildren(h('img', { src: objectUrl, alt: lesson.title }));
      } else if (type.kind === 'text') {
        const words = new TextDecoder().decode(buffer.slice(0, 300000));
        readText = async () => words;
        preview.replaceChildren(h('pre', {}, words));
      } else {
        preview.replaceChildren(h('div', { class: 'empty' },
          h('p', {}, `${type.label} files can’t be previewed in the browser yet.`),
          h('p', {}, 'Use Save a copy, then open it in your Docs, Slides, Word or PowerPoint app.')));
      }
    })().catch((err) => {
      console.error(err);
      if (token === App.token) preview.replaceChildren(h('div', { class: 'empty' }, h('p', {}, 'This file couldn’t be previewed. Use Save a copy to open it in another app.')));
    });
  }

  /* ---------- Notes ---------- */
  function gdocDialog(cls) {
    const title = h('input', { id: 'gdoc-title', type: 'text', maxlength: 160 });
    const url = h('input', { id: 'gdoc-url', type: 'url', inputmode: 'url', placeholder: 'https://docs.google.com/document/…' });
    U.modal({ title: 'Link a Google Doc', submitLabel: 'Link doc', content: [U.field('Title', title), U.field('Doc link', url, 'In Google Docs, tap Share, then Copy link.')],
      onSubmit: async () => {
        const safe = U.safeUrl(url.value);
        if (!title.value.trim()) return 'Enter a title.';
        if (!safe || !safe.startsWith('https://docs.google.com/')) return 'Paste a link that starts with https://docs.google.com/';
        await S.put('notes', { id: U.uid(), classId: cls.id, title: title.value.trim(), body: '', kind: 'gdoc', url: safe, updatedAt: Date.now() });
        App.refresh();
      } });
  }

  async function removeNote(note) {
    const message = note.kind === 'gdoc' ? 'This removes the link here. The document stays in your Google Drive.' : `This deletes the note ${App.sync.where()}.`;
    if (!await U.confirm(`Remove ${note.title || 'this note'}?`, message, 'Remove')) return false;
    await U.guard(S.remove)('notes', note.id);
    return true;
  }

  const noteBadge = (n) => n.kind !== 'gdoc' ? 'NOTE' : n.url.includes('/document/') ? 'DOC'
    : n.url.includes('/spreadsheets/') ? 'SHEET' : n.url.includes('/presentation/') ? 'SLIDES' : 'DRIVE';

  function renderNotes(view, cls, notes) {
    view.append(h('div', { class: 'row tools' },
      h('button', { type: 'button', class: 'btn primary', onclick: U.guard(async () => {
        const note = await S.put('notes', { id: U.uid(), classId: cls.id, title: '', body: '', kind: 'text', url: '', updatedAt: Date.now() });
        location.hash = `#note-${note.id}`;
      }) }, 'New note'),
      U.external('https://docs.new', { class: 'btn' }, 'Start a Google Doc ↗'),
      h('button', { type: 'button', class: 'btn', onclick: () => gdocDialog(cls) }, 'Link a Google Doc'),
      App.google.noteButtons(cls)));

    if (!notes.length) {
      view.append(h('div', { class: 'empty' }, h('p', {}, 'Write quick notes here, or keep longer ones in Google Docs and link them to this class.')));
      return;
    }
    view.append(h('ul', { class: 'list' }, notes.sort((a, b) => b.updatedAt - a.updatedAt).map((n) => {
      const inner = [h('span', { class: 'badge' }, noteBadge(n)),
        h('span', { class: 'main' }, h('strong', {}, n.title || 'Untitled note'),
          h('small', {}, n.kind === 'gdoc' ? 'Opens in Google ↗' : n.body.slice(0, 80) || 'Empty'))];
      return h('li', {},
        n.kind === 'gdoc' ? U.external(U.safeUrl(n.url) || '#classes', {}, inner) : h('a', { href: `#note-${n.id}` }, inner),
        moreButton(`Options for ${n.title || 'note'}`, () => U.menu(n.title || 'Note', [
          { label: 'Remove', danger: true, run: async () => { if (await removeNote(n)) App.refresh(); } },
        ])));
    })));
  }

  function renderNote(view, id) {
    const note = S.get('notes', id);
    if (!note || note.kind !== 'text') return App.missing(view);
    let removed = false;
    const status = h('small', { class: 'muted', role: 'status' }, 'Saves as you type');
    const title = h('input', { id: 'note-title', class: 'note-title', type: 'text', maxlength: 160, value: note.title, placeholder: 'Title', 'aria-label': 'Note title' });
    const body = h('textarea', { id: 'note-body', value: note.body, placeholder: 'Start writing', 'aria-label': 'Note text' });
    const saver = U.autosave(async () => {
      if (!removed) await S.put('notes', { ...note, title: title.value, body: body.value, updatedAt: Date.now() });
    }, status);
    title.addEventListener('input', saver.touch);
    body.addEventListener('input', saver.touch);

    view.append(
      h('a', { class: 'back', href: `#notes-${note.classId}` }, `← ${(S.get('classes', note.classId) || {}).name || 'Class'}`),
      h('div', { class: 'editor' }, title, body,
        h('div', { class: 'row' }, status, h('span', { class: 'grow' }),
          App.ai.button(() => ({ title: title.value || 'My note', getContent: () => body.value })),
          h('button', { type: 'button', class: 'btn', onclick: async () => {
            const content = [title.value, body.value].filter(Boolean).join('\n\n');
            try { await navigator.clipboard.writeText(content); U.toast('Copied. Paste it into any document.'); }
            catch { body.select(); U.toast('Text selected. Use Copy from the menu.'); }
          } }, 'Copy text'),
          h('button', { type: 'button', class: 'btn danger', onclick: async () => {
            await saver.flush();
            if (await removeNote(S.get('notes', id))) { removed = true; location.hash = `#notes-${note.classId}`; }
          } }, 'Delete'))));

    App.flush = saver.flush;
    App.leave = async () => {
      await saver.flush();
      if (!removed && !title.value.trim() && !body.value.trim()) await S.remove('notes', id);
    };
    if (!note.title && !note.body) title.focus();
  }

  App.classes = { renderGrid, renderClass, renderLesson, renderNote };
})();
