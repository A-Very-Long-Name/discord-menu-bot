import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {recordMenuQuery,recentlyQueried} from '../src/query-reminders.mjs';
import worker, {sendScheduled} from '../src/worker.mjs';
function database(){
 const db=new DatabaseSync(':memory:');db.exec(readFileSync(new URL('../schema.sql',import.meta.url),'utf8'));
 const statement=(sql,args=[])=>({
  async first(){return db.prepare(sql).get(...args)},
  async all(){return {results:db.prepare(sql).all(...args)}},
  async run(){return db.prepare(sql).run(...args)}
 });
 const DB={prepare(sql){return {...statement(sql),bind(...args){return statement(sql,args)}}}};
 return {db,env:{SCHOOL_ID:'sps',VOTE_SCOPE:'guild:g',DISCORD_CHANNEL_ID:'channel',BINDING:{dinner_min:900,lunch_min:420},MEAL_FORCE:'dinner',DB}};
}
const now=new Date('2026-11-08T20:00:00Z'),menu={school:'sps',date:'2026-11-08',meal:'dinner',available:true};
test('recent query suppresses reminder permanently across subsequent cron ticks without sending',async()=>{
 const {db,env}=database();await recordMenuQuery(env,{channel_id:'channel'},menu,now.getTime()-39*60000);
 const original=globalThis.fetch;globalThis.fetch=async()=>{throw Error('No network requests expected')};
 try{await sendScheduled(env,now);assert.equal(db.prepare('SELECT status FROM deliveries').get().status,'sent');await sendScheduled(env,new Date(now.getTime()+29*60000));assert.equal(db.prepare('SELECT COUNT(*) AS n FROM deliveries').get().n,1);}finally{globalThis.fetch=original;db.close();}
});
test('three-hour boundary, channel, scope, school, meal/date and availability stay independent',async()=>{
 const {db,env}=database(),due={date:menu.date,meal:'dinner',age:0};
 const save=(changes={},age=180)=>recordMenuQuery(env,{channel_id:'channel'},{...menu,...changes},now.getTime()-age*60000);
 await save({},181);assert.equal(await recentlyQueried(env,due,now),false);
 await save({},180);assert.equal(await recentlyQueried(env,due,now),true);
 for(const changes of [{DISCORD_CHANNEL_ID:'other'},{VOTE_SCOPE:'guild:other'},{SCHOOL_ID:'loomis'}])assert.equal(await recentlyQueried({...env,...changes},due,now),false);
 assert.equal(await recentlyQueried(env,{...due,meal:'lunch'},now),false);
 assert.equal(await recentlyQueried(env,{...due,date:'2026-11-09'},now),false);
 db.exec('DELETE FROM menu_queries');await save({available:false},1);assert.equal(await recentlyQueried(env,due,now),false);
 await save({},-1);assert.equal(await recentlyQueried(env,due,now),false);db.close();
});

const holiday={is_holiday:true,food:null,text:'Winter Vacation'};
const dayMenu=(date,...menu_items)=>Response.json({days:[{date,menu_items}]});
const section=text=>({text,is_section_title:true});
const dish=name=>({food:{name}});
function scheduledTest(t,fetchMenu) {
 const {db,env}=database();
 t.after(()=>db.close());
 const sent=[];
 t.mock.method(globalThis,'fetch',async(url,options)=>{
  if(fetchMenu && url.includes('flikisdining'))return fetchMenu(url);
  if(!url.startsWith('https://discord.com/'))throw Error('Unexpected network request');
  sent.push({url,body:JSON.parse(options.body)});
  return Response.json({id:String(sent.length)});
 });
 return {db,env,sent};
}

test('empty, unselected and unreachable menus stay silent through the last retry',async t=>{
 const {db,env,sent}=scheduledTest(t);
 const date='2026-12-18';
 for(const [key,source] of Object.entries({
  absent:()=>Response.json({days:[]}),
  empty:()=>dayMenu(date),
  filtered:()=>dayMenu(date,section('Vegetarian Entree'),dish('Tofu')),
  placeholder:()=>dayMenu(date,section('Entree'),dish('TBD')),
  offline:()=>{throw Error('Offline')},
 })){
  const target={...env,DISCORD_CHANNEL_ID:key,MENU_FETCHER:source};
  for(const minute of ['00','24','25','29'])
   await sendScheduled(target,new Date(`2026-12-18T20:${minute}:00Z`));
  assert.equal(sent.length,0,key);
  const row=db.prepare('SELECT status,message_id FROM deliveries WHERE delivery_key=?').get(`${key}:${date}:dinner`);
  assert.equal(row.status,'skipped',key);
  assert.equal(row.message_id,null);
 }
 assert.equal(db.prepare('SELECT COUNT(*) AS n FROM rating_dishes').get().n,0);
});

