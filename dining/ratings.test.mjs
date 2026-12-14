import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { addPastRatings } from './ratings.mjs';
import { handleRequest } from './worker.mjs';
import { totals, summary, displaySummary } from '../src/ratings.mjs';
import { ratingPercent } from './public/rating.js';

test('The board, public menus and DMs share a weighted rating and distinguish zero from no votes', () => {
  for (const [up, fine, down, expected] of [
    [0,0,0,null], [0,0,1,0], [0,1,0,50], [1,0,0,100], [1,1,0,75],
    [0,1,1,25], [2,1,1,63], [6,3,1,75], [1,0,2,33], [0,10,0,50],
  ]) {
    const counts = {up, fine, down};
    assert.equal(ratingPercent(counts), expected);
    const text = `👍 ${up} · 🤔 ${fine} · 👎 ${down} · ${expected}% rating`;
    assert.equal(summary(counts), expected == null ? 'No ratings yet' : text);
    assert.equal(displaySummary(counts,true), expected == null ? 'No personal ratings yet' : 'Personal ratings\n' + text);
  }
  assert.equal(ratingPercent({up:1,down:1}), 50);
});

const guild = '123456789012345678';
const scope = 'guild:' + guild;
const date = '2026-12-15';
const request = (extra = '', method = 'GET') =>
  new Request('https://board.example/api/week?date=' + date + extra, { method });
function fixture(t) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const schema = readFileSync(new URL('../schema.sql', import.meta.url), 'utf8');
  db.exec(schema.match(/CREATE TABLE IF NOT EXISTS vote_scope_states\([^;]+;/)[0]);
  const add = db.prepare('INSERT INTO vote_scope_states VALUES (?,?,?,?,?,?)');
  for (const [value, id, day] of [
    [1, 'a', '2026-10-14'], [1, 'a', date], [2, 'b', date], [-1, 'c', date], [0, 'd', date],
  ]) add.run(scope, 'sps', 'chicken tenders', day, 'private-' + id, value);
  add.run(scope, 'sps', "chef's choice", date, 'private-e', -1);
  add.run(scope, 'sps', 'hidden dish', date, 'private-a', 1);
  add.run(scope, 'sps', 'ham', date, 'private-a', 1);
  add.run(scope, 'loomis', 'chicken tenders', date, 'private-b', 1);
  add.run('guild:999999999999999999', 'sps', 'chicken tenders', date, 'private-b', 1);
  add.run('user:' + guild, 'sps', 'chicken tenders', date, 'private-b', 1);
  const queries = [];
  const binding = { prepare(sql) {
    queries.push(sql);
    return { bind: (...values) => ({ all: async () => ({ results: db.prepare(sql).all(...values) }) }) };
  } };
  const week = { start:'2026-12-13', days:[{
    date,
    lunch:{state:'menu', entree:['Ｃhicken  Tenders', "Chef's Choice", 'New entrée'], sides:['Ham']},
    dinner:{state:'menu', entree:['Chicken Tenders']},
    deli:{state:'menu', items:['Ham']},
  }] };
  return { week, db, queries, env:{ RATINGS_DB:binding, PUBLIC_RATINGS_GUILD_ID:guild } };
}

test('Only Coit entrée totals in one SPS guild match Discord, including repeats and withdrawals', async t => {
  const { week, env, queries, db } = fixture(t);
  db.exec('PRAGMA query_only=ON');
  await addPastRatings(week, env);
  const day = week.days[0];
  assert.equal(queries.length, 1);
  assert.match(queries[0], /^SELECT/);
  assert.doesNotMatch(queries[0], /user_id|clicked_at|serving_date|SELECT \*/i);
  assert.deepEqual(day.lunch.ratings, [
    {up:2, fine:1, down:1}, {up:0, fine:0, down:1}, {up:0, fine:0, down:0},
  ]);
  assert.deepEqual(day.dinner.ratings, [day.lunch.ratings[0]]);
  assert.ok(!('ratings' in day.deli));
  for (const [i, name] of day.lunch.entree.entries()) {
    const discord = await totals({ DB:env.RATINGS_DB, VOTE_SCOPE:scope, SCHOOL_ID:'sps' }, name);
    assert.deepEqual(day.lunch.ratings[i], discord);
  }
  assert.equal(summary(day.lunch.ratings[0]), '👍 2 · 🤔 1 · 👎 1 · 63% rating');
  assert.doesNotMatch(JSON.stringify(week), /scope|guild|private-|hidden dish|user_id|serving_date|clicked_at|2026-10-14/);
});

test('The menu cache contains no ratings. The public URL cannot change the scope or request another dish', async t => {
  const { week, env, db, queries } = fixture(t);
  const now = new Date(date + 'T18:00:00Z');
  const cache = { match: async () => Response.json(week) };
  const run = req => handleRequest(req, null, { now, cache, env });
  const first = await run(request('&guild_id=999999999999999999&school=loomis&dish=hidden+dish&scope=user:123'));
  assert.equal(first.headers.get('Cache-Control'), 'no-store');
  const body = await first.json();
  assert.deepEqual(body.days[0].lunch.ratings[0], {up:2, fine:1, down:1});
  assert.doesNotMatch(JSON.stringify(body), /guild|user:|hidden dish|private-|123456789/);
  assert.equal(week.days[0].lunch.ratings, undefined);
  // Simulate a withdrawal in the bot between two page views of a cached week.
  db.prepare("UPDATE vote_scope_states SET value=0 WHERE scope_id=? AND school='sps' AND value=1 AND serving_date=?").run(scope, date);
  const fresh = await (await run(request())).json();
  assert.equal(fresh.days[0].lunch.ratings[0].up, 1);
  for (const method of ['DELETE','PUT','POST','PATCH']) assert.equal((await run(request('', method))).status, 405);
  assert.equal((await run(new Request('https://board.example/api/vote'))).status, 404);
  assert.equal((await run(request('', 'HEAD'))).body, null);
  assert.equal(queries.length, 2);
});

test('No configured guild, invalid scope, empty week and D1 failures leave the menu intact', async t => {
  const { week, env, queries } = fixture(t);
  const original = structuredClone(week);
  for (const guild of [undefined, '', 'user:123', 'guild:123', '123', '1 OR 1=1', 123456789012345678]) {
    await addPastRatings(week, { ...env, PUBLIC_RATINGS_GUILD_ID:guild });
  }
  await addPastRatings(week, {});
  await addPastRatings({days:[{lunch:{state:'brunch'},dinner:{state:'unpublished'}}]}, env);
  assert.equal(queries.length, 0);
  const warn = t.mock.method(console, 'warn', () => {});
  await addPastRatings(week, { ...env, RATINGS_DB:{prepare(){throw new Error('private error');}} });
  assert.equal(warn.mock.callCount(), 1);
  assert.doesNotMatch(JSON.stringify(warn.mock.calls[0].arguments), /private error/);
  assert.deepEqual(week, original);
});
