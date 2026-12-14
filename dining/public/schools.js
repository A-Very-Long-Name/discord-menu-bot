import { weekday, weekStart, zone } from './dates.js';

// Public labels only. A test checks every name, hall and time zone against the
// bot registry. The data source and all private bindings stay on the Worker.
export const campuses = [
  { id: 'cate', name: 'Cate School', title: 'Cate', hall: 'Cate Dining Hall',
    station: 'Hot offerings', zone: 'America/Los_Angeles', period: 'week' },
  { id: 'deerfield', name: 'Deerfield Academy', title: 'Deerfield', compact: 'DA', hall: 'Deerfield Dining Hall',
    station: 'Dining hall menu' },
  { id: 'groton', name: 'Groton School', title: 'Groton', hall: 'Groton Dining Hall',
    station: 'Main meal', period: 'week' },
  { id: 'lawrenceville', name: 'The Lawrenceville School', title: 'Lawrenceville', compact: 'L’ville',
    hall: 'Lawrenceville Dining', station: 'Tsai Commons' },
  { id: 'loomis', name: 'The Loomis Chaffee School', title: 'Loomis', compact: 'LC', hall: 'Loomis Dining Hall',
    station: 'Grill Main', period: 'week' },
  { id: 'peddie', name: 'Peddie School', title: 'Peddie', hall: 'Peddie Dining', station: 'PFS menus' },
  { id: 'andover', name: 'Phillips Academy Andover', title: 'Andover', compact: 'PA', hall: 'Paresky Dining',
    station: '2nd Floor Home Zone' },
  { id: 'sps', name: "St. Paul's School", title: 'SPS', hall: 'Coit Dining Hall',
    station: 'Coit & Grab ’n Go', period: 'week' },
  { id: 'taft', name: 'The Taft School', title: 'Taft', hall: 'Horace Dutton Taft', station: 'Home Zone' },
  { id: 'wra', name: 'Western Reserve Academy', title: 'WRA', hall: 'Western Reserve Dining',
    station: 'Ellsworth Dining Hall', period: 'week', weekStartsOn: 1 },
].map(campus => ({ zone, weekStartsOn: 0, ...campus }));

export const campusById = id => campuses.find(item => item.id === id);
export const initialCampus = (link, saved) => campusById(link) ?? campusById(saved) ?? campusById('sps');
export const periodStart = (campus, date) =>
  campus.period === 'week' ? weekStart(date, campus.weekStartsOn) : date;

// Keep times with their source. A building window never implies meal service.
export function hoursPanel(campus, day) {
  if (campus.id === 'sps') return { kind: 'sps', title: 'Dining hours', slots: ['lunch', 'deli', 'dinner'] };
  const slots = ['lunch', 'dinner'];
  const venue = campus.name + ' · ' + campus.station;
  const url = day?.lunch.url || day?.dinner.url;
  if (!day || slots.some(key => day.hours[key])) {
    return { kind: 'meals', title: 'Dining hours', slots, venue, url };
  }
  if (day.hours.hall) {
    // Groton describes a typical full school day, without a serving window.
    const typicalLunch = campus.id === 'groton' && day.lunch.state === 'menu' &&
      !day.hours.hall.closed && [1, 2, 4, 5].includes(weekday(day.date));
    return { kind: 'building', title: 'Building hours', slots: ['hall'], venue, url,
      info: typicalLunch ? 'Lunch is usually around noon.' : 'Individual meal times are not posted.' };
  }
  if (slots.some(key => ['closed', 'notice'].includes(day[key].state))) {
    return { kind: 'meals', title: 'Dining hours', slots, venue, url };
  }
  return { kind: 'source', title: campus.name, slots: [], url,
    location: campus.id === 'wra' ? campus.station : campus.hall,
    info: slots.some(key => day[key].state === 'error') ? 'Meal times unavailable.' : 'Meal times are not posted.' };
}
