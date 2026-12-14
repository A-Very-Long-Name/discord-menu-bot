import { weekday } from './public/dates.js';

const weekdays = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

// FLIK's "General Information" boxes carry meal times. They are distinct from
// the 7 AM–9 PM opening hours in Coit's building record.
const regular = {
  lunch: { start: 660, end: 780 },
  dinner: { start: 1020, end: 1155 },
  brunch: { start: 540, end: 780 },
};

function from12Hour(hour, minute, suffix) {
  const h = Number(hour), m = Number(minute || 0);
  if (h < 1 || h > 12 || m > 59) return null;
  return (h % 12 + (suffix.toLowerCase() === 'pm' ? 12 : 0)) * 60 + m;
}

export function mealHours(messages, meal, date) {
  const day = weekdays[weekday(date)];
  const fallback = { ...regular[meal], fallback: true };
  if (meal === 'lunch' && day === 'Wednesday') fallback.end = 795;
  const boxes = (messages ?? []).filter(m => m?.type === 'message_box' &&
    /^hours of operation$/i.test(String(m.content?.headline).trim()) && m.content.show_on_web_menus !== false &&
    (!m.start_date || m.start_date <= date) && (!m.end_date || m.end_date >= date));
  // Prefer a dated special schedule over the all-year message.
  const box = boxes.find(m => m.start_date || m.end_date) ?? boxes[0];
  const body = String(box?.content.body ?? '').replace(/<[^>]*>|&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
  if (/^closed\.?$/i.test(body)) return { closed: true };
  const range = /^(\d{1,2})(?::(\d\d))? *(am|pm) *[-–—] *(\d{1,2})(?::(\d\d))? *(am|pm)\b/i.exec(body);
  if (!range) return fallback;
  let start = from12Hour(...range.slice(1, 4));
  let end = from12Hour(...range.slice(4, 7));
  // The SPS lunch page currently says "11:00 PM - 1 PM". Campus-confirmed
  // typo. Correct that exact interval only so future updates still take effect.
  if (meal === 'lunch' && start === 1380 && end === 780) start = 660;
  const exception = /closing at (\d{1,2})(?::(\d\d))? *(am|pm) on (\w+)/i.exec(body);
  if (exception && exception[4].toLowerCase() === day.toLowerCase()) {
    end = from12Hour(...exception.slice(1, 4));
  }
  return start !== null && end !== null && end > start ? { start, end } : fallback;
}

function minutes(text) {
  const time = /^([01]\d|2[0-3]):([0-5]\d)(?::\d\d)?$/.exec(text);
  return time ? Number(time[1]) * 60 + Number(time[2]) : null;
}

// Grab ’n Go has no message box. Its venue is dedicated to weekday lunch.
export function deliHours(venues, date) {
  const day = weekdays[weekday(date)].slice(0, 3).toLowerCase();
  if (day === 'sat' || day === 'sun') return { closed: true };
  return venueHours(venues, 'grab-n-go-deli-bar', date) ?? { start: 660, end: 780, fallback: true };
}

export function venueHours(venues, slug, date) {
  return operatingHours(venues?.find(v => v?.slug === slug), date);
}

export function operatingHours(venue, date) {
  const day = weekdays[weekday(date)].slice(0, 3).toLowerCase();
  if (venue?.[day + '_enabled'] === false) return { closed: true };
  if (venue?.[day + '_is_24_hours']) return null;
  const start = minutes(venue?.[day + '_start']);
  const end = minutes(venue?.[day + '_end']);
  return start !== null && end !== null && start < end ? { start, end } : null;
}
