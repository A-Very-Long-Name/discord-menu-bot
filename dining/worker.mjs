import { apiUrl, includeDeli, menuUrl, parseMenu, validDate } from '../src/menu.mjs';
import { addPastRatings, ratingsEnabled, connectRatings } from './ratings.mjs';
import { campusMenus, selectedGroups } from './menus.mjs';
import { campusById, periodStart } from './public/schools.js';
export { RatingRoom } from './room.mjs';
import { deliHours, mealHours } from './hours.mjs';
import { addDays, campusTime, defaultDay, weekday, weekStart } from './public/dates.js';

const root = 'https://sps.api.flikisdining.com/menu/api/';
const coit = 'st-pauls-school';
const deli = 'grab-n-go-deli-bar';
const days = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const tidy = value => String(value ?? '').replace(/<[^>]*>/g, '').replace(/&amp;/g, '&')
  .replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
const unique = names => [...new Set(names.map(tidy).filter(Boolean))];

function service(data, meal, date, brunch) {
  const isDeli = meal === 'deli';
  const url = isDeli ? 'https://sps.flikisdining.com/menu/' + deli + '/lunch/' + date : menuUrl(meal, date);
  if (isDeli && !includeDeli('lunch', date)) return { url, state: 'weekend' };
  const row = data?.days.find(d => d?.date === date);
  if (!data || (row && (!Array.isArray(row.menu_items) ||
      row.menu_items.some(i => !i || typeof i !== 'object')))) return { url, state: 'error' };
  const rows = row?.menu_items ?? [];
  const notices = unique(rows.filter(i => i.is_holiday && !i.food).map(i => i.text));
  const foods = rows.filter(i => !i.is_holiday || i.food);
  const partial = !!row?.has_unpublished_menus;
  if (isDeli) {
    const items = unique(foods.map(i => i.food?.name));
    if (items.length) return { url, state: 'menu', items, partial };
  } else {
    // Keep the very same station ordering and allowlist as the Discord bot.
    const { groups } = parseMenu({ days: [{ ...row, date, menu_items: foods }] }, meal, date);
    const { entree, sides, dessert } = selectedGroups(groups);
    if (entree.length || sides.length || dessert.length) {
      return { url, state: 'menu', entree, sides, dessert, partial };
    }
    if (meal === 'lunch' && (rows.some(i => !i.food && /brunch (?:served )?in lieu of (?:breakfast.*)?lunch/i.test(i.text)) ||
        (!notices.length && !foods.length && brunch?.menu_items?.some(i => i?.food?.name) &&
         !brunch.menu_items.some(i => /in lieu of brunch/i.test(i?.text))))) {
      return { url: menuUrl('brunch', date), state: 'brunch' };
    }
  }
  if (notices.length) return { url, state: 'notice', text: notices.join(' · ') };
  if (meal === 'lunch' && weekday(date) === 0 && !foods.length) {
    return { url: menuUrl('brunch', date), state: 'brunch', regular: true };
  }
  return { url, state: foods.some(i => i.food?.name) ? 'other' : 'unpublished' };
}

async function getJSON(fetcher, url, matches) {
  try {
    const response = await fetcher(url, {
      headers: { accept: 'application/json' }, signal: AbortSignal.timeout(5500),
    });
    if (!response.ok) return null;
    const json = await response.json();
    return matches(json) ? json : null;
  } catch {
    return null;
  }
}

