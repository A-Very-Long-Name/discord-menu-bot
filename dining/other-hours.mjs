import { weekday } from './public/dates.js';
import { operatingHours } from './hours.mjs';

const interval = (start, end, regular = true) => ({ start, ...(end == null ? {} : { end }), ...(regular ? { fallback: true } : {}) });
const midday = (lunch, dinner, brunch) => ({ lunch, dinner, brunch });
const inDates = (date, start, end) => date >= start && date <= end;

// Regular schedules, linked in the dining README. No live serving indicator is
// inferred from a timetable. Lower-confidence building hours are a separate row.
export function regularHours(id, date, venues) {
  const d = weekday(date);
  if (id === 'loomis') {
    return midday(d > 0 && d < 6 ? interval(660, 840) : null, interval(1020, 1155),
      d === 0 || d === 6 ? interval(660, 810) : null);
  }
  if (id === 'lawrenceville') {
    return midday(d ? interval(d === 6 ? 690 : 705, 795) : null, interval(1050, d === 6 || !d ? 1125 : 1110),
      !d ? interval(660, 780) : null);
  }
  if (id === 'deerfield') {
    // Deerfield publishes different walk-through and sit-down times by term.
    const winter = inDates(date, '2026-12-01', '2026-12-16') || inDates(date, '2027-01-04', '2027-03-04');
    const shoulder = inDates(date, '2026-09-02', '2026-11-19') || inDates(date, '2027-03-22', '2027-05-30');
    if (!winter && !shoulder) return {};
    const lunch = !d ? null : d === 6 ? interval(690, 780) : d === 3 ? interval(690, 810) : interval(760, 795);
    const dinner = !d ? interval(1080) : winter ? interval(1050, [3, 6].includes(d) ? 1125 : 1155)
      : [2, 4].includes(d) ? interval(1095) : interval(1050, 1125);
    return midday(lunch, dinner, !d ? interval(630, 735) : null);
  }
  if (['groton', 'cate'].includes(id)) {
    const slug = id === 'groton' ? 'groton-school' : 'cate-school-high-school';
    const venue = venues?.find(v => v?.slug === slug);
    const hall = operatingHours(venue, date);
    const result = hall ? { hall } : {};
    const periods = venue?.operating_days_by_menu_type;
    if (hall?.closed || !Array.isArray(periods)) return result;
    let hasBrunch = false;
    for (const period of periods) {
      const meal = String(period?.menu_type_name ?? '').trim().toLowerCase();
      if (!['lunch', 'brunch', 'dinner'].includes(meal)) continue;
      if (meal === 'brunch') hasBrunch = true;
      const time = operatingHours(period, date);
      if (time?.start != null) result[meal] = { ...time, fallback: true };
    }
    // Cate labels weekend brunch inside the Lunch feed. Its hours use the
    // same slot. Only a dated brunch announcement changes the menu label.
    if (id === 'cate' && (d === 0 || d === 6) && !hasBrunch && result.lunch) {
      result.brunch = result.lunch;
    }
    return result;
  }
  return {};
}

// Only use explicit local event times, never an all-day placeholder.
export function eventHours(events, date) {
  const result = {};
  for (const e of events) {
    const match = /^(lunch|dinner|brunch)\b/i.exec(e.title);
    if (!match || !String(e.start_date).startsWith(date + ' ')) continue;
    const key = match[1].toLowerCase();
    if (/closed|cancelled|canceled/i.test(e.title)) {
      result[key] ??= { closed: true };
      continue;
    }
    if (e.all_day || !String(e.end_date).startsWith(date + ' ')) continue;
    const start = parseClock(e.start_date.slice(11, 16));
    const end = parseClock(e.end_date.slice(11, 16));
    if (start != null && end != null && end > start) result[key] = interval(start, end, false);
  }
  return result;
}

function parseClock(value) {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value);
  return m ? +m[1] * 60 + +m[2] : null;
}

// MyDiningHub embeds the location's standard and date-specific schedules in
// the public page. Isolate that JSON array without executing page scripts.
export function locationSchedules(html) {
  const source = html.replaceAll('\\"', '"');
  const head = /"hoursOfOperation"\s*:\s*\{[^{}]{0,600}?"schedule"\s*:\s*\[/.exec(source);
  if (!head) return [];
  const start = head.index + head[0].length - 1;
  let depth = 0, quoted = false;
  for (let i = start; i < source.length && i < start + 128000; i++) {
    const c = source[i];
    if (quoted && c === '\\') { i++; continue; }
    if (c === '"') quoted = !quoted;
    if (quoted) continue;
    if (c === '[') depth++;
    if (c === ']' && --depth === 0) {
      try { return JSON.parse(source.slice(start, i + 1)); } catch { return []; }
    }
  }
  return [];
}

const days = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
export function locationHours(schedules, date) {
  const special = schedules.find(s => s.type === 'special' && inDates(date, s.start_date, s.end_date));
  const schedule = special || schedules.find(s => s.type === 'standard');
  const d = weekday(date), result = {};
  for (const row of schedule?.meal_periods ?? []) {
    const key = row.meal_period?.toLowerCase();
    if (!['lunch','brunch','dinner'].includes(key)) continue;
    for (const range of (row.opening_hours || '').split(';')) {
      const m = /^(\w{2})(?:-(\w{2}))?\s+(?:(off)|(\d\d:\d\d)-(\d\d:\d\d))$/.exec(range.trim());
      if (!m) continue;
      const a = days.indexOf(m[1]), b = days.indexOf(m[2] ?? m[1]);
      if (a < 0 || b < 0 || (d - a + 7) % 7 > (b - a + 7) % 7) continue;
      if (m[3]) { result[key] = { closed: true }; continue; }
      const start = parseClock(m[4]), end = parseClock(m[5]);
      if (start != null && end != null && end > start) result[key] = interval(start, end, !special);
    }
  }
  return result;
}
