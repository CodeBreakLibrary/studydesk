/* Calendar: month, week and upcoming views, repeating events and custom event types. */
(function () {
  const U = App.u;
  const h = U.h;
  const S = App.store;
  const HOUR = 48;
  const REPEATS = { none: 'Does not repeat', daily: 'Every day', weekly: 'Every week', monthly: 'Every month' };
  const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  let cursor = U.today();
  let selected = U.today();
  const hidden = new Set();

  /* A task is a deadline that can be ticked off: imported classwork or one the student added. */
  const isTask = (e) => !!e.task || String(e.id).startsWith('gw');

  function occursOn(ev, date) {
    if (date < ev.date) return false;
    if (ev.repeat === 'none') return date === ev.date;
    if ((ev.until && date > ev.until) || ev.skip.includes(date)) return false;
    if (ev.repeat === 'daily') return true;
    if (ev.repeat === 'weekly') return (ev.days.length ? ev.days : [U.dow(ev.date)]).includes(U.dow(date));
    return date.slice(8) === ev.date.slice(8);
  }

  function between(from, to, filter = () => true) {
    const events = S.all('events').filter(filter);
    const out = [];
    for (let date = from; date <= to; date = U.addDays(date, 1)) {
      const day = events.filter((e) => occursOn(e, date))
        .sort((a, b) => (b.allDay - a.allDay) || a.start.localeCompare(b.start) || a.title.localeCompare(b.title));
      for (const event of day) out.push({ event, date });
    }
    return out;
  }
  const visible = (e) => !hidden.has(S.typeOf(e.typeId).id);

  function nextFor(classId) {
    const today = U.today();
    const now = new Date();
    const clock = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    return between(today, U.addDays(today, 60), (e) => e.classId === classId)
      .find((o) => o.date > today || o.event.allDay || o.event.end > clock);
  }

  const timeText = (e) => (isTask(e) ? (e.allDay ? 'Due' : `Due ${U.fmtTime(e.end)}`) : e.allDay ? 'All day' : `${U.fmtTime(e.start)} – ${U.fmtTime(e.end)}`);

  function eventRow({ event, date }, showClass = true) {
    const type = S.typeOf(event.typeId);
    const cls = S.get('classes', event.classId);
    return h('li', {}, h('button', { type: 'button', class: 'event' + (event.done ? ' done' : ''), vars: { '--c': type.color }, onclick: () => eventDialog({ event, date }) },
      h('span', { class: 'dot' }),
      h('span', { class: 'main' }, h('strong', {}, event.title),
        h('small', {}, [timeText(event), type.name, showClass && cls && cls.name, event.location].filter(Boolean).join(' · '))),
      h('small', { class: 'when' }, U.relative(date))));
  }

  function grouped(items, showClass) {
    const days = new Map();
    for (const o of items) days.set(o.date, [...(days.get(o.date) || []), o]);
    return [...days].map(([date, list]) => h('section', { class: 'day' },
      h('h3', {}, U.fmt(date, { weekday: 'long', month: 'long', day: 'numeric' })),
      h('ul', { class: 'list' }, list.map((o) => eventRow(o, showClass)))));
  }

  /* ---------- Event dialog ---------- */
  function eventDialog({ event, date, classId, start, task } = {}) {
    const asTask = !!task || (!!event && isTask(event));
    const startTime = start || (event ? event.start : '08:00');
    const endTime = event ? event.end : asTask ? '17:00' : `${String(Math.min(Number(startTime.slice(0, 2)) + 1, 23)).padStart(2, '0')}:${startTime.startsWith('23') ? '59' : startTime.slice(3)}`;
    const e = event || { title: '', typeId: asTask ? 'due' : S.types()[0].id, classId: classId || '', date: date || U.today(), allDay: asTask,
      repeat: 'none', days: [], until: '', skip: [], location: '', notes: '' };

    const title = h('input', { id: 'ev-title', type: 'text', maxlength: 120, value: e.title, placeholder: asTask ? 'e.g. Read chapter 4' : 'e.g. Midterm exam' });
    const type = h('select', { id: 'ev-type', value: S.typeOf(e.typeId).id }, S.types().map((t) => h('option', { value: t.id }, t.name)));
    const cls = h('select', { id: 'ev-class', value: S.get('classes', e.classId) ? e.classId : '' }, h('option', { value: '' }, 'No class'),
      S.all('classes').map((c) => h('option', { value: c.id }, c.name)));
    const day = h('input', { id: 'ev-date', type: 'date', value: e.date });
    const allDay = h('input', { id: 'ev-allday', type: 'checkbox', checked: e.allDay });
    const from = h('input', { id: 'ev-start', type: 'time', value: startTime });
    const to = h('input', { id: 'ev-end', type: 'time', value: endTime });
    const repeat = h('select', { id: 'ev-repeat', value: e.repeat }, Object.entries(REPEATS).map(([v, l]) => h('option', { value: v }, l)));
    const days = h('fieldset', { class: 'weekdays' }, h('legend', {}, 'On these days'),
      WEEKDAYS.map((name, i) => h('label', {}, h('input', { type: 'checkbox', name: 'wd', value: i,
        checked: (e.days.length ? e.days : [U.dow(e.date)]).includes(i) }), h('span', {}, name))));
    const until = h('input', { id: 'ev-until', type: 'date', value: e.until });
    const location_ = h('input', { id: 'ev-location', type: 'text', maxlength: 120, value: e.location });
    const notes = h('textarea', { id: 'ev-notes', rows: 3, maxlength: 4000, value: e.notes });

    const done = h('input', { id: 'ev-done', type: 'checkbox', checked: !!e.done });
    const times = asTask ? h('div', {}, U.field('Due time', to)) : h('div', { class: 'pair' }, U.field('Starts', from), U.field('Ends', to));
    const untilField = U.field('Repeat until', until, 'Leave empty to keep repeating.');
    const sync = () => {
      times.hidden = allDay.checked;
      days.hidden = repeat.value !== 'weekly';
      untilField.hidden = repeat.value === 'none';
    };
    /* Until the student picks weekdays by hand, a new event repeats on the weekday of its date. */
    let pickedDays = !!event;
    days.addEventListener('change', () => { pickedDays = true; });
    day.addEventListener('change', () => {
      if (pickedDays || !U.isDate(day.value)) return;
      for (const box of days.querySelectorAll('input')) box.checked = Number(box.value) === U.dow(day.value);
    });
    allDay.addEventListener('change', sync);
    repeat.addEventListener('change', sync);
    sync();

    let modal;
    const imported = !!event && String(event.id).startsWith('gw');
    const reset = imported && event.edited && h('button', { type: 'button', class: 'btn', onclick: U.guard(async () => {
      modal.close();
      await S.put('events', { ...event, edited: false });
      U.toast('The next update from Classroom will restore its due date.');
    }) }, 'Use Classroom’s date');
    const remove = event && h('button', { type: 'button', class: 'btn danger', onclick: () => {
      modal.close();
      const all = U.guard(async () => { await S.remove('events', event.id); App.refresh(); });
      if (event.repeat === 'none') {
        U.confirm(`Delete ${event.title}?`, 'This removes it from your calendar.', 'Delete').then((ok) => ok && all());
      } else {
        U.menu(`Delete ${event.title}`, [
          { label: `Only ${U.fmt(date, { month: 'short', day: 'numeric' })}`, danger: true,
            run: U.guard(async () => { await S.put('events', { ...event, skip: [...event.skip, date] }); App.refresh(); }) },
          { label: 'Every repeat', danger: true, run: all },
        ]);
      }
    } }, 'Delete');

    modal = U.modal({
      title: `${event ? 'Edit' : 'Add'} ${asTask ? 'task' : 'event'}`,
      submitLabel: event ? 'Save' : asTask ? 'Add task' : 'Add event',
      extra: (remove || reset) && h('span', { class: 'row' }, remove, reset),
      content: [
        event && event.repeat !== 'none' && h('p', { class: 'muted' }, 'Changes apply to every repeat.'),
        U.field('Title', title),
        asTask ? U.field('Class', cls) : h('div', { class: 'pair' }, U.field('Type', type), U.field('Class', cls)),
        U.field(asTask ? 'Due date' : 'Date', day),
        h('label', { class: 'check' }, allDay, asTask ? 'No set time' : 'All day'),
        times,
        !asTask && U.field('Repeat', repeat), !asTask && days, !asTask && untilField,
        !asTask && U.field('Location', location_),
        U.field('Details', notes),
        asTask && h('label', { class: 'check' }, done, 'Done'),
        imported && event.edited && h('p', { class: 'muted' }, 'You changed this date. Updates from Classroom won’t overwrite it.'),
      ],
      onSubmit: async (form) => {
        if (!title.value.trim()) return 'Enter a title.';
        if (!U.isDate(day.value)) return 'Choose a date.';
        if (!allDay.checked && (!U.isTime(from.value) || !U.isTime(to.value))) return 'Set a start and end time.';
        if (!asTask && !allDay.checked && to.value <= from.value) return 'The end time must be after the start time.';
        if (!asTask && repeat.value !== 'none' && until.value && until.value < day.value) return 'Repeat until must be on or after the date.';
        const chosen = new FormData(form).getAll('wd').map(Number);
        if (!asTask && repeat.value === 'weekly' && !chosen.length) return 'Choose at least one day.';
        /* A task's time is its due time, shown as the half hour before it. */
        const clock = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
        const dueEnd = Math.max(30, U.isTime(to.value) ? minutes(to.value) : 17 * 60);
        const [first, last] = asTask ? [clock(dueEnd - 30), clock(dueEnd)] : [U.isTime(from.value) ? from.value : '08:00', U.isTime(to.value) ? to.value : '09:00'];
        const moved = !!event && (day.value !== event.date || allDay.checked !== event.allDay || (!allDay.checked && (first !== event.start || last !== event.end)));
        await S.put('events', {
          id: event ? event.id : U.uid(), title: title.value.trim(), typeId: asTask ? (event ? event.typeId : 'due') : type.value, classId: cls.value, date: day.value,
          allDay: allDay.checked, start: first, end: last,
          repeat: asTask ? 'none' : repeat.value, days: !asTask && repeat.value === 'weekly' ? chosen : [], until: asTask || repeat.value === 'none' ? '' : until.value,
          skip: event ? event.skip : [], location: asTask ? '' : location_.value.trim(), notes: notes.value,
          ...(asTask ? { task: true, done: done.checked } : {}), ...(imported ? { edited: !!event.edited || moved } : {}),
        });
        if (!event) { selected = day.value; cursor = day.value; }
        App.refresh();
      },
    });
    if (!event) title.focus();
  }

  /* ---------- Event types ---------- */
  function typesDialog() {
    const rows = h('div', { class: 'types' });
    const addRow = (t) => {
      const row = h('div', { class: 'type-row', 'data-id': t.id },
        h('input', { type: 'color', value: t.color, 'aria-label': 'Color' }),
        h('input', { type: 'text', maxlength: 40, value: t.name, 'aria-label': 'Type name', placeholder: 'Type name' }),
        h('button', { type: 'button', class: 'more', 'aria-label': `Remove ${t.name || 'type'}`, onclick: () => {
          if (rows.children.length > 1) row.remove(); else U.toast('Keep at least one type.');
        } }, '×'));
      rows.append(row);
      return row;
    };
    S.types().forEach(addRow);
    U.modal({
      title: 'Event types and colors',
      content: [rows, h('button', { type: 'button', class: 'btn', onclick: () => addRow({ id: U.uid(), name: '', color: App.COLORS[rows.children.length % App.COLORS.length] }).children[1].focus() }, 'Add type')],
      onSubmit: async () => {
        const list = [...rows.children].map((r) => ({ id: r.dataset.id, color: r.children[0].value, name: r.children[1].value.trim() }));
        if (list.some((t) => !t.name)) return 'Give every type a name.';
        await S.saveTypes(list);
        hidden.clear();
        App.refresh();
      },
    });
  }

  /* ---------- Views ---------- */
  const weekStartOf = (date) => U.addDays(date, -((U.dow(date) - S.settings().weekStart + 7) % 7));

  function monthView() {
    const first = cursor.slice(0, 8) + '01';
    const start = weekStartOf(first);
    const last = U.addDays(U.addMonths(first, 1), -1);
    const cells = Math.ceil((U.diffDays(start, last) + 1) / 7) * 7;
    const items = between(start, U.addDays(start, cells - 1), visible);
    const grid = h('div', { class: 'month' });
    for (let i = 0; i < 7; i++) grid.append(h('div', { class: 'weekday' }, U.fmt(U.addDays(start, i), { weekday: 'short' })));
    for (let i = 0; i < cells; i++) {
      const date = U.addDays(start, i);
      const list = items.filter((o) => o.date === date);
      grid.append(h('button', {
        type: 'button',
        class: ['date', date.slice(0, 7) !== cursor.slice(0, 7) && 'outside', date === U.today() && 'today', date === selected && 'selected'].filter(Boolean).join(' '),
        'aria-label': `${U.fmt(date, { month: 'long', day: 'numeric' })}, ${U.plural(list.length, 'event')}`,
        'aria-pressed': String(date === selected),
        onclick: () => { selected = date; if (date.slice(0, 7) !== cursor.slice(0, 7)) cursor = date; App.refresh(); },
      },
      h('span', { class: 'num' }, Number(date.slice(8))),
      list.slice(0, 3).map((o) => h('span', { class: 'chip' + (o.event.done ? ' done' : ''), vars: { '--c': S.typeOf(o.event.typeId).color } }, o.event.title)),
      list.length > 3 && h('span', { class: 'extra' }, `+${list.length - 3}`)));
    }
    const day = items.filter((o) => o.date === selected);
    return [grid, h('section', { class: 'day' },
      h('div', { class: 'head' }, h('h3', {}, U.fmt(selected, { weekday: 'long', month: 'long', day: 'numeric' })),
        h('button', { type: 'button', class: 'btn', onclick: () => eventDialog({ date: selected }) }, 'Add on this day')),
      day.length ? h('ul', { class: 'list' }, day.map((o) => eventRow(o))) : h('p', { class: 'muted' }, 'Nothing on this day.'))];
  }

  const minutes = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));

  /* Events that overlap share the column width. */
  function lanes(list) {
    const out = [];
    let cluster = [];
    let clusterEnd = -1;
    const close = () => {
      const count = Math.max(0, ...cluster.map((c) => c.lane + 1));
      for (const c of cluster) out.push({ ...c, count });
      cluster = [];
    };
    for (const o of list) {
      const s = minutes(o.event.start);
      const e = Math.max(minutes(o.event.end), s + 30);
      if (s >= clusterEnd) close();
      let lane = 0;
      while (cluster.some((c) => c.lane === lane && c.e > s)) lane++;
      cluster.push({ ...o, s, e, lane });
      clusterEnd = Math.max(clusterEnd, e);
    }
    close();
    return out;
  }

  function weekView() {
    const start = weekStartOf(cursor);
    const dates = Array.from({ length: 7 }, (_, i) => U.addDays(start, i));
    const items = between(start, dates[6], visible);
    const timed = items.filter((o) => !o.event.allDay);
    const first = Math.min(7, ...timed.map((o) => Math.floor(minutes(o.event.start) / 60)));
    const last = Math.max(19, ...timed.map((o) => Math.ceil(minutes(o.event.end) / 60)));
    const block = (o, props) => h('button', { type: 'button', ...props, onclick: (ev) => { ev.stopPropagation(); eventDialog({ event: o.event, date: o.date }); } });

    const head = h('div', { class: 'week-row week-head' }, h('div', {}), dates.map((d) => h('div', { class: d === U.today() ? 'today' : '' },
      h('small', {}, U.fmt(d, { weekday: 'short' })), h('strong', {}, Number(d.slice(8))))));
    const all = h('div', { class: 'week-row week-all' }, h('div', { class: 'axis' }, 'All day'), dates.map((d) => h('div', {},
      items.filter((o) => o.date === d && o.event.allDay).map((o) => {
        const b = block(o, { class: 'chip' + (o.event.done ? ' done' : ''), vars: { '--c': S.typeOf(o.event.typeId).color } });
        b.textContent = o.event.title;
        return b;
      }))));
    const axis = h('div', { class: 'axis hours' });
    for (let hr = first; hr < last; hr++) axis.append(h('div', {}, U.fmtTime(`${String(hr).padStart(2, '0')}:00`).replace(':00', '')));
    const body = h('div', { class: 'week-row week-body' }, axis, dates.map((d) => {
      const column = h('div', { class: 'column', vars: { '--height': `${(last - first) * HOUR}px` }, title: 'Tap an empty time to add an event',
        onclick: (ev) => {
          const hr = Math.min(last - 1, first + Math.floor((ev.clientY - column.getBoundingClientRect().top) / HOUR));
          eventDialog({ date: d, start: `${String(Math.max(first, hr)).padStart(2, '0')}:00` });
        } });
      for (const o of lanes(timed.filter((t) => t.date === d))) {
        const b = block(o, { class: 'slot' + (o.event.done ? ' done' : ''), vars: { '--c': S.typeOf(o.event.typeId).color } });
        b.style.top = `${(o.s - first * 60) / 60 * HOUR}px`;
        b.style.height = `${Math.max(22, (o.e - o.s) / 60 * HOUR - 2)}px`;
        b.style.left = `${o.lane / o.count * 100}%`;
        b.style.width = `${100 / o.count}%`;
        b.append(h('strong', {}, o.event.title), h('small', {}, U.fmtTime(o.event.start)));
        column.append(b);
      }
      return column;
    }));
    const scroller = h('div', { class: 'week-scroll' }, h('div', { class: 'week' }, head, all, body));
    requestAnimationFrame(() => {
      const t = scroller.querySelector('.week-head .today');
      if (t) scroller.scrollLeft = Math.max(0, t.offsetLeft - 48 - t.offsetWidth);
    });
    return [scroller, h('p', { class: 'muted' }, 'Tap an empty time to add an event. Swipe sideways to see the whole week.')];
  }

  function upcomingView() {
    const items = between(U.today(), U.addDays(U.today(), 60), visible);
    return items.length ? grouped(items, true) : [h('div', { class: 'empty' }, h('p', {}, 'Nothing scheduled in the next 60 days.'))];
  }

  function render(view) {
    const mode = S.settings().calView;
    const weekStart = weekStartOf(cursor);
    const heading = mode === 'month' ? U.fmt(cursor, { month: 'long', year: 'numeric' })
      : mode === 'week' ? `${U.fmt(weekStart, { month: 'short', day: 'numeric' })} – ${U.fmt(U.addDays(weekStart, 6), { month: 'short', day: 'numeric' })}`
        : 'Coming up';
    const move = (n) => { cursor = mode === 'month' ? U.addMonths(cursor, n) : U.addDays(cursor, 7 * n); if (mode === 'month') selected = cursor; App.refresh(); };
    const nav = (label, aria, onclick) => h('button', { type: 'button', class: 'btn', 'aria-label': aria, onclick }, label);

    view.append(
      h('div', { class: 'head' }, h('h1', {}, heading),
        h('button', { type: 'button', class: 'btn primary', onclick: () => eventDialog({ date: mode === 'month' ? selected : U.today() }) }, 'Add event')),
      h('div', { class: 'row tools' },
        h('div', { class: 'segment', role: 'group', 'aria-label': 'Calendar view' },
          [['month', 'Month'], ['week', 'Week'], ['upcoming', 'Upcoming']].map(([key, label]) =>
            h('button', { type: 'button', 'aria-pressed': String(mode === key), onclick: U.guard(async () => { await S.saveSettings({ calView: key }); App.refresh(); }) }, label))),
        mode !== 'upcoming' && h('div', { class: 'row' }, nav('‹', 'Previous', () => move(-1)),
          nav('Today', 'Go to today', () => { cursor = selected = U.today(); App.refresh(); }), nav('›', 'Next', () => move(1)))),
      h('div', { class: 'filters', role: 'group', 'aria-label': 'Show event types' },
        S.types().map((t) => h('button', { type: 'button', class: 'filter', vars: { '--c': t.color }, 'aria-pressed': String(!hidden.has(t.id)),
          onclick: () => { if (!hidden.delete(t.id)) hidden.add(t.id); App.refresh(); } }, h('span', { class: 'dot' }), t.name)),
        h('button', { type: 'button', class: 'filter edit', onclick: typesDialog }, 'Edit types')),
      ...(mode === 'month' ? monthView() : mode === 'week' ? weekView() : upcomingView()));
  }

  /* ---------- To-do ---------- */
  let todoMode = 'open';

  function todoRow(e) {
    const type = S.typeOf(e.typeId);
    const cls = S.get('classes', e.classId);
    const late = !e.done && e.date < U.today();
    return h('li', { class: 'todo' + (e.done ? ' done' : '') },
      h('button', { type: 'button', class: 'tick', role: 'checkbox', 'aria-checked': String(!!e.done), 'aria-label': e.title,
        onclick: U.guard(async () => { await S.put('events', { ...e, done: !e.done }); App.refresh(); }) }, e.done ? '✓' : ''),
      h('button', { type: 'button', class: 'event', vars: { '--c': type.color }, onclick: () => eventDialog({ event: e, date: e.date }) },
        h('span', { class: 'main' }, h('strong', {}, e.title), h('small', {}, [timeText(e), cls && cls.name].filter(Boolean).join(' · '))),
        h('small', { class: 'when' + (late ? ' late' : '') }, U.relative(e.date))));
  }

  function renderTodo(view) {
    const today = U.today();
    const tasks = S.all('events').filter(isTask);
    const open = tasks.filter((t) => !t.done).sort((a, b) => a.date.localeCompare(b.date) || a.end.localeCompare(b.end) || a.title.localeCompare(b.title));
    const finished = tasks.filter((t) => t.done).sort((a, b) => b.date.localeCompare(a.date));
    const section = (title, list) => h('section', { class: 'day' }, h('h3', {}, title), h('ul', { class: 'list' }, list.map(todoRow)));

    view.append(
      h('div', { class: 'head' }, h('h1', {}, 'To-do'), h('button', { type: 'button', class: 'btn primary', onclick: () => eventDialog({ task: true, date: today }) }, 'Add task')),
      h('div', { class: 'segment', role: 'group', 'aria-label': 'Show' },
        [['open', `To do (${open.length})`], ['done', `Done (${finished.length})`]].map(([key, label]) =>
          h('button', { type: 'button', 'aria-pressed': String(todoMode === key), onclick: () => { todoMode = key; App.refresh(); } }, label))));

    if (todoMode === 'done') {
      view.append(finished.length ? section('Done', finished.slice(0, 100)) : h('div', { class: 'empty' }, h('p', {}, 'Nothing ticked off yet.')));
      return;
    }
    if (!open.length) {
      view.append(h('div', { class: 'empty' }, h('p', {}, 'Nothing to do. Add a task, or import classwork from Google Classroom on the Classes screen.')));
      return;
    }
    const cutoff = U.addDays(today, -30);
    const older = open.filter((t) => t.date < cutoff);
    const late = open.filter((t) => t.date >= cutoff && t.date < today);
    const days = new Map();
    for (const t of open.filter((x) => x.date >= today)) days.set(t.date, [...(days.get(t.date) || []), t]);
    if (late.length) view.append(section('Overdue', late));
    for (const [date, list] of days) view.append(section(date === today ? 'Today' : U.fmt(date, { weekday: 'long', month: 'long', day: 'numeric' }), list));
    if (older.length) {
      view.append(h('details', { class: 'older' }, h('summary', {}, `Older than 30 days (${older.length})`),
        h('div', { class: 'row' }, h('button', { type: 'button', class: 'btn', onclick: U.guard(async () => {
          if (!await U.confirm(`Mark ${U.plural(older.length, 'old task')} as done?`, 'They move to the Done list. You can untick them there.', 'Mark as done')) return;
          for (const t of older) await S.put('events', { ...t, done: true });
          App.refresh();
        }) }, 'Mark all as done')),
        h('ul', { class: 'list' }, older.map(todoRow))));
    }
  }

  function renderForClass(view, cls) {
    view.append(h('div', { class: 'row tools' }, h('button', { type: 'button', class: 'btn primary', onclick: () => eventDialog({ classId: cls.id }) }, 'Add event')));
    const items = between(U.today(), U.addDays(U.today(), 30), (e) => e.classId === cls.id);
    if (items.length) view.append(...grouped(items, false));
    else view.append(h('div', { class: 'empty' }, h('p', {}, 'Nothing for this class in the next 30 days. Add class times, exams or deadlines.')));
  }

  App.calendar = { render, renderTodo, renderForClass, nextFor, typesDialog };
})();