test('a menu posted at the end of the retry window still sends once',async t=>{
 const {env,sent}=scheduledTest(t);
 const date='2026-12-18';
 let ready=false;
 const target={...env,MENU_FETCHER:()=>ready
  ? dayMenu(date,section('Entree'),holiday,dish('Chicken'))
  : dayMenu(date,section('Soup'),dish('Chowder'))};
 await sendScheduled(target,new Date(date+'T20:00:00Z'));
 assert.equal(sent.length,0);
 ready=true;
 for(const minute of [25,29])await sendScheduled(target,new Date(`${date}T20:${minute}:00Z`));
 assert.equal(sent.length,1);
 assert.match(sent[0].body.embeds[0].description,/Chicken/);
 assert.doesNotMatch(sent[0].body.embeds[0].description,/Vacation/);
 assert.equal(sent[0].body.components.length,1);
});

test('explicit holidays and closed meals finish quietly without repeated lookups',async t=>{
 const {db,env,sent}=scheduledTest(t);
 const date='2026-12-18';
 for(const [school,source,utc] of [
  ['sps',()=>dayMenu(date,section('Entree'),holiday),20],
  ['cate',()=>dayMenu(date,{text:'Booth Dining Closed'}),23],
  ['peddie',()=>Response.json({events:[{start_date:date,title:'Dinner Closed'}]}),20],
 ]){
  const fetchMenu=t.mock.fn(source);
  for(const minute of ['00','01','25','29'])
   await sendScheduled({...env,SCHOOL_ID:school,MENU_FETCHER:fetchMenu},new Date(`${date}T${utc}:${minute}:00Z`));
  assert.equal(fetchMenu.mock.callCount(),1,school);
 }
 assert.equal(sent.length,0);
 assert.equal(db.prepare("SELECT COUNT(*) AS n FROM deliveries WHERE status='skipped'").get().n,3);
});

test('a real deli sandwich can still trigger lunch after waiting for an unpublished Coit menu',async t=>{
 const {env,sent}=scheduledTest(t);
 const target={...env,MEAL_FORCE:'lunch',MENU_FETCHER:url=>url.includes('grab-n-go')
  ? dayMenu('2027-01-08',dish('Turkey & Cheddar Sub')) : dayMenu('2027-01-08')};
 await sendScheduled(target,new Date('2027-01-08T12:00:00Z'));
 assert.equal(sent.length,0);
 for(const minute of [25,29])await sendScheduled(target,new Date(`2027-01-08T12:${minute}:00Z`));
 assert.equal(sent.length,1);
 assert.match(sent[0].body.embeds[0].description,/Turkey & Cheddar Sub/);
});

test('holiday suppression is per school and meal and automatically resumes in servers and DMs',async t=>{
 t.mock.timers.enable({apis:['Date'],now:new Date('2026-12-18T12:00:00Z')});
 const {db,env,sent}=scheduledTest(t,url=>{
  const date=new Date().toISOString().slice(0,10);
  if(url.includes('loomischaffee'))return dayMenu(date,section('Grill Main'),dish('Chicken'));
  if(url.includes('grab-n-go'))return dayMenu(date,holiday);
  if(date==='2026-12-18' && url.includes('/lunch/'))return dayMenu(date,holiday);
  return dayMenu(date,holiday,section('Sides'),dish('Roasted Potatoes'));
 });
 db.exec(`INSERT INTO school_bindings VALUES('user:u','sps','dm',420,900,1),('guild:g','sps','channel',420,900,1);
          INSERT INTO school_selections VALUES('guild:g','["sps","loomis"]')`);
 const tick=async iso=>{t.mock.timers.setTime(Date.parse(iso));await worker.scheduled({},env)};
 await tick('2026-12-18T12:00:00Z');
 await tick('2026-12-18T12:29:00Z');
 assert.equal(sent.length,1);
 assert.match(sent[0].body.embeds[0].title,/Loomis/);
 assert.match(sent[0].url,/channels\/channel\/messages$/);
 await tick('2026-12-18T20:00:00Z');
 await tick('2027-01-08T12:00:00Z');
 await tick('2027-01-08T12:01:00Z');
 assert.equal(sent.length,7);
 for(const channel of ['dm','channel']){
  const coit=sent.filter(m=>m.url.endsWith('/'+channel+'/messages')&&m.body.embeds[0].title.includes('Coit'));
  assert.deepEqual(coit.map(m=>m.body.embeds[0].title.split(' · ').slice(0,2)),[['Dinner','12/18'],['Lunch','01/08']]);
  assert.ok(coit.every(m=>m.body.embeds[0].description.includes('Roasted Potatoes')));
 }
 assert.equal(db.prepare('SELECT COUNT(*) AS n FROM school_bindings WHERE enabled=1').get().n,2);
});
