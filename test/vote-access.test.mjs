import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {vote} from '../src/ratings.mjs';
import {changeVoteAccess} from '../src/vote-access.mjs';

test('blocking a member preserves old votes and only blocks new actions in this server', async () => {
 const db = new DatabaseSync(':memory:');
 try {
  db.exec(readFileSync(new URL('../schema.sql', import.meta.url), 'utf8'));
  const env = {
   DISCORD_APPLICATION_ID: 'app',
   DB: {prepare(sql) { return {bind(...args) { return {
    async first() { return db.prepare(sql).get(...args); },
    async all() { return {results: db.prepare(sql).all(...args)}; },
    async run() { return db.prepare(sql).run(...args); },
   }; }}; }},
  };
  const user = '123456789012345678';
  const dish = 'a'.repeat(64);
  db.prepare('INSERT INTO rating_dishes (id, name, school) VALUES (?, ?, ?)').run(dish, 'Chicken', 'sps');
  const customId = `rate:${dish}:2026-12-02:1`;
  const click = {
   guild_id: 'g',
   member: {user: {id: user}},
   message: {author: {id: 'app'}, components: [{components: [{custom_id: customId}]}]},
   data: {custom_id: customId},
  };
  const manage = {
   guild_id: 'g',
   authorizing_integration_owners: {'0': 'g'},
   member: {user: {id: 'manager'}, permissions: '32'},
   data: {options: [{name: 'user', value: user}, {name: 'action', value: 'block'}]},
  };
  assert.match(await vote(env, click), /^Rating saved/);
  assert.match(await changeVoteAccess(env, {...manage, member: {...manage.member, permissions: '0'}}), /required/);
  assert.match(await changeVoteAccess(env, {...manage, guild_id: undefined}), /server/);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM vote_blocks').get().n, 0);
  assert.match(await changeVoteAccess(env, manage), /blocked/);
  const existing = db.prepare("SELECT value FROM vote_scope_states WHERE scope_id='guild:g' AND user_id=?");
  const existingClick = db.prepare("SELECT clicked_at FROM vote_click_times WHERE scope_id='guild:g' AND user_id=?");
  const originalClickTime = existingClick.get(user).clicked_at;
  assert.match(await vote(env, click), /blocked/);
  assert.equal(existing.get(user).value, 1);
  assert.equal(existingClick.get(user).clicked_at, originalClickTime);
  assert.match(await vote(env, {...click, member: {user: {id: 'another'}}}), /^Rating saved/);
  assert.match(await vote(env, {...click, guild_id: 'other'}), /^Rating saved/);
  assert.match(await vote(env, {...click, guild_id: undefined, member: undefined, user: {id: user}}), /^Rating saved/);
  manage.data.options[1].value = 'restore';
  assert.match(await changeVoteAccess(env, manage), /restored/);
  assert.match(await vote(env, click), /^Rating removed/);
 } finally {
  db.close();
 }
});
