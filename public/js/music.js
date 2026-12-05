/* Spotify's own embedded player. Nothing is loaded from Spotify until the student picks something,
   and no account details pass through this app. */
(function () {
  const U = App.u;
  const h = U.h;
  const PRESETS = [
    ['Lofi beats', 'playlist', '0vvXsWCC9xrXsKd4FyS8kM'],
    ['Peaceful piano', 'playlist', '37i9dQZF1DX4sWSpwq3LiO'],
    ['Deep focus', 'playlist', '6Tm9aSs627I7ONuF5kfKG8'],
    ['Classical', 'playlist', '6wObnEPQ63a4kei1sEcMdH'],
    ['Rain sounds', 'playlist', '2XQtVi42gMLj5aOBsrs7Fp'],
    ['Brown noise', 'playlist', '37i9dQZF1DX4hpot8sYudB'],
  ].map(([name, type, id]) => ({ name, type, id }));
  const TYPES = ['playlist', 'album', 'track', 'artist', 'episode', 'show'];
  const KEY = 'music-mine';

  const valid = (m) => !!m && TYPES.includes(m.type) && /^[A-Za-z0-9]{22}$/.test(m.id) && typeof m.name === 'string';
  const address = (m) => `https://open.spotify.com/${m.type}/${m.id}`;

  function parse(text) {
    const found = String(text).trim().match(/(?:open\.spotify\.com\/(?:intl-[a-z-]+\/)?(?:embed\/)?|spotify:)(playlist|album|track|artist|episode|show)[/:]([A-Za-z0-9]{22})(?![A-Za-z0-9])/i);
    return found ? { type: found[1].toLowerCase(), id: found[2] } : null;
  }

  /* A student's own picks are remembered on this device, so each link is pasted only once. */
  let mine = [];
  try { mine = JSON.parse(localStorage.getItem(KEY) || '[]').filter(valid).slice(0, 6); } catch { /* storage blocked */ }
  function remember(list) {
    mine = list.slice(0, 6);
    try { localStorage.setItem(KEY, JSON.stringify(mine)); } catch { /* storage blocked */ }
  }

  /* ---------- Player: sits outside the screens, so music carries on while moving around ---------- */
  let player = null;

  function stop() {
    if (player) player.box.remove();
    player = null;
    document.body.classList.remove('has-player', 'player-min');
  }

  function play(music) {
    if (!navigator.onLine) { U.toast('Music needs an internet connection.'); return; }
    stop();
    const frame = h('iframe', { title: `Spotify player: ${music.name}`, src: `https://open.spotify.com/embed/${music.type}/${music.id}`,
      allow: 'autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture', referrerpolicy: 'strict-origin-when-cross-origin' });
    const small = h('button', { type: 'button', class: 'btn', 'aria-expanded': 'true', onclick: () => {
      const hidden = document.body.classList.toggle('player-min');
      small.textContent = hidden ? 'Show' : 'Hide';
      small.setAttribute('aria-expanded', String(!hidden));
    } }, 'Hide');
    const box = h('aside', { class: 'player', 'aria-label': 'Music player' },
      h('div', { class: 'player-bar' }, h('strong', {}, music.name),
        U.external(address(music), { class: 'btn', 'aria-label': 'Open in Spotify' }, 'App ↗'),
        small,
        h('button', { type: 'button', class: 'btn', 'aria-label': 'Stop music', onclick: stop }, '×')),
      frame);
    document.body.append(box);
    document.body.classList.add('has-player');
    player = { box, music };
  }

  /* ---------- Chooser ---------- */
  function open() {
    let dialog = null;
    const choose = (m) => { dialog.close(); play(m); };
    const option = (m) => h('button', { type: 'button', class: 'btn', onclick: () => choose(m) }, m.name);
    const own = mine.map((m) => h('span', { class: 'own-music' }, option(m),
      h('button', { type: 'button', class: 'btn', 'aria-label': `Remove ${m.name}`, onclick: (e) => {
        remember(mine.filter((x) => x.id !== m.id));
        e.currentTarget.parentNode.remove();
      } }, '×')));
    const link = h('input', { id: 'music-link', type: 'url', inputmode: 'url', placeholder: 'https://open.spotify.com/…' });
    const name = h('input', { id: 'music-name', type: 'text', maxlength: 40, placeholder: 'My study mix' });
    const problem = h('p', { class: 'error', role: 'alert', hidden: true });
    const add = () => {
      const found = parse(link.value);
      if (!found) {
        problem.textContent = 'Paste a link that starts with https://open.spotify.com/';
        problem.hidden = false;
        return;
      }
      const music = { ...found, name: name.value.trim().slice(0, 40) || 'My music' };
      remember([music, ...mine.filter((x) => x.id !== music.id)]);
      choose(music);
    };
    dialog = U.modal({ title: 'Study music', content: [
      h('p', { class: 'muted' }, 'Tap one, then press play in the player.'),
      h('div', { class: 'music-grid' }, PRESETS.map(option)),
      own.length > 0 && h('h3', {}, 'Yours'), own.length > 0 && h('div', { class: 'row' }, own),
      h('details', {}, h('summary', {}, 'Add your own playlist (paste once)'),
        h('div', { class: 'add-music' }, U.field('Spotify link', link, 'In Spotify: Share, then Copy link.'), U.field('Name', name), problem,
          h('button', { type: 'button', class: 'btn primary', onclick: add }, 'Save and play'))),
      h('p', { class: 'muted' }, 'Played by Spotify under your own account. You may only hear previews unless you’re signed in to Spotify in this browser.'),
    ] });
  }

  document.querySelector('.top .brand').after(h('button', { type: 'button', class: 'btn music-open', onclick: open }, '♪ Music'));

  App.music = { open, parse };
})();
