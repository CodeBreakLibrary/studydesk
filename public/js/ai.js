/* Ask AI: copies text the student can see and edit, then opens their chosen assistant. Nothing is sent by this app. */
(function () {
  const U = App.u;
  const h = U.h;
  const LIMIT = 30000;
  const ASSISTANTS = [['ChatGPT', 'https://chatgpt.com/'], ['Claude', 'https://claude.ai/new'], ['Gemini', 'https://gemini.google.com/app']];
  const PROMPTS = [
    ['explain', 'Explain it simply', 'Explain this lesson in simple terms, with an example.'],
    ['summary', 'Summarize it', 'Summarize the key points of this material.'],
    ['quiz', 'Quiz me', 'Quiz me on this material. Ask one question at a time and wait for my answer.'],
    ['cards', 'Make flashcards', 'Make flashcards (question and answer) from this material.'],
    ['none', 'Only my text', ''],
  ];

  /* getContent resolves to the lesson or note text, read at the moment the dialog opens. */
  function open({ title, getContent }) {
    let content = '';
    let ready = false;
    const choice = h('select', { id: 'ai-prompt', value: 'explain' }, PROMPTS.map(([v, label]) => h('option', { value: v }, label)));
    const box = h('textarea', { id: 'ai-text', rows: 8, value: 'Reading your material…', disabled: true });
    const info = h('small', { class: 'muted', role: 'status' });
    const fill = () => {
      if (!ready) return;
      const ask = PROMPTS.find((p) => p[0] === choice.value)[2];
      const full = [ask, `Title: ${title}`, content].filter(Boolean).join('\n\n');
      box.value = full.slice(0, LIMIT);
      info.textContent = !content ? 'No text could be read from this. Type or paste what you want to ask about.'
        : full.length > LIMIT ? 'The text was long, so only the first part is included.' : 'You can edit this before copying.';
    };
    choice.addEventListener('change', fill);

    const copy = () => {
      const fallback = () => { box.focus(); box.select(); U.toast('Copy the selected text, then paste it into the assistant.'); };
      if (!navigator.clipboard) { fallback(); return; }
      navigator.clipboard.writeText(box.value).then(() => U.toast('Copied. Paste it into the chat.'), fallback);
    };
    const buttons = h('div', { class: 'row ai-targets' },
      ASSISTANTS.map(([name, url]) => U.external(url, { class: 'btn primary', onclick: (e) => { if (!ready) { e.preventDefault(); return; } copy(); } }, `Copy and open ${name}`)),
      h('button', { type: 'button', class: 'btn', onclick: () => { if (ready) copy(); } }, 'Copy only'));

    U.modal({ title: 'Ask AI', content: [U.field('What do you need?', choice), U.field('Text to copy', box), info, buttons,
      h('p', { class: 'muted' }, 'Opens under your own account. Only what you paste is shared with the assistant.')] });

    Promise.resolve().then(getContent).catch((err) => { console.error(err); return ''; }).then((text) => {
      content = String(text || '').trim();
      ready = true;
      box.disabled = false;
      fill();
    });
  }

  const button = (options) => h('button', { type: 'button', class: 'btn', onclick: () => open(options()) }, 'Ask AI');

  App.ai = { open, button };
})();
