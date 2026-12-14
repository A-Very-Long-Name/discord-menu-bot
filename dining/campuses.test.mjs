import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { strToU8, zipSync } from 'fflate';
import { schoolIds } from '../src/dashboard.mjs';
import { school } from '../src/schools.mjs';
import { campuses, campusById, hoursPanel, initialCampus, periodStart } from './public/schools.js';
import { campusTime, defaultDay, isServing } from './public/dates.js';
import { eventHours, locationHours, locationSchedules, regularHours } from './other-hours.mjs';
import { campusMenus } from './menus.mjs';
import { handleRequest } from './worker.mjs';

const date = '2026-10-06';
const now = new Date(date + 'T15:00:00Z');
const origin = 'https://board.example';
const request = (path, init) => new Request(origin + path, init);
const fixture = name => readFileSync(new URL('../test/providers/' + name, import.meta.url));
const slides = zipSync(Object.fromEntries(JSON.parse(fixture('wra-slides.json')).map((xml, i) =>
  ['ppt/slides/slide' + (i+1) + '.xml', strToU8(xml)])));

function source(id) {
  return async path => {
    const url = new URL(path);
    if (url.pathname.endsWith('/schools/')) return Response.json([]);
    if (url.hostname.endsWith('mydininghub.com')) return new Response('');
    if (id === 'wra') return new Response(slides);
    if (id === 'peddie') return new Response(fixture('peddie.json'));
    if (id === 'deerfield' || id === 'lawrenceville') return new Response(fixture(id + '.html'));
    if (id === 'loomis') return new Response(fixture('../loomis-lunch.json'));
    const variables = JSON.parse(url.searchParams.get('variables'));
    const meal = url.pathname.includes('/lunch/') || variables?.mealPeriod === 25 ? 'lunch' : 'dinner';
    return new Response(fixture(id + '-' + meal + (variables ? '-' + date : '') + '.json'));
  };
}

test('The browser picker tracks the bot registry, with deterministic bookmarks and local dates', () => {
  assert.deepEqual(campuses.map(c => c.id), schoolIds);
  for (const {id, name, hall, zone} of campuses) {
    assert.equal(name, school(id).name);
    assert.equal(hall, school(id).hall);
    assert.equal(zone, school(id).zone);
  }
  assert.equal(initialCampus('groton','taft').id, 'groton');
  assert.equal(initialCampus(null,'taft').id, 'taft');
  assert.equal(initialCampus('__proto__','unknown').id, 'sps');
  const late = new Date('2026-10-07T01:00:00Z');
  assert.equal(defaultDay(campusTime(late, campusById('cate').zone)), date);
  assert.equal(defaultDay(campusTime(late, campusById('sps').zone)), '2026-10-07');
  assert.equal(periodStart(campusById('sps'),date),'2026-10-04');
  assert.equal(periodStart(campusById('wra'),'2026-10-11'),'2026-10-05');
  assert.equal(periodStart(campusById('taft'),date),date);
});

const examples = [
  ['cate', 'Pork Taco Meat', 'Chicken Cheddar Quesadilla'],
  ['deerfield', 'Caprese Chicken Breast', 'Panko-crusted Chicken Breast'],
  ['groton', 'Beef Taco Bar w/ Soft Flour Tortillas', 'BBQ Beef Brisket'],
  ['lawrenceville', 'Cuban Seared Chicken Breast w/ Mango Salsa', 'Blackened Roasted Catfish'],
  ['loomis', 'Tandoori Chicken Thigh', 'Tandoori Chicken Thigh'],
  ['peddie', null, 'Fried Flounder'],
  ['andover', 'Beef Taco', 'Grilled Italian Sausage'],
  ['taft', 'Hoisin-Mango Pork Ribs', 'Beef Tri-Tip Chimichurri'],
  ['wra', null, 'BBQ Tacos'],
];
for (const [id, lunch, dinner] of examples) {
  test(id + ' serves its own menu and never opens the SPS database or rating feed', async () => {
    let reads = 0;
    const env = { get RATINGS_DB() { reads++; }, get RATING_ROOM() { reads++; } };
    const opts = { fetcher: source(id), now, env };
    const query = '?school=' + id + '&date=' + date + '&scope_id=guild:123&dish=other';
    const response = await handleRequest(request('/api/menu' + query), null, opts);
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.school, id);
    assert.equal(body.incomplete, false);
    const day = body.days.find(d => d.date === date);
    if (lunch) assert.ok(day.lunch.entree.includes(lunch));
    if (id === 'peddie') assert.equal(day.lunch.state, 'closed');
    if (id === 'wra') assert.equal(body.days.at(-1).lunch.state, 'brunch');
    if (id === 'loomis') {
      assert.equal(day.lunch.entree.length, 1);
      assert.ok(day.lunch.sides.length > 0);
    }
    assert.ok(day.dinner.entree.includes(dinner));
    assert.doesNotMatch(JSON.stringify(body), /"deli"|"ratings"|"live"|sps\.flikisdining|guild:|user_id|scope_id/);
    const stream = await handleRequest(request('/api/ratings/live' + query), null, opts);
    assert.equal(stream.status, 404);
    assert.equal(reads, 0);
  });
}

