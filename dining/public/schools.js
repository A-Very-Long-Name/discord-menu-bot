import { weekStart, zone } from './dates.js';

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
