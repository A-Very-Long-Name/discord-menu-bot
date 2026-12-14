import { dishKey } from '../src/ratings.mjs';

export function ratingsEnabled(env) {
  return Boolean(env?.RATINGS_DB && typeof env.PUBLIC_RATINGS_GUILD_ID === 'string' &&
    /^\d{17,20}$/.test(env.PUBLIC_RATINGS_GUILD_ID));
}

export function entreesForDay(day) {
  return [day.lunch, day.dinner].filter(meal => meal.state === 'menu' && meal.entree?.length);
}

// Only the server selects the guild, school and dish names. No voter, click or
// serving-date information is selected. A withdrawal still produces a zero.
export async function readCounts(env, keys) {
  const query = `SELECT dish, SUM(value = 1) AS up, SUM(value = 2) AS fine, SUM(value = -1) AS down
    FROM vote_scope_states
    WHERE scope_id = ? AND school = 'sps' AND dish IN (SELECT value FROM json_each(?))
      AND value IN (1, 2, -1)
    GROUP BY dish`;
  let timer;
  try {
    const read = env.RATINGS_DB.prepare(query).bind('guild:' + env.PUBLIC_RATINGS_GUILD_ID, JSON.stringify(keys)).all();
    const { results } = await Promise.race([
      read,
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Ratings timeout')), 1500); }),
    ]);
    const totals = new Map(results.map(({ dish, up, fine, down }) => [dish, { up, fine, down }]));
    return new Map(keys.map(key => [key, totals.get(key) ?? { up: 0, fine: 0, down: 0 }]));
  } finally {
    clearTimeout(timer);
  }
}

export async function addPastRatings(week, env) {
  if (!ratingsEnabled(env) || (week.school && week.school !== 'sps')) return;
  const meals = week.days.flatMap(entreesForDay);
  const keys = [...new Set(meals.flatMap(meal => meal.entree.map(dishKey)))];
  if (!keys.length) return;
  try {
    const totals = await readCounts(env, keys);
    for (const meal of meals) meal.ratings = meal.entree.map(name => totals.get(dishKey(name)));
  } catch {
    console.warn('Past ratings temporarily unavailable');
  }
}

// Resolve subscriptions from published menus, never from browser-supplied dish keys.
export function connectRatings(env, day) {
  const names = [...new Set(entreesForDay(day).flatMap(meal => meal.entree.map(dishKey)))];
  const json = JSON.stringify(names);
  if (!names.length || new TextEncoder().encode(json).length > 1800) {
    return new Response('No live ratings for this menu', { status: 404 });
  }
  const room = env.RATING_ROOM.getByName('sps');
  return room.fetch('https://ratings.internal/watch?items=' + encodeURIComponent(json), {
    headers: { Upgrade: 'websocket' },
  });
}
