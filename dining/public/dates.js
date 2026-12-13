// A menu date is a school-local calendar day. Do date math in UTC so DST
// transitions and a visitor's own time zone cannot change the selected day.
export const zone = 'America/New_York';
const clocks = new Map();
export function campusTime(now = new Date(), timeZone = zone) {
  if (!clocks.has(timeZone)) clocks.set(timeZone, new Intl.DateTimeFormat('en-US', {
    timeZone, hourCycle: 'h23', hour: '2-digit', minute: '2-digit',
    year: 'numeric', month: '2-digit', day: '2-digit',
  }));
  const p = Object.fromEntries(clocks.get(timeZone).formatToParts(now).map(({type, value}) => [type, value]));
  return { date: p.year + '-' + p.month + '-' + p.day, minute: Number(p.hour) * 60 + Number(p.minute) };
}

export function addDays(date, amount) {
  const d = new Date(date + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + amount);
  return d.toISOString().slice(0, 10);
}
export const weekday = date => new Date(date + 'T12:00:00Z').getUTCDay();
export const weekStart = (date, first = 0) => addDays(date, -((weekday(date) - first + 7) % 7));

// Keep the two cards on the same date. As on /food, move past dinner at 8 PM.
export const defaultDay = clock => clock.minute < 20 * 60 ? clock.date : addDays(clock.date, 1);

export function isServing(clock, date, hours, entry) {
  return clock.date === date && !hours.closed && clock.minute >= hours.start && clock.minute < hours.end &&
    !hours.fallback && !entry.saved && ['menu', 'brunch'].includes(entry.state) && !entry.regular;
}

export function clockLabel(minutes) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return (h % 12 || 12) + ':' + String(m).padStart(2, '0') + (h % 24 < 12 ? ' AM' : ' PM');
}