export async function loadWeek(date, fetcher = fetch) {
  const start = weekStart(date);
  const dates = days.map((_, index) => addDays(start, index));
  // The upstream "start_date" says Monday even though the first row is Sunday.
  const week = url => getJSON(fetcher, url, data => Array.isArray(data?.days) && data.days.every(d => d?.date) &&
    (!data.days.length || data.days.some(day => dates.includes(day.date))));
  const hours = meal => getJSON(fetcher, root + 'messages/school/' + coit + '/menu-type/' + meal + '/', Array.isArray);
  const lunchData = week(apiUrl('lunch', start));
  const brunchData = lunchData.then(lunch => {
    const needsBrunch = lunch && [dates[0], dates[6]].some(day =>
      !lunch.days.find(d => d.date === day)?.menu_items?.length);
    return needsBrunch ? week(apiUrl('brunch', start)) : null;
  });
  const [lunch, dinner, sandwiches, venues, middayTimes, eveningTimes, brunchTimes, brunch] = await Promise.all([
    lunchData, week(apiUrl('dinner', start)),
    week(apiUrl('lunch', start).replace('/' + coit + '/', '/' + deli + '/')),
    getJSON(fetcher, root + 'schools/', Array.isArray),
    hours('lunch'), hours('dinner'), hours('brunch'), brunchData,
  ]);
  const entries = dates.map(day => {
    const alternative = brunch?.days.find(d => d.date === day);
    const midday = service(lunch, 'lunch', day, Array.isArray(alternative?.menu_items) ? alternative : null);
    const isBrunch = midday.state === 'brunch';
    return {
      date: day, lunch: midday,
      dinner: service(dinner, 'dinner', day),
      deli: service(sandwiches, 'deli', day),
      hours: {
        lunch: isBrunch ? mealHours(brunchTimes, 'brunch', day) : mealHours(middayTimes, 'lunch', day),
        dinner: mealHours(eveningTimes, 'dinner', day),
        deli: deliHours(venues, day),
      },
    };
  });
  const incomplete = entries.some(d => [d.lunch, d.dinner, d.deli].some(s => s.state === 'error') ||
    Object.values(d.hours).some(h => h.fallback));
  return { start, days: entries, incomplete, fetchedAt: Date.now() };
}

// Each cache key belongs to one campus and one source period. Ratings never
// enter the edge cache. Old clients can keep using the original SPS week URL.
async function cachedPeriod(url, campus, date, cache, ctx, fetcher) {
  const start = periodStart(campus, date);
  const key = new Request(url.origin + '/api/menu?v=4&school=' + campus.id + '&date=' + start);
  try {
    const hit = await cache?.match(key);
    if (hit) return await hit.json();
  } catch { /* The menu remains available without edge caching. */ }
  const data = campus.id === 'sps' ? await loadWeek(date, fetcher) : await campusMenus(campus, date, fetcher);
  data.school = campus.id;
  if (!data.incomplete && cache && ctx) {
    const cached = Response.json(data, { headers: { 'Cache-Control': 'public, max-age=300' } });
    ctx.waitUntil(cache.put(key, cached).catch(() => {}));
  }
  return data;
}

export async function handleRequest(request, ctx, { now = new Date(), fetcher = fetch, cache = globalThis.caches?.default, env } = {}) {
  const url = new URL(request.url);
  const socket = url.pathname === '/api/ratings/live';
  if (url.pathname !== '/api/week' && url.pathname !== '/api/menu' && !socket) return new Response('Not found', { status: 404 });
  if (!['GET', 'HEAD'].includes(request.method)) return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD' } });
  const campus = campusById(url.pathname === '/api/week' ? 'sps' : (url.searchParams.get('school') ?? 'sps'));
  if (!campus) return Response.json({ error: 'Unknown school.' }, { status: 400 });
  const live = campus.id === 'sps' && ratingsEnabled(env) && !!env.RATING_ROOM;
  if (socket) {
    if (!live) return new Response(null, { status: 404 });
    if (request.method !== 'GET' || request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return new Response(null, { status: 426 });
    }
    if (request.headers.get('Origin') !== url.origin) return new Response(null, { status: 403 });
  }
  const clock = campusTime(now, campus.zone);
  const date = url.searchParams.get('date') ?? defaultDay(clock);
  if (!validDate(date) || date < addDays(clock.date, -365) || date > addDays(clock.date, 365)) {
    return Response.json({ error: 'Choose a date within one year of today.' }, { status: 400 });
  }
  const headers = { 'Cache-Control': 'no-store', 'Content-Type': 'application/json', 'X-Content-Type-Options': 'nosniff' };
  if (request.method === 'HEAD') return new Response(null, { headers });
  const data = await cachedPeriod(url, campus, date, cache, ctx, fetcher);
  if (socket) return connectRatings(env, data.days.find(day => day.date === date));
  if (campus.id === 'sps') {
    await addPastRatings(data, env);
    if (live) data.live = true;
  }
  return Response.json(data, { headers });
}

export default { fetch: (request, env, ctx) => handleRequest(request, ctx, { env }) };
