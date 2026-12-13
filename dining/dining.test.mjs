import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { handleRequest, loadWeek } from './worker.mjs';
import { deliHours, mealHours } from './hours.mjs';
import { addDays, campusTime, clockLabel, defaultDay, isServing, weekStart } from './public/dates.js';

const fixture = name => JSON.parse(readFileSync(new URL('../test/' + name + '.json', import.meta.url)));
const date = '2026-09-09';
const now = new Date(date + 'T16:00:00Z');
const message = body => ({ type: 'message_box', content: { headline: 'Hours of Operation', body } });
const times = {
  lunch: '11:00 PM - 1 PM (Closing at 1:15 PM on Wednesday)',
  dinner: '5:00 PM - 7:15 PM',
  brunch: '9:00 AM - 1:00 PM',
};
const venues = [{ slug: 'grab-n-go-deli-bar' }];
for (const day of ['mon', 'tue', 'wed', 'thu', 'fri']) {
  Object.assign(venues[0], { [day + '_enabled']: true, [day + '_start']: '11:00:00', [day + '_end']: '13:00:00' });
}

function upstream(custom = {}, calls = []) {
  return async url => {
    const address = new URL(url);
    assert.equal(address.hostname, 'sps.api.flikisdining.com');
    const meal = address.pathname.split('/menu-type/')[1]?.split('/')[0];
    const key = url.includes('messages/') ? meal + 'Hours' : url.includes('grab-n-go') ? 'deli' :
      url.endsWith('/schools/') ? 'venues' : meal;
    calls.push(key);
    if (Object.hasOwn(custom, key)) {
      if (custom[key] === null) throw new Error('Offline');
      return Response.json(custom[key]);
    }
    if (key === 'venues') return Response.json(venues);
    if (key.endsWith('Hours')) return Response.json([message(times[meal])]);
    if (meal === 'brunch') return Response.json({ days: [] });
    return Response.json(fixture(key === 'deli' ? key : key + '-' + date));
  };
}
const request = (suffix = '?date=' + date, method = 'GET') => new Request('https://dining.example/api/week' + suffix, { method });

test('School-local rollover keeps both cards on one day, including DST and New Year', () => {
  for (const [utc, expected] of [
    ['2026-09-09T18:05:00Z', '2026-09-09'], ['2026-09-09T23:59:00Z', '2026-09-09'],
    ['2026-09-10T00:00:00Z', '2026-09-10'], ['2026-12-13T00:59:00Z', '2026-12-12'],
    ['2026-12-13T01:00:00Z', '2026-12-13'], ['2027-01-01T01:01:00Z', '2027-01-01'],
  ]) assert.equal(defaultDay(campusTime(new Date(utc))), expected);
  assert.equal(weekStart('2026-11-07'), '2026-11-01');
  assert.equal(addDays('2026-03-08', 1), '2026-03-09');
  assert.equal(weekStart('2027-01-01'), '2026-12-27');
  assert.equal(clockLabel(0), '12:00 AM');
  assert.equal(clockLabel(720), '12:00 PM');
  assert.equal(clockLabel(1155), '7:15 PM');
});

test('Serving now is limited to the selected day and confirmed interval', () => {
  const hours = {start: 660, end: 795};
  const serving = (minute, entry = {}, override = {}, day = date) =>
    isServing({ date: day, minute }, date, { ...hours, ...override }, { state: 'menu', ...entry });
  assert.equal(serving(659), false);
  assert.equal(serving(660), true);
  assert.equal(serving(794), true);
  assert.equal(serving(795), false);
  assert.equal(serving(720, {state:'brunch'}), true);
  for (const entry of [{state:'brunch', regular:true}, {saved:true}, {state:'unpublished'}, {state:'error'}]) {
    assert.equal(serving(720, entry), false);
  }
  assert.equal(serving(720, {}, {closed:true}), false);
  assert.equal(serving(720, {}, {fallback:true}), false);
  assert.equal(serving(720, {}, {}, '2026-09-10'), false);
});

test('Live FLIK fixture selection matches Coit and weekday Grab ’n Go only', async () => {
  const calls = [];
  const answer = await loadWeek(date, upstream({}, calls));
  assert.equal(answer.start, '2026-09-06');
  assert.equal(answer.incomplete, false);
  assert.equal(answer.days.length, 7);
  const d = answer.days[3];
  assert.equal(d.date, date);
  assert.deepEqual(d.lunch.entree, ['BBQ Pulled Chicken Sandwich']);
  assert.deepEqual(d.lunch.sides, ['Sweet Potato Fries']);
  assert.deepEqual(d.lunch.dessert, []);
  assert.deepEqual(d.dinner.entree, ['Old Fashioned Meatloaf (beef/pork)']);
  assert.deepEqual(d.dinner.sides, ['Macaroni & Cheese', 'Steamed Broccoli']);
  assert.deepEqual(d.dinner.dessert, ['Berry Cheesecake Bars']);
  assert.deepEqual(d.deli.items, ['Italian Combo']);
  assert.match(d.deli.url, /grab-n-go-deli-bar\/lunch\/2026-09-09$/);
  assert.doesNotMatch(JSON.stringify(answer), /clam chowder|jackfruit|vegetarian|vote|discord|meal_id/i);
  assert.equal(calls.filter(x => x === 'deli').length, 1);
  assert.equal(answer.days[6].deli.state, 'weekend');
  assert.deepEqual(answer.days[6].hours.deli, {closed: true});
});

