/* Tool shortcuts, backup and settings. */
(function () {
  const U = App.u;
  const h = U.h;
  const S = App.store;

  const TOOLS = [
    ['Google Docs', 'https://docs.google.com/document/', 'Write documents'],
    ['Google Slides', 'https://docs.google.com/presentation/', 'Make presentations'],
    ['Google Sheets', 'https://docs.google.com/spreadsheets/', 'Work with tables'],
    ['Canva', 'https://www.canva.com/', 'Design posters and slides'],
    ['ChatGPT', 'https://chatgpt.com/', 'AI assistant'],
    ['Claude', 'https://claude.ai/', 'AI assistant'],
    ['Gemini', 'https://gemini.google.com/', 'AI assistant'],
  ];

  const tool = (name, url, about) => U.external(url, { class: 'tool' }, h('span', { class: 'main' }, h('strong', {}, name), h('small', {}, about)), h('span', { 'aria-hidden': 'true' }, '↗'));

  function linkDialog() {
    const name = h('input', { id: 'tool-name', type: 'text', maxlength: 60 });
    const url = h('input', { id: 'tool-url', type: 'url', inputmode: 'url', placeholder: 'https://' });
    U.modal({ title: 'Add your own link', submitLabel: 'Add link', content: [U.field('Name', name, 'e.g. your school portal'), U.field('Link', url)],
      onSubmit: async () => {
        const safe = U.safeUrl(url.value);
        if (!name.value.trim()) return 'Enter a name.';
        if (!safe) return 'Paste a full link that starts with https://';
        await S.saveLinks([...S.links(), { id: U.uid(), name: name.value.trim(), url: safe }]);
        App.refresh();
      } });
  }

  function renderTools(view) {
    const links = S.links();
    view.append(
      h('div', { class: 'head' }, h('h1', {}, 'Tools'), h('button', { type: 'button', class: 'btn primary', onclick: linkDialog }, 'Add link')),
      h('p', { class: 'muted' }, 'Each one opens in its own app or tab, under your own account. Study Desk doesn’t send them your classes, files or notes.'),
      h('div', { class: 'tool-grid' },
        TOOLS.map((t) => tool(...t)),
        links.map((l) => h('div', { class: 'own' }, tool(l.name, U.safeUrl(l.url) || '#tools', new URL(U.safeUrl(l.url) || 'https://unknown').hostname),
          h('button', { type: 'button', class: 'more', 'aria-label': `Remove ${l.name}`, onclick: async () => {
            if (await U.confirm(`Remove ${l.name}?`, 'This removes the shortcut.', 'Remove')) { await U.guard(S.saveLinks)(S.links().filter((x) => x.id !== l.id)); App.refresh(); }
          } }, '×')))));
  }

  function importBackup(file) {
    return U.guard(async () => {
      const data = S.readBackup(await file.text());
      if (!data) { U.toast('That isn’t a Study Desk backup file.'); return; }
      const ok = await U.confirm('Replace what’s on this device?',
        `The backup has ${data.classes.length} ${data.classes.length === 1 ? 'class' : 'classes'}, ${U.plural(data.lessons.length, 'lesson')} and ${U.plural(data.notes.length, 'note')}. Importing it deletes what is here now${App.sync.linked() ? ', in your account too' : ''}.`, 'Replace');
      if (!ok) return;
      await S.replaceAll(data);
      U.toast('Backup imported');
      App.refresh();
    })();
  }

  function renderMore(view) {
    const config = window.STUDY_CONFIG || {};
    const usage = h('p', { class: 'muted' });
    if (navigator.storage && navigator.storage.estimate) {
      navigator.storage.estimate().then((e) => { usage.textContent = `The app is using about ${U.fmtSize(e.usage || 0)} on this device.`; }).catch(() => {});
    }
    const file = h('input', { id: 'import', class: 'visually-hidden', type: 'file', accept: '.json,application/json',
      onchange: (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) importBackup(f); } });
    const button = (label, onclick, extra = '') => h('button', { type: 'button', class: 'btn ' + extra, onclick }, label);
    const hasExamples = S.where('classes', 'example', true).length > 0;
    const weekStart = h('select', { id: 'week-start', value: String(S.settings().weekStart),
      onchange: U.guard(async (e) => { await S.saveSettings({ weekStart: Number(e.target.value) }); U.toast('Saved'); }) },
    h('option', { value: '1' }, 'Monday'), h('option', { value: '0' }, 'Sunday'));

    /* Left-out sections are null or false, which append() would print as words. */
    view.append(...[
      h('div', { class: 'head' }, h('h1', {}, 'More')),
      h('section', { class: 'panel' }, h('h2', {}, 'Your data'),
        h('p', {}, App.sync.linked() ? 'Classes, calendar and notes are kept on this device and synced to your account. Uploaded files are only on this device, so export a backup now and then.'
          : 'You’re using guest mode. Classes, files, notes and events are saved only in this browser. Clearing browser data or losing the phone erases them, so export a backup now and then.'),
        usage,
        h('div', { class: 'row' },
          button('Export backup', (e) => U.busy(e.currentTarget, U.guard(async () => U.saveFile(await S.exportBackup(), `study-desk-backup-${U.today()}.json`))), 'primary'),
          h('label', { class: 'btn file' }, 'Import backup', file),
          button(hasExamples ? 'Remove examples' : 'Add examples', U.guard(async () => {
            if (hasExamples) {
              if (!await U.confirm('Remove the example classes?', 'Anything you added inside them is removed too.', 'Remove')) return;
              await S.removeExamples();
            } else await S.loadExamples();
            App.refresh();
          })),
          button('Delete everything', U.guard(async () => {
            if (!await U.confirm('Delete everything?', `All classes, files, notes and events will be erased ${App.sync.where()}. You can’t undo it.`, 'Delete everything')) return;
            await S.replaceAll({ meta: [{ ...S.settings(), seeded: true }] });
            location.hash = '#classes';
          }), 'danger'))),
      App.look.panel(),
      App.sync.panel(),
      App.google.panel(),
      h('section', { class: 'panel' }, h('h2', {}, 'Calendar'),
        U.field('Week starts on', weekStart),
        h('div', { class: 'row' }, button('Event types and colors', App.calendar.typesDialog))),
      !config.preview && h('section', { class: 'panel' }, h('h2', {}, 'Add to your home screen'),
        h('p', {}, 'iPhone: open this page in Safari, tap Share, then Add to Home Screen. Do this before you save anything, because the Home Screen app keeps its own separate data.'),
        h('p', {}, 'Android: open this page in Chrome, tap the menu, then Add to Home screen or Install app.')),
      U.safeUrl(config.feedbackUrl) && h('section', { class: 'panel' }, h('h2', {}, 'Feedback'),
        h('p', {}, 'Tell us what worked and what didn’t.'), h('div', { class: 'row' }, U.external(U.safeUrl(config.feedbackUrl), { class: 'btn primary' }, 'Send feedback ↗'))),
      h('p', { class: 'muted' }, 'Test version 0.11. Reminders aren’t included yet.')].filter(Boolean));
  }

  App.more = { renderTools, renderMore };
})();
