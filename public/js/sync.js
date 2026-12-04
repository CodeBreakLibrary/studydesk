/* Sign-in and sync. The device copy is always the working copy; text records are mirrored to the student's
   own area in Firestore. Uploaded files and Google access tokens are never sent. */
(function () {
  const U = App.u;
  const h = U.h;
  const S = App.store;
  const SDK = 'https://www.gstatic.com/firebasejs/13.4.0/';
  const WAIT = 15000; // sync after a pause, so typing doesn't use up the daily write limit
  const MAX_ITEM = 900000;

  const config = () => (window.STUDY_CONFIG || {}).firebase || {};
  const configured = () => ['apiKey', 'authDomain', 'projectId', 'appId'].every((k) => config()[k]) && !U.inPreview();

  let fb = null; // loaded Firebase functions
  let loading = null;
  let user = null;
  let timer = null;
  let running = null;
  let paused = false;
  let linking = false;
  let problem = '';
  let statusEl = null;

  /* Which account this device's data belongs to, and what hasn't been sent yet. */
  const state = () => S.get('meta', 'sync') || null;
  const linked = () => !!state();
  const saveState = (changes) => S.put('meta', { ...state(), ...changes, id: 'sync' });
  const pending = () => (state() ? Object.keys(state().dirty).length : 0);
  const active = () => !!(fb && user && state() && state().uid === user.uid);

  function statusText() {
    const s = state();
    if (!s) return '';
    if (!active()) return pending() ? `${U.plural(pending(), 'change')} waiting to sync.` : '';
    if (problem) return problem;
    if (running) return 'Syncing…';
    if (!navigator.onLine) return `Offline. ${pending() ? `${U.plural(pending(), 'change')} waiting.` : 'Changes will sync later.'}`;
    if (pending()) return `${U.plural(pending(), 'change')} not synced yet.`;
    return s.last ? `All synced. Last checked ${new Date(s.last).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}.` : 'Not synced yet.';
  }
  function paint() {
    if (statusEl) statusEl.textContent = statusText();
    const badge = document.querySelector('.guest');
    if (badge) badge.textContent = !linked() ? 'Guest mode' : !user ? 'Sync paused' : pending() ? 'Not synced yet' : 'Synced';
  }

  function schedule(delay = WAIT) {
    clearTimeout(timer);
    if (active()) timer = setTimeout(() => sync(), delay);
  }

  S.onChange = async (name, id) => {
    const s = state();
    if (!s) return;
    s.dirty[`${name}_${id}`] = Date.now();
    await saveState({});
    schedule();
    paint();
  };

  function describe(err) {
    const code = String(err.code || err.message);
    if (code.includes('resource-exhausted')) return 'Today’s free sync limit is used up. Your work is saved on this device and will sync later.';
    if (code.includes('permission-denied')) return 'The cloud refused to sync. Sign out and in again.';
    if (code.includes('popup-closed') || code.includes('cancelled-popup')) return 'Sign-in was cancelled.';
    if (code.includes('popup-blocked')) return 'The sign-in window was blocked. Allow pop-ups, then try again.';
    if (code.includes('unauthorized-domain')) return 'This web address isn’t allowed to sign in yet (Firebase authorized domains).';
    if (code.includes('operation-not-allowed')) return 'Google sign-in isn’t switched on in Firebase yet.';
    if (code.includes('user-mismatch')) return 'Choose the same account you are signed in with.';
    if (code.includes('unavailable') || code.includes('network') || code === 'offline') return 'Couldn’t reach the cloud. Your work is saved on this device.';
    return 'That didn’t work. Your work is saved on this device.';
  }

  /* ---------- Sync ---------- */
  const items = () => fb.collection(fb.db, 'users', user.uid, 'items');

  async function pull() {
    const since = Math.max(0, (state().cursor || 0) - 60000);
    const found = await fb.getDocs(fb.query(items(), fb.where('syncedAt', '>', fb.Timestamp.fromMillis(since)), fb.orderBy('syncedAt')));
    let cursor = state().cursor || 0;
    const changed = [];
    for (const snap of found.docs) {
      if (!active()) return changed;
      const remote = snap.data();
      const key = `${remote.c}_${remote.id}`;
      cursor = Math.max(cursor, remote.syncedAt.toMillis());
      const mine = state().dirty[key];
      if (mine && mine >= remote.updatedAt) continue; // the newer edit is on this device
      let row = null;
      if (!remote.deleted) {
        try { row = S.clean(remote.c, JSON.parse(remote.data)); } catch (err) { console.warn(err); }
        if (!row || row.id !== remote.id) continue;
      }
      if (await S.apply(remote.c, remote.id, row)) changed.push(remote.id);
      delete state().dirty[key];
    }
    await saveState({ cursor });
    return changed;
  }

  async function push() {
    const queue = Object.entries(state().dirty);
    let tooBig = 0;
    while (queue.length && active()) {
      const batch = fb.writeBatch(fb.db);
      const sent = [];
      let bytes = 0;
      while (queue.length && sent.length < 200 && bytes < 4000000) {
        const [key, at] = queue.shift();
        const cut = key.indexOf('_');
        const name = key.slice(0, cut);
        const id = key.slice(cut + 1);
        const row = S.get(name, id);
        const data = row ? JSON.stringify(row) : '';
        const size = new TextEncoder().encode(data).length;
        if (size > MAX_ITEM) { tooBig++; continue; }
        bytes += size;
        batch.set(fb.doc(items(), key), { c: name, id, data, deleted: !row, updatedAt: at, syncedAt: fb.serverTimestamp() });
        sent.push([key, at]);
      }
      if (!sent.length) break;
      await batch.commit();
      if (!state()) return 0;
      for (const [key, at] of sent) if (state().dirty[key] === at) delete state().dirty[key];
      await saveState({});
    }
    return tooBig;
  }

  async function redraw(changed) {
    if (!changed.length || document.querySelector('dialog[open]')) return;
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test((document.activeElement || {}).tagName || '');
    if (typing) return;
    const [name, id] = location.hash.slice(1).split('-');
    if (name === 'note' || name === 'lesson') {
      if (!changed.includes(id)) return;
      if (name === 'note') App.leave = App.flush = null; // don't let the old copy on screen act on the new one
    }
    await App.refresh();
  }

  function sync() {
    if (running) return running;
    if (!active() || paused) return Promise.resolve();
    clearTimeout(timer);
    running = (async () => {
      try {
        if (App.flush) await App.flush();
        const changed = await pull();
        const tooBig = await push();
        if (!state()) return;
        await saveState({ last: Date.now() });
        problem = tooBig ? `${U.plural(tooBig, 'note')} too long to sync. Split it into shorter notes.` : '';
        await redraw(changed);
        if (pending() && !tooBig) schedule();
      } catch (err) {
        console.warn(err);
        problem = describe(err);
      } finally {
        running = null;
        paint();
      }
    })();
    paint();
    return running;
  }

  /* ---------- Linking this device to an account ---------- */
  const localKeys = () => ['classes', 'lessons', 'notes', 'events', 'meta']
    .flatMap((name) => S.all(name).filter((r) => r.id !== 'sync').map((r) => [name, r.id]));
  const hasWork = () => localKeys().some(([name, id]) => name !== 'meta' || id !== 'settings');

  async function begin() {
    /* Marked as very old, so anything already in the account wins over this first upload. */
    const dirty = Object.fromEntries(localKeys().map(([name, id]) => [`${name}_${id}`, 1]));
    await S.put('meta', { id: 'sync', uid: user.uid, email: String(user.email || ''), cursor: 0, last: 0, dirty });
    problem = '';
    await App.refresh();
    sync();
  }

  function ask(options, accept) {
    let accepted = false;
    linking = true;
    U.modal({ ...options, onSubmit: () => { accepted = true; }, onClose: async () => {
      linking = false;
      if (accepted) await U.guard(accept)();
      else { await fb.signOut(fb.auth); U.toast('Not signed in. Nothing was sent.'); }
    } });
  }

  async function onUser(next) {
    user = next;
    problem = '';
    const s = state();
    /* Only redraw the settings screen: redrawing a note would interrupt typing. */
    const repaint = async () => { if (location.hash.startsWith('#more')) await App.refresh(); paint(); };
    if (!user) { await repaint(); return; }
    if (s && s.uid === user.uid) { await repaint(); sync(); return; }
    if (linking) return;
    if (s) {
      ask({ title: 'This device has another account’s data', submitLabel: 'Erase it and continue', danger: true,
        content: h('p', {}, `The data here belongs to ${s.email || 'another account'}. To use ${user.email}, it has to be erased from this device, including uploaded files and changes that weren’t synced.`) },
      async () => { await S.wipe(); await begin(); });
    } else if (hasWork()) {
      ask({ title: 'Add this device’s data to your account?', submitLabel: 'Add and sync',
        content: [h('p', {}, `The classes, calendar and notes on this device will be copied to ${user.email}. Uploaded files stay on this device.`),
          h('p', { class: 'muted' }, 'If this isn’t your data, tap Cancel.')] }, begin);
    } else await begin();
  }

  /* ---------- Loading Firebase ---------- */
  function load() {
    if (!loading) {
      loading = Promise.all(['app', 'auth', 'firestore-lite'].map((n) => import(`${SDK}firebase-${n}.js`))).then(([app, auth, store]) => {
        const instance = app.initializeApp(config());
        fb = { ...auth, ...store, auth: auth.getAuth(instance), db: store.getFirestore(instance) };
        fb.onAuthStateChanged(fb.auth, (next) => { U.guard(onUser)(next); });
      }).catch((err) => { loading = null; throw err; });
    }
    return loading;
  }

  const provider = () => {
    const p = new fb.GoogleAuthProvider();
    p.setCustomParameters({ prompt: 'select_account' });
    return p;
  };

  /* The sign-in window must open straight from the tap, so Firebase is loaded ahead of time. */
  function signIn(button) {
    if (!fb) {
      return U.busy(button, () => load().then(() => U.toast('Ready. Tap Sign in again.'), () => U.toast('Couldn’t reach sign-in. Check your connection.')));
    }
    const attempt = fb.signInWithPopup(fb.auth, provider());
    return U.busy(button, () => attempt.catch((err) => { console.warn(err); U.toast(describe(err)); }));
  }

  function signOutDialog() {
    const erase = h('input', { id: 'erase', type: 'checkbox' });
    let warned = false;
    erase.addEventListener('change', () => { warned = false; });
    U.modal({ title: 'Sign out', submitLabel: 'Sign out',
      content: [h('label', { class: 'check' }, erase, h('span', {}, 'Also erase the data from this device (choose this on a shared phone)')),
        h('p', { class: 'muted' }, 'Erasing removes uploaded files too, because they are only stored here.')],
      onSubmit: async () => {
        if (App.flush) await App.flush();
        if (navigator.onLine) await sync();
        if (erase.checked && pending() && !warned) {
          warned = true;
          return `${U.plural(pending(), 'change')} haven’t synced and would be lost. Tap Sign out again to erase anyway.`;
        }
        clearTimeout(timer);
        if (erase.checked) await S.wipe();
        await fb.signOut(fb.auth);
        U.toast('Signed out');
        return undefined;
      } });
  }

  function deleteDialog() {
    U.modal({ title: 'Delete account and cloud data?', submitLabel: 'Delete account', danger: true,
      content: h('p', {}, 'This erases everything stored in your account and removes the sign-in. What is on this device stays, in guest mode. You’ll be asked to confirm with Google.'),
      onSubmit: async () => {
        try {
          await fb.reauthenticateWithPopup(user, provider()); // first, while the tap can still open a window
          paused = true;
          clearTimeout(timer);
          if (running) await running;
          const all = (await fb.getDocs(items())).docs;
          for (let i = 0; i < all.length; i += 400) {
            const batch = fb.writeBatch(fb.db);
            for (const snap of all.slice(i, i + 400)) batch.delete(snap.ref);
            await batch.commit();
          }
          await S.remove('meta', 'sync');
          await fb.deleteUser(user);
          U.toast('Account deleted');
          await App.refresh();
          return undefined;
        } catch (err) {
          console.warn(err);
          return describe(err);
        } finally { paused = false; paint(); }
      } });
  }

  function panel() {
    statusEl = null;
    if (U.inPreview()) return null;
    const section = (...kids) => h('section', { class: 'panel' }, h('h2', {}, 'Account'), kids);
    if (!configured()) return section(h('p', {}, 'Sign-in and sync aren’t switched on for this copy of the app yet.'));
    statusEl = h('p', { class: 'muted', role: 'status' }, statusText());
    const button = (label, onclick, extra = '') => h('button', { type: 'button', class: 'btn ' + extra, onclick }, label);
    if (user && active()) {
      return section(h('p', { class: 'break' }, `Signed in as ${user.email}.`), statusEl,
        h('div', { class: 'row' },
          button('Sync now', (e) => U.busy(e.currentTarget, async () => { await sync(); U.toast(statusText()); }), 'primary'),
          button('Sign out', signOutDialog), button('Delete account and cloud data', deleteDialog, 'danger')));
    }
    const s = state();
    return section(
      h('p', { class: 'break' }, s ? `Sync is paused. Sign in as ${s.email} to continue.` : 'Sign in to keep your classes, calendar and notes in your account and see them on another device.'),
      s && statusEl,
      h('p', { class: 'muted' }, 'Saved online: your name and email, classes, calendar, notes, and lesson titles and links. Uploaded files stay on this device. The people who run this app can access what is saved online.'),
      h('div', { class: 'row' }, button('Sign in with Google', (e) => signIn(e.currentTarget), 'primary'),
        s && button('Stop syncing this device', async () => {
          if (await U.confirm('Stop syncing this device?', 'The data stays here in guest mode. Nothing in your account is changed.', 'Stop syncing')) { await U.guard(S.remove)('meta', 'sync'); App.refresh(); }
        })));
  }

  function prepare() {
    paint();
    if (!configured()) return;
    if (navigator.onLine) load().catch((err) => console.warn(err));
    window.addEventListener('online', () => { load().then(() => sync()).catch(() => {}); paint(); });
    window.addEventListener('offline', paint);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') { if (pending()) setTimeout(sync, 800); } else if (state() && Date.now() - state().last > 60000) sync();
    });
  }

  /* Used in delete warnings. */
  const where = () => (linked() ? 'from this device and your account' : 'from this device');

  App.sync = { prepare, panel, paint, sync, linked, where };
})();