test('Period cache separates schools, shares a week, and never caches a failed meal', async () => {
  const keys = new Map();
  const cache = {
    match: async key => keys.get(key.url)?.clone(),
    put: async (key, response) => { keys.set(key.url, response); },
  };
  const ctx = {waitUntil() {}};
  const run = async (id, day, fetcher) => (await handleRequest(
    request('/api/menu?school='+id+'&date='+day), ctx, {now, cache, fetcher})).json();
  await run('cate', date, source('cate'));
  const same = await run('cate','2026-10-07', async () => { throw new Error('Unexpected fetch'); });
  assert.equal(same.incomplete, false);
  await run('groton', date, source('groton'));
  const broken = await run('loomis', date, async path => path.includes('/dinner/')
    ? new Response(null, {status:503}) : source('loomis')(path));
  assert.equal(broken.incomplete, true);
  const day = broken.days.find(d => d.date === date);
  assert.equal(day.lunch.state, 'menu');
  assert.equal(day.dinner.state, 'error');
  assert.equal(keys.size, 2);
  assert.deepEqual([...keys.keys()].map(k => new URL(k).searchParams.get('school')), ['cate', 'groton']);
});

test('Invalid schools, public writes and cross-origin live requests never reach the bindings', async () => {
  let called = 0;
  const opts = {now, fetcher() { called++; }, env: {
    PUBLIC_RATINGS_GUILD_ID:'123456789012345678', RATINGS_DB:{}, RATING_ROOM:{getByName() {called++;}},
  }};
  const code = async (path, init) => (await handleRequest(request(path, init), null, opts)).status;
  for (const id of ['constructor','__proto__','SPS','unknown','../sps']) {
    assert.equal(await code('/api/menu?school=' + id),400);
  }
  assert.equal(await code('/api/menu?school=sps&date=2026-02-30'),400);
  assert.equal(await code('/api/ratings/live'),426);
  assert.equal(await code('/api/ratings/live',{ headers:{Upgrade:'websocket',Origin:'https://other.example'} }),403);
  assert.equal(await code('/api/ratings/live',{ method:'POST' }),405);
  assert.equal(await code('/changed',{ method:'POST' }),404);
  assert.equal(called,0);
});

test('An old WRA deck never fills in a missing week or borrows dinner from Monday', async () => {
  const data = await campusMenus(campusById('wra'), '2026-10-12', source('wra'));
  assert.equal(data.start,'2026-10-12');
  assert.ok(data.days.every(d => d.lunch.state === 'unpublished' && d.dinner.state === 'unpublished'));
});

test('FLIK closes a meal explicitly, keeps venue hours separate and excludes other stations', async () => {
  const fetcher = async url => url.endsWith('schools/')
    ? Response.json([{slug:'groton-school',tue_start:'07:00:00',tue_end:'19:00:00'}])
    : Response.json({days:[{date,menu_items:[{food:{name:'No Dinner Service'}}]}]});
  const data = await campusMenus(campusById('groton'),date,fetcher);
  const day = data.days.find(d => d.date === date);
  assert.equal(day.dinner.state,'closed');
  assert.equal(day.hours.dinner,undefined);
  assert.deepEqual(day.hours.hall,{start:420,end:1140});
  const alt = await campusMenus(campusById('loomis'),date,async () => Response.json({days:[
    {date,menu_items:[{is_section_title:true,text:'Pizza'},{food:{name:'Cheese Pizza'}}]},
  ]}));
  assert.equal(alt.days.find(d => d.date === date).dinner.state,'other');
});

const cateVenue = {
  slug: 'cate-school-high-school', tue_start: '07:00:00', tue_end: '21:00:00',
  operating_days_by_menu_type: [
    {menu_type_name:'Snack', tue_start:'10:00:00', tue_end:'11:00:00'},
    {menu_type_name:'Lunch', tue_start:'11:30:00', tue_end:'13:30:00',
      sun_start:'10:30:00', sun_end:'12:30:00', sat_start:'10:30:00', sat_end:'12:30:00'},
    {menu_type_name:'Dinner', tue_start:'17:00:00', tue_end:'19:00:00'},
  ],
};

