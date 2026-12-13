import { addDays, campusTime, clockLabel, defaultDay, isServing, weekday, weekStart } from './dates.js';
import { initialCampus, periodStart } from './schools.js';
import { schoolPicker } from './picker.js';
import { RatingFeed } from './live.js';

const el = id => document.getElementById(id);
const fmt = opts => new Intl.DateTimeFormat('en-US', opts);
let currentTime, currentDate;
const shortDay = fmt({timeZone:'UTC', weekday:'short'});
const menuDate = fmt({ timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' });
const monthDay = fmt({ timeZone: 'UTC', month: 'short', day: 'numeric' });
const services = { lunch: 'Lunch', dinner: 'Dinner', deli: 'Grab ’n Go' };
const venue = { lunch: 'Coit Dining Hall', dinner: 'Coit Dining Hall', deli: 'Friedman Community Center' };
const params = new URL(location.href).searchParams;
const requested = params.get('date');
let remembered;
try { remembered = localStorage.getItem('dining-campus'); } catch {}
// A dated link without a school predates the selector and refers to SPS.
let campus = initialCampus(params.get('school') ?? (requested ? 'sps' : null), remembered);
const schoolTime = (now = new Date()) => campusTime(now, campus.zone);
const autoDate = () => defaultDay(schoolTime());
const dataKey = date => campus.id + ':' + periodStart(campus, date);
const serviceKeys = () => campus.id === 'sps' ? ['lunch', 'dinner', 'deli'] : ['lunch', 'dinner'];
const feed = new RatingFeed(updateRatings);
const cache = new Map();
let selected, day, pending, previousClock, screenNoteTimer, pinned = false, offline = false;

function tag(name, text, className) {
  const node = document.createElement(name);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'icon');
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS(svg.namespaceURI, 'use');
  use.setAttribute('href', '/icons.svg#' + name);
  svg.append(use);
  return svg;
}

function list(items) {
  return items.map(item => tag('li', item));
}

// Static text only. The Discord bot owns all voting interactions.
function pastRatings({ up, fine, down }) {
  const total = up + fine + down;
  const result = tag('span', '', 'ratings');
  result.title = 'All-time ratings on Discord';
  if (!total) {
    result.textContent = 'No ratings yet';
    return result;
  }
  const approval = Math.round(100 * up / total);
  result.setAttribute('role', 'img');
  result.setAttribute('aria-label', 'Past ratings on Discord. Like ' + up + ', fine ' + fine +
    ', dislike ' + down + '. ' + approval + '% approval.');
  const votes = tag('span', '', 'counts');
  for (const [symbol, count] of [['👍', up], ['🤔', fine], ['👎', down]]) {
    votes.append(tag('span', symbol + ' ' + count));
  }
  const percent = tag('span', approval + '%', 'approval');
  percent.append(tag('span', ' approval', 'approval-label'));
  result.append(tag('span', 'Past ratings', 'rating-label'), votes, percent);
  return result;
}

function details(name, items) {
  const group = tag('div');
  const lines = tag('ul');
  lines.append(...list(items));
  group.append(tag('h3', name), lines);
  return group;
}

function renderCard(key, entry) {
  const card = el(key);
  const fragment = el('menu-card').content.cloneNode(true);
  const q = selector => fragment.querySelector(selector);
  const isDeli = key === 'deli';
  const title = q('h2');
  title.id = key + '-title';
  title.textContent = services[key];
  if (isDeli) title.append(tag('span', ' Deli Bar', 'wide'));
  q('a span').textContent = venue[key];
  const isBrunch = entry.state === 'brunch';
  if (entry.url) {
    q('a').href = entry.url;
    q('a').setAttribute('aria-label', 'Open ' + venue[key] + ' ' + (isBrunch ? 'brunch' : services[key]) + ' menu' + (campus.id === 'sps' ? ' on FLIK' : ''));
  } else q('a svg').remove();
  const mains = q('.main-items'), label = q('.primary h3'), extra = q('.details');
  q('.scene use').setAttribute('href', '/icons.svg#' + key);
  card.dataset.state = entry.state;
  card.classList.remove('several');
  if (entry.state === 'menu') {
    const items = isDeli ? entry.items : entry.entree;
    label.textContent = isDeli ? 'Lunch sandwich' : items.length > 1 ? 'Entrées' : 'Entrée';
    const dishes = list(items.length ? items : ['No entrée listed']);
    if (!isDeli && entry.ratings?.length === dishes.length) {
      dishes.forEach((li, i) => {
        const name = tag('span', li.textContent, 'dish');
        li.replaceChildren(name, pastRatings(entry.ratings[i]));
      });
      if (items.length > 2) {
        card.classList.add('several');
        label.textContent = 'Entrées';
        label.append(tag('span', 'Past ratings'));
      }
    }
    mains.append(...dishes);
    const length = items.join(' ').length;
    mains.classList.toggle('long', length > 30 || items.length > 1);
    mains.classList.toggle('many', length > 75 || items.length > 3);
    if (entry.sides?.length) extra.append(details('Sides', entry.sides));
    if (entry.dessert?.length) extra.append(details('Dessert', entry.dessert));
    q('.partial').hidden = !entry.partial;
  } else {
    const messages = {
      loading: 'Loading menu…',
      error: 'Menu unavailable',
      unpublished: 'Menu not posted yet',
      other: campus.id === 'loomis' ? 'No Grill Main listed' : 'No featured items listed',
      weekend: 'Closed on weekends',
      closed: 'Closed',
      brunch: weekday(selected) === 0 ? 'Sunday brunch' : 'Brunch',
      notice: entry.text,
    };
    if (isBrunch) label.textContent = entry.regular ? 'Regular schedule' : 'In place of lunch';
    mains.append(tag('li', messages[entry.state]));
    if (isBrunch && day.hours.lunch) {
      extra.append(details('Brunch hours', [hoursLabel(day.hours.lunch)]));
    }
  }
  card.replaceChildren(fragment);
}

function hoursLabel(hours) {
  if (hours?.closed) return 'Closed';
  if (hours?.start == null) return 'Not posted';
  if (hours.end == null) return clockLabel(hours.start) + ' · Sit-down';
  return clockLabel(hours.start) + ' – ' + clockLabel(hours.end);
}

function renderHours(clock) {
  const section = el('hours');
  section.replaceChildren();
  const sps = campus.id === 'sps';
  const slots = sps ? ['lunch', 'deli', 'dinner'] : ['lunch', 'dinner'];
  if (day?.hours.hall) slots.push('hall');
  const icons = {lunch:'sun', deli:'bag', dinner:'moon', hall:'hall'};
  let fallback = false;
  for (const key of slots) {
    const entry = day?.[key];
    const hours = day?.hours[key];
    const name = key === 'hall' ? 'Building hours' : key === 'deli' ? services[key] :
      (sps ? 'Coit ' : '') + (entry?.state === 'brunch' ? 'Brunch' : services[key]);
    const row = tag('div', '', 'service ' + key);
    row.append(icon(icons[key]), tag('span', name, 'name'));
    const status = tag('span', '', 'status');
    const period = tag('span', '', 'period');
    if (entry?.state === 'notice') period.textContent = entry.text;
    else if (['closed', 'weekend'].includes(entry?.state)) period.textContent = 'Closed';
    else if (day) {
      period.textContent = hoursLabel(hours);
      fallback ||= !!(hours?.fallback || entry?.regular);
      if (!hours) period.classList.add('unknown');
      if (!offline && entry && hours && isServing(clock, selected, hours, entry)) {
        status.textContent = 'Serving now';
        row.classList.add('open');
      }
    } else period.textContent = '—';
    row.append(status, period);
    section.append(row);
  }
  const west = campus.zone === 'America/Los_Angeles';
  el('hours-note').textContent = fallback ? 'Regular hours · ' + (west ? 'PT' : 'ET') :
    west ? 'Pacific time' : 'Eastern time';
}

function renderWeek() {
  if (campus.id === 'sps') return;
  const first = weekStart(selected, campus.weekStartsOn);
  const container = el('week-days');
  el('week-title').textContent = 'Week of ' + monthDay.format(new Date(first + 'T12:00:00Z'));
  el('week-source').hidden = !day?.lunch?.url;
  if (day?.lunch.url) el('week-source').href = day.lunch.url;
  el('school-name').textContent = campus.name;
  el('station-name').textContent = campus.station;
  if (container.dataset.first !== first) {
    container.replaceChildren();
    for (let i = 0; i < 7; i++) {
      const date = addDays(first, i);
      const d = new Date(date + 'T12:00:00Z');
      const button = tag('button');
      button.type = 'button';
      button.dataset.date = date;
      button.setAttribute('aria-label', menuDate.format(d));
      button.append(tag('span', shortDay.format(d)), tag('strong', String(d.getUTCDate())));
      button.onclick = () => navigate(date, { manual:true });
      container.append(button);
    }
    container.dataset.first = first;
  }
  for (const button of container.children) {
    const date = button.dataset.date;
    button.setAttribute('aria-pressed', String(date === selected));
    button.disabled = !valid(date);
  }
}

// Update only the changed text. No menu requests, page navigation, or card
// replacement for ordinary votes. A recurring entrée has the same history.
const dishKey = name => name.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
function updateRatings(date, rows) {
  if (campus.id !== 'sps' || date !== selected || day?.date !== date) return;
  const totals = new Map(rows.map(({dish, up, fine, down}) => [dish, { up, fine, down }]));
  if (pending?.key === dataKey(date)) pending.updates.push(...rows);
  for (const current of cache.get(dataKey(date))?.days ?? []) {
    for (const key of ['lunch','dinner']) {
      const entry = current[key];
      if (!entry?.entree?.length) continue;
      const prior = entry.ratings;
      const next = entry.entree.map((name, i) => totals.get(dishKey(name)) ?? prior?.[i]);
      if (next.some(x => !x)) continue;
      entry.ratings = next;
      if (current !== day) continue;
      if (!prior) { renderCard(key, entry); continue; }
      const elements = el(key).querySelectorAll('.main-items .ratings');
      next.forEach((counts, i) => {
        if (['up','fine','down'].every(k => counts[k] === prior[i][k])) return;
        const line = pastRatings(counts);
        line.classList.add('changed');
        elements[i]?.replaceWith(line);
        el('vote-status').textContent = entry.entree[i] + '. ' + (line.getAttribute('aria-label') || line.textContent);
      });
    }
  }
}

function syncFeed() {
  const data = selected && cache.get(dataKey(selected));
  if (!data?.live || campus.id !== 'sps' || day?.date !== selected || document.hidden || offline) {
    feed.stop();
    return;
  }
  const names = [...(day.lunch.entree ?? []), ...(day.dinner.entree ?? [])];
  feed.watch(names.length ? selected : null, JSON.stringify(names));
}

function render(data, warning = '', disconnected = false) {
  day = data;
  offline = disconnected;
  el('panels').setAttribute('aria-busy', String(!day && !warning));
  const onBreak = day?.lunch.state === 'notice' && day.dinner.state === 'notice' &&
    day.lunch.text === day.dinner.text && (!day.deli || day.deli.state === 'weekend' ||
      (day.deli.state === 'notice' && day.deli.text === day.lunch.text));
  el('panels').hidden = onBreak;
  el('break').hidden = !onBreak;
  if (onBreak) {
    el('break-title').textContent = day.lunch.text;
    el('break-message').textContent = 'No lunch or dinner menu for ' +
      menuDate.format(new Date(day.date + 'T12:00:00Z')) + '.';
    el('break-link').href = day.lunch.url;
  } else {
    for (const key of serviceKeys()) {
      renderCard(key, day?.[key] ?? { state: warning ? 'error' : 'loading' });
    }
    renderWeek();
    renderHours(schoolTime());
  }
  el('warning').hidden = !warning;
  el('warning-text').textContent = warning;
  syncFeed();
}

function valid(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && value >= el('date').min && value <= el('date').max &&
    Number.isFinite(Date.parse(value)) && addDays(value, 0) === value;
}

function showDate() {
  const { date } = schoolTime();
  const d = new Date(selected + 'T12:00:00Z');
  const relative = selected === date ? 'Today' : selected === addDays(date, 1) ? 'Tomorrow' : '';
  const year = selected.slice(0, 4) !== date.slice(0, 4) ? ', ' + selected.slice(0, 4) : '';
  el('menu-date').textContent = (relative ? relative + ', ' + monthDay.format(d) : menuDate.format(d)) + year;
  el('date').value = selected;
  el('previous').disabled = selected <= el('date').min;
  el('next').disabled = selected >= el('date').max;
  el('reset').hidden = !pinned;
  el('reset').textContent = selected === date ? 'Auto' : 'Today';
  document.title = campus.title + ' Dining · ' + menuDate.format(d) + year;
}

async function navigate(date = autoDate(), { manual = false, refresh = false } = {}) {
  if (!valid(date)) { date = autoDate(); manual = false; }
  pinned = manual;
  selected = date;
  const url = new URL(location.href);
  if (campus.id !== 'sps' || url.searchParams.has('school') || pinned) url.searchParams.set('school', campus.id);
  if (pinned) url.searchParams.set('date', date);
  else url.searchParams.delete('date');
  if (location.href !== url.href) history.replaceState(null, '', url);
  showDate();

  const key = dataKey(date), id = campus.id;
  const cached = cache.get(key);
  const saved = cached?.days.find(d => d.date === date);
  if (pending && pending.key !== key) {
    pending.controller.abort();
    pending = null;
  }
  if (saved && !refresh && Date.now() - cached.fetchedAt < 300000 && !cached.incomplete) {
    render(saved);
    return;
  }
  if (day?.date !== date) render(saved);
  if (pending?.key === key) return;
  const job = { key, controller: new AbortController(), updates: [] };
  pending = job;
  const timeout = setTimeout(() => job.controller.abort(), 18000);
  try {
    const r = await fetch('/api/menu?school=' + id + '&date=' + date, { signal: job.controller.signal });
    if (!r.ok) throw new Error('Unavailable');
    const data = await r.json();
    if (pending !== job) return;
    if (data.school !== id || data.start !== periodStart(campus, date) ||
        !data.days?.some(d => d.date === selected)) throw new Error('Wrong school or day');
    let stale = false;
    for (const entry of data.days) {
      const old = cached?.days.find(d => d.date === entry.date);
      for (const slot of serviceKeys()) {
        if (entry[slot].state === 'error' && old && old[slot].state !== 'error') {
          entry[slot] = { ...old[slot], saved: true };
          if (selected === entry.date) stale = true;
        }
      }
    }
    cache.delete(key);
    cache.set(key, data);
    if (cache.size > 12) cache.delete(cache.keys().next().value);
    const next = data.days.find(d => d.date === selected);
    const failed = serviceKeys().some(slot => next[slot].state === 'error');
    render(next, failed ? 'Some menus could not be loaded.' : stale ? 'Some items are from the last successful update.' : '');
    pending = null;
    if (job.updates.length) updateRatings(selected, job.updates);
  } catch {
    if (pending !== job) return;
    const last = cached?.days.find(d => d.date === selected);
    render(last, last ? 'Offline. Showing the last menu saved for this date.' : 'Could not reach the menu service.', true);
  } finally {
    clearTimeout(timeout);
    if (pending === job) pending = null;
  }
}

function setCampus(next, first = false) {
  if (!first) {
    try { localStorage.setItem('dining-campus', next.id); } catch {}
    if (next === campus) return;
  }
  const keepDate = first ? requested : pinned ? selected : null;
  feed.stop();
  pending?.controller.abort();
  pending = null;
  campus = next;
  day = selected = previousClock = null;
  const sps = campus.id === 'sps';
  el('deli').hidden = !sps;
  if (!sps) el('deli').replaceChildren();
  el('week-card').hidden = sps;
  el('vote-status').textContent = '';
  el('panels').dataset.campus = campus.id;
  el('break-link').firstChild.textContent = sps ? 'View on FLIK ' : 'Open full menu ';
  venue.lunch = venue.dinner = campus.hall;
  updatePicker(campus);
  const timeZone = campus.zone;
  currentTime = fmt({ timeZone, hour: 'numeric', minute: '2-digit', second: '2-digit' });
  currentDate = fmt({ timeZone, weekday: 'short', month: 'short', day: 'numeric' });
  el('clock').parentElement.title = campus.name + ' · ' + (timeZone === 'America/Los_Angeles' ? 'Pacific' : 'Eastern') + ' time';
  updateClock();
  navigate(keepDate || autoDate(), {manual:!!keepDate});
}

function updateClock() {
  const now = new Date(), clock = schoolTime(now);
  el('clock').dateTime = now.toISOString();
  el('clock').textContent = currentTime.format(now);
  if (previousClock?.date !== clock.date) {
    el('calendar').textContent = currentDate.format(now);
    el('date').min = addDays(clock.date, -365);
    el('date').max = addDays(clock.date, 365);
    if (selected) showDate();
  }
  if (previousClock && !pinned && selected !== defaultDay(clock)) navigate();
  else if (previousClock?.minute !== clock.minute) renderHours(clock);
  previousClock = clock;
}

el('previous').onclick = () => navigate(addDays(selected, -1), { manual: true });
el('next').onclick = () => navigate(addDays(selected, 1), { manual: true });
el('date').onchange = e => navigate(e.target.value, { manual: true });
el('date').onclick = e => {
  // Clicking anywhere on the label opens the native date chooser.
  if (e.target.showPicker) try { e.target.showPicker(); } catch { /* Native fallback. */ }
};
el('reset').onclick = () => {
  const today = schoolTime().date;
  if (selected === today || today === autoDate()) navigate();
  else navigate(today, { manual: true });
};
const refresh = () => navigate(pinned ? selected : autoDate(), { manual: pinned, refresh: true });
el('retry').onclick = refresh;
window.addEventListener('online', refresh);
window.addEventListener('offline', () => {
  feed.stop();
  if (day) render(day, 'Offline. Showing the last menu saved for this date.', true);
});
window.addEventListener('pagehide', () => feed.stop());
window.addEventListener('pageshow', event => { if (event.persisted) refresh(); });
document.addEventListener('visibilitychange', () => {
  if (document.hidden) feed.stop();
  else { updateClock(); syncFeed(); refresh(); }
});
window.addEventListener('keydown', event => {
  if (!el('campus-panel').hidden || event.target === el('date') || event.metaKey || event.altKey || event.ctrlKey) return;
  if (event.key === 'ArrowLeft') el('previous').click();
  if (event.key === 'ArrowRight') el('next').click();
});

function setControl(id, label, symbol) {
  const button = el(id);
  button.setAttribute('aria-label', label);
  button.title = label;
  button.querySelector('use').setAttribute('href', '/icons.svg#' + symbol);
}
function switchTheme(theme) {
  const light = theme === 'light';
  document.documentElement.dataset.theme = light ? 'light' : 'dark';
  document.querySelector('meta[name="theme-color"]').content = light ? '#edf3f8' : '#0a1019';
  setControl('theme', light ? 'Switch to dark mode' : 'Switch to light mode', light ? 'moon' : 'sun');
}
let theme = 'dark';
try { theme = localStorage.getItem('sps-dining-theme') || theme; } catch {}
switchTheme(theme);
el('theme').onclick = () => {
  theme = theme === 'light' ? 'dark' : 'light';
  switchTheme(theme);
  try { localStorage.setItem('sps-dining-theme', theme); } catch {}
};
const screenRoot = document.documentElement;
const isFull = () => !!(document.fullscreenElement || document.webkitFullscreenElement);
const enter = screenRoot.requestFullscreen ?? screenRoot.webkitRequestFullscreen;
const exit = document.exitFullscreen ?? document.webkitExitFullscreen;
el('fullscreen').hidden = !enter || !exit || !(document.fullscreenEnabled ?? document.webkitFullscreenEnabled);
function screenError() {
  clearTimeout(screenNoteTimer);
  el('screen-note').hidden = false;
  screenNoteTimer = setTimeout(() => { el('screen-note').hidden = true; }, 4000);
}
function screenChanged() {
  el('screen-note').hidden = true;
  const full = isFull();
  setControl('fullscreen', full ? 'Exit full screen' : 'Enter full screen', full ? 'shrink' : 'expand');
}
el('fullscreen').onclick = async () => {
  try {
    if (isFull()) await exit.call(document);
    else await enter.call(screenRoot);
  } catch { screenError(); }
};
document.addEventListener('fullscreenchange', screenChanged);
document.addEventListener('webkitfullscreenchange', screenChanged);
document.addEventListener('webkitfullscreenerror', screenError);

const updatePicker = schoolPicker(campus, next => setCampus(next));
setCampus(campus, true);
setInterval(updateClock, 1000);
setInterval(() => { if (!document.hidden) refresh(); }, 5 * 60 * 1000);
