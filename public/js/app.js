/* Screen routing and start-up. */
(function () {
  const U = App.u;
  const h = U.h;
  const S = App.store;

  App.token = 0;
  App.flush = null;
  App.leave = null;
  let queue = Promise.resolve();

  const ROUTES = {
    classes: (v) => App.classes.renderGrid(v),
    class: (v, id) => App.classes.renderClass(v, id, 'lessons'),
    notes: (v, id) => App.classes.renderClass(v, id, 'notes'),
    plan: (v, id) => App.classes.renderClass(v, id, 'schedule'),
    stream: (v, id) => App.classes.renderClass(v, id, 'stream'),
    lesson: (v, id) => App.classes.renderLesson(v, id),
    note: (v, id) => App.classes.renderNote(v, id),
    todo: (v) => App.calendar.renderTodo(v),
    calendar: (v) => App.calendar.render(v),
    tools: (v) => App.more.renderTools(v),
    more: (v) => App.more.renderMore(v),
  };

  App.missing = (view) => view.append(h('div', { class: 'empty' }, h('p', {}, 'That page is gone. It may have been removed.'), h('a', { class: 'btn primary', href: '#classes' }, 'Back to classes')));

  /* Renders run one at a time so a screen always finishes saving before the next one draws. */
  function show(navigated) {
    queue = queue.then(async () => {
      const scroll = window.scrollY;
      const leave = App.leave;
      App.leave = App.flush = null;
      App.token++;
      if (leave) await leave();
      const [name, id] = (location.hash.slice(1) || 'classes').split('-');
      const route = Object.prototype.hasOwnProperty.call(ROUTES, name) ? ROUTES[name] : ROUTES.classes;
      const view = document.getElementById('view');
      view.replaceChildren();
      view.dataset.screen = name;
      route(view, id);
      const section = ['todo', 'calendar', 'tools', 'more'].includes(name) ? name : 'classes';
      for (const a of document.querySelectorAll('[data-nav]')) {
        if (a.dataset.nav === section) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
      }
      App.sync.paint();
      App.look.apply();
      window.scrollTo(0, navigated ? 0 : scroll);
    }).catch((err) => { console.error(err); U.toast('Something went wrong. Reload the page.'); });
    return queue;
  }
  App.refresh = () => show(false);

  function notice(message, dismiss) {
    const box = h('div', { class: 'notice' }, h('p', {}, message),
      h('button', { type: 'button', class: 'btn', onclick: () => { box.remove(); if (dismiss) dismiss(); } }, 'Got it'));
    document.getElementById('notices').append(box);
  }

  function installHint() {
    const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const standalone = navigator.standalone === true || window.matchMedia('(display-mode: standalone)').matches;
    let dismissed = false;
    try { dismissed = localStorage.getItem('install-hint') === 'done'; } catch { /* storage blocked */ }
    if (ios && !standalone && !dismissed) {
      notice('On iPhone, tap Share, then Add to Home Screen, before you save anything. The Home Screen app keeps its own data.',
        () => { try { localStorage.setItem('install-hint', 'done'); } catch { /* storage blocked */ } });
    }
  }

  async function start() {
    /* iPhone only shows pressed styles when a touch listener exists. */
    document.addEventListener('touchstart', () => {}, { passive: true });

    const config = window.STUDY_CONFIG || {};
    await S.init();
    await App.look.init();
    if (config.preview && !S.settings().seeded && !S.all('classes').length) {
      await S.loadExamples().catch((err) => console.error(err));
    }
    window.addEventListener('hashchange', () => {
      for (const d of document.querySelectorAll('dialog')) d.closeModal();
      show(true);
    });
    const flush = () => { if (App.flush) App.flush(); };
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); });
    window.addEventListener('pagehide', flush);
    App.google.prepare();
    await show(true);
    App.sync.prepare();

    if (!S.persistent) notice('This browser isn’t letting the app save. What you add will disappear when you close it. Try without private browsing.');
    if (config.preview) return;
    installHint();
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
      navigator.serviceWorker.register('sw.js').catch((err) => console.warn('Offline mode unavailable:', err));
    }
  }

  start();
})();