test('Cate uses FLIK meal periods in local time, separate from building and snack hours', async () => {
  const cate = campusById('cate');
  const data = await campusMenus(cate,date, url => url.endsWith('/schools/')
    ? Response.json([cateVenue]) : source('cate')(url));
  const day = data.days.find(d => d.date === date);
  assert.deepEqual(day.hours.hall, {start:420,end:1260});
  assert.deepEqual(day.hours.lunch, {start:690,end:810,fallback:true});
  assert.deepEqual(day.hours.dinner, {start:1020,end:1140,fallback:true});
  assert.equal(hoursPanel(cate,day).kind, 'meals');
  assert.equal(isServing({date,minute:720},date,day.hours.lunch,day.lunch), false);
  assert.deepEqual(regularHours('groton',date,[cateVenue]), {});
});

test('Cate applies the weekend lunch window to announced brunch only and prefers dedicated hours', async () => {
  const sun = '2026-10-04', sat = '2026-10-10';
  const data = await campusMenus(campusById('cate'),date, async url => url.endsWith('/schools/')
    ? Response.json([cateVenue])
    : Response.json({days:[{date:sun,menu_items:[{text:'*BRUNCH*'}]},{date:sat,menu_items:[]}]}));
  const sunday = data.days.find(d => d.date === sun);
  assert.equal(sunday.lunch.state,'brunch');
  assert.deepEqual(sunday.hours.lunch,{start:630,end:750,fallback:true});
  assert.equal(data.days.find(d => d.date === sat).lunch.state,'unpublished');
  const periods = [...cateVenue.operating_days_by_menu_type,
    {menu_type_name:'Brunch',sun_start:'10:00:00',sun_end:'12:00:00'}];
  const schedule = regularHours('cate',sun,[{...cateVenue,operating_days_by_menu_type:periods}]);
  assert.deepEqual(schedule.brunch,{start:600,end:720,fallback:true});
  assert.equal(schedule.lunch.start,630);
});

test('Missing or invalid FLIK meal windows leave only the building schedule', () => {
  assert.deepEqual(regularHours('cate',date,[{...cateVenue,tue_enabled:false}]), {hall:{closed:true}});
  for (const periods of [undefined, {}, [], [
    null, {menu_type_name:'Lunch',tue_enabled:false,tue_start:'11:00:00',tue_end:'13:00:00'},
    {menu_type_name:'Dinner',tue_start:'19:00:00',tue_end:'17:00:00'},
  ]]) {
    const venue = {...cateVenue,operating_days_by_menu_type:periods};
    assert.deepEqual(regularHours('cate',date,[venue]), {hall:{start:420,end:1260}});
  }
});

test('MyDiningHub specials override normal hours, including closed days and weekend brunch', () => {
  const schedule = [
    {type:'standard',meal_periods:[
      {meal_period:'Lunch',opening_hours:'Mo-Fr 11:00-13:00; Sa-Su off'},
      {meal_period:'Brunch',opening_hours:'Sa-Su 11:00-13:30'},
      {meal_period:'Dinner',opening_hours:'Fr-Th 17:00-19:15'},
    ]},
    {type:'special',start_date:date,end_date:date,meal_periods:[
      {meal_period:'Lunch',opening_hours:'Tu off'}, {meal_period:'Dinner',opening_hours:'Tu 18:00-19:00'},
    ]},
  ];
  const html = JSON.stringify({ hoursOfOperation:{schedule} }).replaceAll('"','\\"');
  const result = locationSchedules(html);
  assert.deepEqual(locationHours(result,date), {lunch:{closed:true},dinner:{start:1080,end:1140}});
  const sunday = locationHours(result,'2026-10-11');
  assert.deepEqual(sunday.lunch, {closed:true});
  assert.deepEqual(sunday.brunch, {start:660,end:810,fallback:true});
  assert.equal(sunday.dinner.end,1155);
  assert.deepEqual(locationSchedules('No schedule'),[]);
});

test('Timetables and building hours cannot assert live meal service', () => {
  const regular = regularHours('loomis',date);
  assert.equal(isServing({date,minute:720},date,regular.lunch,{state:'menu'}),false);
  assert.deepEqual(regularHours('deerfield','2026-12-13').dinner,{start:1080,fallback:true});
  assert.deepEqual(regularHours('deerfield','2026-12-27'),{});
  const times = eventHours([
    {title:'Lunch',start_date:date+' 00:00:00',end_date:date+' 23:59:59',all_day:true},
    {title:'Dinner',start_date:date+' 17:30:00',end_date:date+' 19:00:00'},
  ],date);
  assert.deepEqual(times,{dinner:{start:1050,end:1140}});
});
