// Full signed interaction → local D1 → cross-Worker Durable Object → WebSocket.
// No Discord credentials, real votes, or external network calls are used.
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { Miniflare, Response, convertV4MiniflareOptions } from 'miniflare';

const local = path => new URL(path, import.meta.url);
const code = async file => (await build({
  entryPoints: [fileURLToPath(local(file))], bundle: true, format: 'esm', write: false, target: 'es2022',
})).outputFiles[0].text;
const guild = '123456789012345678';
const app = 'demo-bot';
const origin = 'https://dining.example';
const date = new Date().toISOString().slice(0, 10);
const hash = 'a'.repeat(64);
const dish = 'Test Tacos';
const binding = { className: 'RatingRoom', useSQLite: true };

function message(ws) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('No rating update received')), 4500);
    ws.addEventListener('message', e => {
      clearTimeout(timeout);
      resolve(e.data === 'pong' ? 'pong' : JSON.parse(e.data));
    }, { once: true });
  });
}

test('committed votes, changes and withdrawals reach open boards, with no public write route', {timeout: 30000}, async t => {
  const pair = await crypto.subtle.generateKey('Ed25519', true, ['sign','verify']);
  const publicKey = Buffer.from(await crypto.subtle.exportKey('raw', pair.publicKey)).toString('hex');
  const bindings = { PUBLIC_RATINGS_GUILD_ID:guild };
  let menuRequests = 0;
  const patches = [];
  const mf = new Miniflare(convertV4MiniflareOptions({
    host: '127.0.0.1',
    workers: [
      { name:'dining', modules:true, script:await code('./worker.mjs'), compatibilityDate:'2026-09-09',
        d1Databases:{RATINGS_DB:'test-db'}, bindings, durableObjects:{RATING_ROOM:binding},
        outboundService: async req => {
          menuRequests++;
          const url = new URL(req.url);
          assert.equal(url.hostname, 'sps.api.flikisdining.com');
          if (url.pathname.endsWith('schools/')) return Response.json([{slug:'grab-n-go-deli-bar',
            ...Object.fromEntries(['mon','tue','wed','thu','fri'].map(day=>[day+'_enabled',false]))}]);
          if (url.pathname.includes('/messages/')) return Response.json([{type:'message_box',
            content:{headline:'Hours of Operation',body:'11 AM - 1 PM'}}]);
          const lunch = url.pathname.includes('/lunch/');
          return Response.json({days:[{date,menu_items:[
            {text:'Entrée',is_section_title:true}, {food:{name:lunch ? dish : 'Soup Night'}},
          ]}]});
        } },
      { name:'bot', modules:true, script:await code('../src/worker.mjs'), compatibilityDate:'2026-09-09',
        d1Databases:{DB:'test-db'}, bindings:{...bindings,DISCORD_APPLICATION_ID:app,DISCORD_PUBLIC_KEY:publicKey},
        durableObjects:{RATING_ROOM:{...binding,scriptName:'dining'}},
        outboundService: async req => {
          assert.equal(req.method,'PATCH');
          assert.equal(new URL(req.url).hostname, 'discord.com');
          patches.push(await req.json());
          return Response.json({});
        } },
    ],
  }));
  t.after(async () => { await mf.dispose(); });
  await mf.ready;
  const db = await mf.getD1Database('DB','bot');
  for (const statement of readFileSync(local('../schema.sql'),'utf8').split(';').filter(s=>s.trim())) {
    await db.prepare(statement).run();
  }
  await db.prepare("INSERT INTO rating_dishes(id,name,school) VALUES(?,?,'sps')").bind(hash, dish).run();
  const bot = await mf.getWorker('bot');
  const click = async (value, guildId = guild) => {
    const stamp = String(Math.trunc(Date.now()/1000));
    const id = 'rate:' + hash + ':' + date + ':' + value;
    const payload = {type:3,application_id:app,token:'local-interaction',guild_id:guildId,
      member:{user:{id:'test-voter'}},data:{custom_id:id},
      message:{author:{id:app},embeds:[{fields:[{name:dish,value:'No ratings yet'}]}],
        components:[{components:[1,2,-1].map(n=>({custom_id:'rate:'+hash+':'+date+':'+n,label:'Test'}))}]}};
    const body = JSON.stringify(payload);
    const sig = await crypto.subtle.sign('Ed25519',pair.privateKey,new TextEncoder().encode(stamp + body));
    const res = await bot.fetch('https://bot.example/interactions',{method:'POST',body,
      headers:{'x-signature-ed25519':Buffer.from(sig).toString('hex'),'x-signature-timestamp':stamp}});
    assert.deepEqual(await res.json(),{type:6});
  };
  const endpoint = origin + '/api/ratings/live?school=sps&date=' + date;
  const socket = async () => {
    const response = await mf.dispatchFetch(endpoint, {headers:{ Upgrade:'websocket', Origin:origin }});
    assert.equal(response.status,101);
    const ws = response.webSocket;
    const initial = message(ws);
    ws.accept();
    return {ws, data:await initial};
  };
  const page = await (await mf.dispatchFetch(origin+'/api/menu?school=sps&date='+date)).json();
  assert.ok(page.live);
  const a = await socket(), b = await socket();
  assert.equal(a.data.ratings.length,2);
  assert.deepEqual(a.data,b.data);
  const calls = menuRequests;
  const samples = [];
  const waitForPatch = async index => {
    const until = Date.now() + 3000;
    while (!patches[index] && Date.now() < until) await new Promise(resolve => setTimeout(resolve,10));
    assert.ok(patches[index], 'Discord message was not updated');
    return patches[index].embeds[0].fields[0].value;
  };
  for (const [choice, up, fine, down, rating] of [[1,1,0,0,100],[2,0,1,0,50],[-1,0,0,1,0],[-1,0,0,0,null]]) {
    const all = Promise.all([message(a.ws),message(b.ws)]);
    const start = performance.now();
    await click(choice);
    for (const data of await all) {
      assert.deepEqual(data,{ratings:[{dish:'test tacos',up,fine,down}]});
    }
    samples.push(Math.round(performance.now()-start));
    const value = await waitForPatch(samples.length - 1);
    assert.equal(value, rating === null ? 'No ratings yet' : `👍 ${up} · 🤔 ${fine} · 👎 ${down} · ${rating}% rating`);
  }
  assert.equal(menuRequests,calls);
  const pong = message(a.ws);
  a.ws.send('ping');
  assert.equal(await pong,'pong');
  // A separate server can rate the same dish without affecting either public client.
  const foreignUpdates = [];
  const record = e => foreignUpdates.push(e.data);
  a.ws.addEventListener('message', record);
  await click(1,'999999999999999999');
  await waitForPatch(4);
  a.ws.removeEventListener('message', record);
  assert.deepEqual(foreignUpdates, []);
  const verify = message(a.ws);
  await click(1);
  assert.deepEqual((await verify).ratings,[{dish:'test tacos',up:1,fine:0,down:0}]);
  const c = await socket();
  assert.equal(c.data.ratings.find(item=>item.dish==='test tacos').up,1);
  const denied = await mf.dispatchFetch(origin+'/changed',{method:'POST'});
  assert.equal(denied.status,404);
  const closed = new Promise(resolve => c.ws.addEventListener('close', resolve, {once:true}));
  c.ws.send(JSON.stringify({dish:'test tacos',up:123}));
  assert.equal((await closed).code,1008);
  const last = (await (await mf.dispatchFetch(origin+'/api/menu?school=sps&date='+date)).json())
    .days.find(day => day.date === date);
  assert.deepEqual(last.lunch.ratings,[{up:1,fine:0,down:0}]);
  for(const {ws} of [a,b]) ws.close(1000,'Test complete');
  t.diagnostic('Local vote to two sockets in ms: ' + samples.join(', '));
});
