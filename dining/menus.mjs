import { apiUrl, menuUrl, parseMenu, sectionKey } from '../src/menu.mjs';
import { school } from '../src/schools.mjs';
import { loadExternal, parseDeerfield, parseLawrenceville, parsePeddie } from '../src/providers.mjs';
import { fetchWra, parseWra } from '../src/wra.mjs';
import { addDays } from './public/dates.js';
import { periodStart } from './public/schools.js';
import { eventHours, locationHours, locationSchedules, regularHours } from './other-hours.mjs';

const meals = ['lunch', 'dinner'];
const clean = value => String(value ?? '').replace(/<[^>]*>/g, '').replace(/&amp;/g, '&')
  .replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
const unique = values => [...new Set(values.map(clean).filter(Boolean))];
const weekDays = start => Array.from({length: 7}, (_, i) => addDays(start, i));
const unavailable = (id, meal, date) => ({ url: menuUrl(meal, date, id), state: 'error' });

export function selectedGroups(groups) {
  const items = key => unique(groups.filter(g => sectionKey(g.name).replace(/^main /, '') === key)
    .flatMap(g => g.items));
  return { entree: items('entree'), sides: items('sides'), dessert: items('dessert').filter(s => !/^dessert$/i.test(s)) };
}

function menuEntry(menu, url) {
  if (menu.closed) return { state: 'closed', url };
  if (menu.brunch) return { state: 'brunch', url };
  const selected = selectedGroups(menu.groups);
  if (Object.values(selected).some(items => items.length)) {
    return { state: 'menu', url, ...selected, partial: !!menu.partial };
  }
  return { state: menu.available ? 'other' : 'unpublished', url };
}

function assemble(date, lunch, dinner, schedule) {
  // A real lunch or a dated closure takes precedence over a regular brunch.
  if (lunch.state === 'unpublished' && schedule.brunch?.start != null && !schedule.lunch?.start) {
    lunch = { state: 'brunch', url: lunch.url, regular: true };
  }
  const hours = { lunch: lunch.state === 'brunch' ? schedule.brunch : schedule.lunch, dinner: schedule.dinner };
  if (schedule.hall) hours.hall = schedule.hall;
  return { date, lunch, dinner, hours };
}

async function download(fetcher, url, asJson = false) {
  const res = await fetcher(url, { signal: AbortSignal.timeout(8500), headers: {Accept: asJson ? 'application/json' : 'text/html'} });
  if (!res.ok) throw new Error('Menu source unavailable');
  return asJson ? res.json() : res.text();
}

