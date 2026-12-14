import test from 'node:test';
import assert from 'node:assert/strict';
import { campuses, campusById, hoursPanel } from './public/schools.js';
import { campusTime } from './public/dates.js';
import { solarTimes, themeClock } from './public/theme.js';

const sps = campusById('sps');
const cate = campusById('cate');
const meal = { state: 'menu', url: 'https://example.org/lunch' };
const day = { lunch: meal, dinner: { ...meal, url: 'https://example.org/dinner' }, hours: {} };
const lunch = { start: 660, end: 780, fallback: true };

test('SPS always keeps its three rows and independent deli card', () => {
  for (const value of [null, day, { ...day, hours: { lunch } }]) {
    assert.deepEqual(hoursPanel(sps, value), {
      kind: 'sps', title: 'Dining hours', slots: ['lunch','deli','dinner'],
    });
  }
});

test('The wide panel responds to a partial schedule, a closure and missing hours', () => {
  const taft = campusById('taft');
  const panel = hoursPanel(taft, { ...day, hours: { lunch } });
  assert.equal(panel.kind, 'meals');
  assert.equal(panel.venue, 'The Taft School · Home Zone');
  assert.deepEqual(panel.slots, ['lunch', 'dinner']);
  assert.equal(panel.url, meal.url);
  assert.equal(hoursPanel(taft, { ...day, lunch: { state: 'closed' } }).kind, 'meals');
  assert.equal(hoursPanel(taft, day).kind, 'source');
  assert.equal(hoursPanel(taft, null).url, undefined);
  const wra = hoursPanel(campusById('wra'), day);
  assert.deepEqual(wra.slots, []);
  assert.equal(wra.location, 'Ellsworth Dining Hall');
  assert.equal(wra.url, meal.url);
});

test('Venue access is never labelled as lunch or dinner service', () => {
  for (const id of ['cate', 'groton']) {
    const panel = hoursPanel(campusById(id), { ...day, hours: { hall: { start: 420, end: 1260 } } });
    assert.equal(panel.title, 'Building hours');
    assert.deepEqual(panel.slots, ['hall']);
    assert.match(panel.info, /meal times are not posted/);
  }
});

test('Groton gives context for full school days without claiming meal times or changing hall hours', () => {
  const groton = campusById('groton');
  const normal = { ...day, date: '2026-12-14', hours: { hall: { start: 420, end: 1140 } } };
  assert.match(hoursPanel(groton,normal).info, /usually around noon/);
  assert.deepEqual(hoursPanel(groton,normal).slots, ['hall']);
  for (const changed of [
    {date: '2026-12-16'}, {date: '2026-12-19'}, {date: '2026-12-20'},
    {lunch: {state: 'brunch'}}, {lunch: {state: 'unpublished'}}, {hours: {hall: {closed: true}}},
  ]) assert.doesNotMatch(hoursPanel(groton,{...normal,...changed}).info, /noon/);
});

test('Campus solar events stay on their local day, including DST, leap day and late UTC sunsets', () => {
  for (const campus of campuses) {
    for (const date of ['2026-01-01', '2026-03-08', '2026-06-21', '2026-11-01', '2026-12-31', '2028-02-29']) {
      const { sunrise, sunset } = solarTimes(campus.id, date);
      const dawn = campusTime(new Date(sunrise), campus.zone);
      const dusk = campusTime(new Date(sunset), campus.zone);
      assert.equal(dawn.date, date);
      assert.equal(dusk.date, date);
      assert.ok(dawn.minute > 4 * 60 && dawn.minute < 9 * 60);
      assert.ok(dusk.minute > 15 * 60 && dusk.minute < 22 * 60);
    }
  }
  const concord = solarTimes('sps','2026-12-13');
  assert.ok(Math.abs(concord.sunrise - Date.parse('2026-12-13T12:09Z')) < 120000);
  assert.ok(Math.abs(concord.sunset - Date.parse('2026-12-13T21:11Z')) < 120000);
  assert.ok(solarTimes('cate','2026-12-13').sunset > Date.parse('2026-12-14T00:00Z'));
});

test('Daylight starts at the selected campus sunrise and ends at sunset', () => {
  const theme = themeClock();
  const { sunrise, sunset } = solarTimes('sps','2026-12-13');
  assert.equal(theme(sps, sunrise - 1), 'dark');
  assert.equal(theme(sps, sunrise), 'light');
  assert.equal(theme(cate, sunrise), 'dark');
  assert.equal(theme(sps, sunset - 1), 'light');
  assert.equal(theme(sps, sunset), 'dark');
  assert.equal(theme(cate, sunset), 'light');
  // A suspended tab must recompute the next day's actual boundary on wake.
  const later = solarTimes('sps', '2026-12-18').sunset;
  assert.equal(theme(sps, later - 1), 'light');
  assert.equal(theme(sps, later), 'dark');
});

test('Manual theme is local to one school and expires at the next crossing, even across a reload', () => {
  const data = new Map();
  const storage = { getItem: k => data.get(k), setItem: (k,v) => data.set(k,v), removeItem: k => data.delete(k) };
  const theme = themeClock(storage);
  const { sunset } = solarTimes('sps','2026-12-13');
  const { sunrise } = solarTimes('sps','2026-12-14');
  assert.equal(theme(sps, sunset-1, true), 'dark');
  assert.equal(theme(cate, sunset-1), 'light');
  assert.equal(themeClock(storage)(sps, sunset-1), 'dark');
  assert.equal(theme(sps, sunset), 'dark');
  assert.equal(theme(sps, sunset+1, true), 'light');
  assert.equal(themeClock(storage)(sps, sunrise-1), 'light');
  assert.equal(theme(sps, sunrise), 'light');
  assert.equal(themeClock(storage)(sps, sunrise+15*3600000), 'dark');
  assert.equal(theme(sps, sunrise+1, true), 'dark');
  assert.equal(theme(sps, sunrise+2, true), 'light');
  assert.equal(data.size, 0);
});

test('Private browsing still permits an in-memory theme change until the next sunset', () => {
  const deny = () => { throw new Error('No storage'); };
  const theme = themeClock({getItem:deny,setItem:deny,removeItem:deny});
  const {sunset} = solarTimes('cate','2026-12-13');
  assert.equal(theme(cate, sunset-3, true), 'dark');
  assert.equal(theme(cate, sunset-2), 'dark');
  assert.equal(theme(cate, sunset-1, true), 'light');
  assert.equal(theme(cate, sunset), 'dark');
});
