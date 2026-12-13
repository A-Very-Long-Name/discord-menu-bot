import test from 'node:test';
import assert from 'node:assert/strict';
import { notifyDining } from '../src/dining-updates.mjs';
import { connectRatings } from './ratings.mjs';
import { RatingFeed } from './public/live.js';

const guild = '123456789012345678';
const day = { lunch:{state:'menu',entree:['Test Tacos', 'Test  Tacos'], sides:['Rice']},
  dinner:{state:'menu',entree:['Soup Night']}, deli:{items:['Sandwich']} };

test('Only the approved guild and school notify the private room, without user or date fields', async () => {
  const calls = [];
  const env = { PUBLIC_RATINGS_GUILD_ID:guild, RATING_ROOM:{ getByName(name) {
    assert.equal(name,'sps');
    return {fetch:async (path, options) => { calls.push([path,options]); return new Response(null,{status:204}); }};
  } } };
  for (const [id,school] of [[null,'sps'],[undefined,'sps'],['other','sps'],[guild,'wra']]) {
    await notifyDining(env,id,school,'test tacos');
  }
  await notifyDining({},guild,'sps','test tacos');
  assert.equal(calls.length,0);
  await notifyDining(env,guild,'sps','test tacos');
  assert.equal(calls.length,1);
  const [path, options] = calls[0];
  assert.equal(path,'https://ratings.internal/changed');
  assert.equal(options.method,'POST');
  assert.deepEqual(JSON.parse(options.body),{guild,school:'sps',dish:'test tacos'});
  const watch = await connectRatings(env,day);
  assert.equal(watch.status,204);
  assert.deepEqual(JSON.parse(new URL(calls[1][0]).searchParams.get('items')),['test tacos','soup night']);
  assert.equal(connectRatings(env,{lunch:{state:'closed'},dinner:{state:'unpublished'}}).status,404);
  assert.equal(connectRatings(env,{...day,lunch:{state:'menu',entree:['x'.repeat(1900)]}}).status,404);
  assert.equal(calls.length,2);
});

test('A rating delivery failure stays independent of the Discord response',async t => {
  const warnings = t.mock.method(console,'warn',()=>{});
  await notifyDining({PUBLIC_RATINGS_GUILD_ID:guild, RATING_ROOM:{getByName(){throw new Error('offline');}}},
    guild,'sps','test tacos');
  assert.equal(warnings.mock.callCount(),1);
  assert.deepEqual(warnings.mock.calls[0].arguments,['Dining board update unavailable']);
});

test('Browser refreshes after reconnect and ignores old feeds when dates or schools change',t => {
  const sockets = [], seen = [];
  class Socket {
    static OPEN = 1;
    constructor(url) {
      this.url = url;
      this.readyState = 1;
      sockets.push(this);
    }
    send(data) { this.sent = data; }
    close() { this.closed = true; this.onclose?.(); }
    emit(data) { this.onmessage({data:JSON.stringify(data)}); }
  }
  const previous = {WebSocket:globalThis.WebSocket, location:globalThis.location};
  t.after(() => Object.assign(globalThis,previous));
  globalThis.WebSocket = Socket;
  globalThis.location = new URL('https://dining.example');
  t.mock.timers.enable({apis:['setTimeout','setInterval']});
  const feed = new RatingFeed((date,rows)=>seen.push([date,rows]));
  const date = '2026-12-15', other = '2026-12-16';
  const ratings = [{dish:'test tacos',up:1,fine:2,down:0}];
  feed.watch(date,'Test Tacos');
  feed.watch(date,'Test Tacos');
  assert.equal(sockets.length,1);
  const first = sockets[0];
  assert.equal(first.url.href,'wss://dining.example/api/ratings/live?school=sps&date='+date);
  first.onopen();
  first.emit({ratings});
  first.emit({ratings:[{...ratings[0],up:-2}]});
  assert.deepEqual(seen,[[date,ratings]]);
  t.mock.timers.tick(45000);
  assert.equal(first.sent,'ping');
  first.onmessage({data:'pong'});
  t.mock.timers.tick(13000);
  assert.ok(!first.closed);
  first.close();
  t.mock.timers.tick(1500);
  assert.equal(sockets.length,2);
  sockets[1].emit({ratings});
  assert.equal(seen.length,2);
  feed.watch(other,'New Dish');
  assert.ok(sockets[1].closed);
  sockets[1].emit({ratings});
  assert.equal(seen.length,2);
  sockets[2].emit({ratings});
  assert.deepEqual(seen.at(-1),[other,ratings]);
  feed.stop();
  sockets[2].emit({ratings});
  t.mock.timers.tick(120000);
  assert.equal(sockets.length,3);
  assert.equal(seen.length,3);
});