function flikMeal(id, meal, date, data) {
  const row = data?.days.find(d => d.date === date);
  const url = menuUrl(meal, date, id);
  if (!data || (row && !Array.isArray(row.menu_items))) return unavailable(id, meal, date);
  const items = row?.menu_items ?? [];
  const labels = items.map(i => clean(i.text || i.food?.name));
  if (meal === 'lunch' && labels.some(s => /^\W*brunch\W*$|^brunch (?:is )?(?:served |offered )?in lieu of .*lunch/i.test(s))) {
    return { url, state: 'brunch' };
  }
  if (labels.some(s => /^(?:(?:[\w’' -]*dining(?: hall)? )?(?:is )?closed\b|no (?:lunch|dinner) service\b)/i.test(s))) return { url, state: 'closed' };
  const notices = unique(items.filter(i => i.is_holiday && !i.food).map(i => i.text));
  if (notices.length && !items.some(i => i.food)) return { url, state: 'notice', text: notices.join(' · ') };
  const parsed = parseMenu(data, meal, date, id);
  return menuEntry(parsed, url);
}

async function flikWeek(id, start, fetcher) {
  const dates = weekDays(start);
  const [lunch, dinner, venues] = await Promise.all([
    ...meals.map(async meal => {
      try {
        const data = await download(fetcher, apiUrl(meal, start, id), true);
        if (!Array.isArray(data.days) || (data.days.length && !data.days.some(d => dates.includes(d.date)))) return null;
        return data;
      } catch { return null; }
    }),
    id === 'loomis' ? null : download(fetcher, 'https://' + school(id).host + '.api.flikisdining.com/menu/api/schools/', true)
      .then(items => Array.isArray(items) ? items : null).catch(() => null),
  ]);
  return dates.map(date => {
    const services = [lunch, dinner].map((data, i) => {
      try { return flikMeal(id, meals[i], date, data); }
      catch { return unavailable(id, meals[i], date); }
    });
    return assemble(date, ...services, regularHours(id, date, venues));
  });
}

async function wraWeek(start, fetcher) {
  // A web request never writes to the bot's menu_cache or changes its refresh schedule.
  const slides = await fetchWra(fetcher);
  const url = school('wra').url;
  return weekDays(start).map(date => {
    const menus = meals.map(meal => {
      try { return menuEntry(parseWra(slides, meal, date), url); }
      catch { return unavailable('wra', meal, date); }
    });
    return assemble(date, ...menus, {});
  });
}

async function diningHub(id, date, fetcher) {
  const url = school(id).url;
  const [schedule, lunch, dinner] = await Promise.all([
    download(fetcher, url).then(html => locationHours(locationSchedules(html), date)).catch(() => ({})),
    ...meals.map(meal => loadExternal(id, meal, date, fetcher)
      .then(result => menuEntry(result, url)).catch(() => unavailable(id, meal, date))),
  ]);
  // A period marked off by the food service can still have template recipes.
  const service = (key, entry) => schedule[key]?.closed
    ? { state: key === 'lunch' && schedule.brunch?.start != null ? 'brunch' : 'closed', url } : entry;
  return assemble(date, service('lunch', lunch), service('dinner', dinner), schedule);
}

async function peddie(date, fetcher) {
  const url = 'https://peddie.org/wp-json/tribe/events/v1/events/?' + new URLSearchParams({
    categories: 'pfs-menus', start_date: date + ' 00:00:00', end_date: date + ' 23:59:59', per_page: '50',
  });
  const data = await download(fetcher, url, true);
  if (data.total_pages > 1) throw new Error('Incomplete event list');
  const entries = meals.map(meal => menuEntry(parsePeddie(data, meal, date), school('peddie').url));
  return assemble(date, ...entries, eventHours(data.events, date));
}

// Restrict the HTML to the requested day's block before parsing. Date headings
// remain in the block for the bot's own exact-date checks.
function dayBlock(html, id, date) {
  const deerfield = id === 'deerfield';
  const label = new Intl.DateTimeFormat('en-US', {
    timeZone: 'UTC', day: 'numeric', month: 'long', ...(deerfield ? { year: 'numeric' } : { weekday: 'long' }),
  }).format(new Date(date + 'T12:00:00Z'));
  const headings = deerfield ? /<h2\b[^>]*class="menu-date"[^>]*>.*?<\/h2>/gis :
    /<h[12]\b[^>]*>[\s\S]*?<\/h[12]>/gi;
  const marks = [...html.matchAll(headings)];
  const index = marks.findIndex(m => deerfield ? clean(m[0]).endsWith(label) : clean(m[0]) === label);
  if (index === -1) return null;
  const fragment = html.slice(marks[index].index, marks[index + 1]?.index);
  const inner = deerfield ? fragment.split('</div>\n\t\t\t</div>')[0] : fragment.replace(/<\/?section\b[^>]*>/gi, '');
  return deerfield ? '<div class="dining-hall-menu-shortcode">' + inner + '</div>' : inner;
}

async function htmlDay(id, date, fetcher) {
  const url = school(id).url;
  const html = await download(fetcher, url);
  const day = dayBlock(html, id, date);
  const parse = id === 'deerfield' ? parseDeerfield : parseLawrenceville;
  const headings = day?.match(/<(h[123]|p)\b[^>]*>[\s\S]*?<\/\1>/gi)?.map(item => clean(item).replace(/\s/g, '').toLowerCase()) ?? [];
  const entries = meals.map(meal => {
    if (!day) return { state: 'unpublished', url };
    const i = headings.indexOf(meal);
    if (i >= 0 && /^closed\b/i.test(headings[i + 1])) return { state: 'closed', url };
    if (meal === 'lunch' && i < 0 && headings.includes('brunch')) return { state: 'brunch', url };
    return menuEntry(parse(day, meal, date), url);
  });
  return assemble(date, ...entries, regularHours(id, date));
}

export async function campusMenus(campus, date, fetcher = fetch) {
  const { id } = campus;
  const source = school(id);
  const start = periodStart(campus, date);
  let days;
  try {
    if (source.host) days = await flikWeek(id, start, fetcher);
    else if (id === 'wra') days = await wraWeek(start, fetcher);
    else if (source.provider === 'elevate') days = [await diningHub(id, date, fetcher)];
    else if (id === 'peddie') days = [await peddie(date, fetcher)];
    else days = [await htmlDay(id, date, fetcher)];
  } catch {
    days = (campus.period === 'week' ? weekDays(start) : [date]).map(day =>
      assemble(day, unavailable(id, 'lunch', day), unavailable(id, 'dinner', day), regularHours(id, day)));
  }
  const incomplete = days.some(day => meals.some(meal => day[meal].state === 'error'));
  return { school: id, start, days, incomplete, fetchedAt: Date.now() };
}