test('Coit supports button categories without flags and keeps a real Sunday lunch', async () => {
  const dinner = fixture('dinner-2026-10-04');
  const { days } = await loadWeek('2026-10-04', upstream({ dinner, lunch: dinner, deli: { days: [] } }));
  assert.equal(days[0].lunch.state, 'menu');
  assert.deepEqual(days[0].dinner.entree, ['Chicken Marsala']);
  assert.equal(days[0].deli.state, 'weekend');
});

test('Meal hours correct the confirmed lunch typo only, including the Wednesday exception', () => {
  assert.deepEqual(mealHours([message(times.lunch)], 'lunch', date), {start: 660, end: 795});
  assert.deepEqual(mealHours([message(times.lunch)], 'lunch', '2026-09-10'), {start: 660, end: 780});
  assert.deepEqual(mealHours([message(times.dinner)], 'dinner', date), {start: 1020, end: 1155});
  assert.deepEqual(mealHours([message(times.brunch)], 'brunch', date), {start: 540, end: 780});
  assert.deepEqual(mealHours([message('11:20 AM – 2:05 PM')], 'lunch', date), {start: 680, end: 845});
  assert.deepEqual(mealHours(null, 'lunch', date), {start: 660, end: 795, fallback: true});
  assert.equal(mealHours([message('5:93 PM - 7:30 PM')], 'dinner', date).fallback, true);
  const special = { ...message('Closed'), start_date: date, end_date: date };
  assert.deepEqual(mealHours([message(times.dinner), special], 'dinner', date), {closed: true});
  assert.equal(mealHours([special, message(times.dinner)], 'dinner', '2026-09-10').end, 1155);
  assert.deepEqual(deliHours(venues, date), {start: 660, end: 780});
  assert.deepEqual(deliHours([{...venues[0], wed_enabled: false}], date), {closed: true});
});

test('Separate brunch notice, holidays, missing menus and an explicit lunch', async () => {
  const holidays = (date, text) => ({ date, menu_items: [{ is_holiday: true, text }] });
  const lunch = { days: [
    holidays('2026-09-11', 'Winter Vacation'),
    holidays('2026-09-12', 'Brunch Served in Lieu of Breakfast & Lunch'),
    {date, menu_items: [{text:'Vegetarian Entree'}, {food:{name:'Peas'}}]},
  ] };
  const week = await loadWeek(date, upstream({lunch, deli: lunch}));
  assert.equal(week.days[0].lunch.regular, true);
  assert.equal(week.days[1].lunch.state, 'unpublished');
  assert.equal(week.days[3].lunch.state, 'other');
  assert.equal(week.days[5].lunch.text, 'Winter Vacation');
  assert.equal(week.days[5].deli.state, 'notice');
  assert.equal(week.days[6].lunch.state, 'brunch');
  assert.equal(week.days[6].hours.lunch.start, 540);
  assert.match(week.days[6].lunch.url, /brunch/);
});

test('Saturday brunch requires a substitution notice or actual food', async () => {
  const saturday = items => ({days:[{date:'2026-09-12',menu_items:items}]});
  for (const [items, state] of [
    [[{ food:{name:'Pancakes'} }], 'brunch'],
    [[{ text:'Breakfast served in lieu of brunch' }], 'unpublished'],
    [[], 'unpublished'],
  ]) {
    const data = await loadWeek(date, upstream({ brunch: saturday(items) }));
    assert.equal(data.days[6].lunch.state, state);
  }
});

test('Errors are isolated by source and date and never cached as a successful week', async () => {
  for (const disaster of [null, {days:[{date, menu_items:null}]}, {days:[{date, menu_items:[null]}]}, {days:[{date:'2026-10-20'}]}]) {
    const cache = {match: async () => null, put: () => assert.fail('Failed response cached')};
    const response = await handleRequest(request(), {waitUntil() {}}, {
      now, cache, fetcher: upstream({dinner:disaster, venues:null}),
    });
    const week = await response.json();
    assert.equal(week.incomplete, true);
    assert.equal(week.days[3].dinner.state, 'error');
    assert.equal(week.days[3].lunch.state, 'menu');
    assert.equal(week.days[3].deli.state, 'menu');
    assert.equal(week.days[3].hours.deli.fallback, true);
  }
});

test('One canonical weekly cache entry and no calls for invalid dates, writes or Discord routes', async () => {
  const stored = new Map(), tasks = [], calls = [];
  const cache = {match: async req => stored.get(req.url)?.clone(), put: async (req, res) => stored.set(req.url, res)};
  const run = req => handleRequest(req, {waitUntil: p => tasks.push(p)}, {now, cache, fetcher:upstream({}, calls)});
  for (const bad of ['2026-02-30', '2028-02-29', 'bad', '../../', '']) assert.equal((await run(request('?date=' + bad))).status, 400);
  assert.equal((await run(request('', 'POST'))).status, 405);
  assert.equal((await run(new Request('https://dining.example/interactions'))).status, 404);
  assert.equal(calls.length, 0);
  const first = await run(request());
  await Promise.all(tasks);
  assert.equal(first.status, 200);
  assert.equal(stored.size, 1);
  assert.equal(first.headers.get('cache-control'), 'no-store');
  assert.equal([...stored.values()][0].headers.get('cache-control'), 'public, max-age=300');
  const count = calls.length;
  assert.deepEqual(await (await run(request('?date=2026-09-12&noise=1'))).json(), await first.json());
  assert.equal((await run(request('', 'HEAD'))).body, null);
  assert.equal(calls.length, count);
});
