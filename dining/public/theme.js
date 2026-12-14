import { addDays, campusTime } from './dates.js';

// Approximate campus latitude and east-positive longitude. SPS uses the same
// Concord reference point as the weather board. No visitor location is needed.
const locations = {
  cate: [34.405, -119.477], deerfield: [42.546, -72.605], groton: [42.593, -71.584],
  lawrenceville: [40.295, -74.729], loomis: [41.842, -72.640], peddie: [40.264, -74.522],
  andover: [42.647, -71.131], sps: [43.24, -71.55], taft: [41.604, -73.125], wra: [41.247, -81.435],
};

// NOAA solar equations, https://gml.noaa.gov/grad/solcalc/solareqns.PDF
// Use the calendar date at school and keep UTC minutes beyond 24:00 for
// western sunsets. The browser's time zone and a pinned menu date are irrelevant.
export function solarTimes(id, date) {
  const [latitude, longitude] = locations[id];
  const midnight = Date.parse(date + 'T00:00:00Z');
  const year = new Date(midnight).getUTCFullYear();
  const first = Date.UTC(year, 0, 1);
  const length = Date.UTC(year + 1, 0, 1) - first;
  const rad = Math.PI / 180;
  const lat = latitude * rad;
  const { sin, cos, tan, acos } = Math;

  function event(direction) {
    let minute = 720 - 4 * longitude + direction * 360;
    // Refine the declination at the estimated crossing rather than at noon.
    for (let i = 0; i < 2; i++) {
      const g = 2 * Math.PI * (midnight - first + (minute - 720) * 60000) / length;
      const correction = 229.18 * (0.000075 + 0.001868 * cos(g) - 0.032077 * sin(g)
        - 0.014615 * cos(2*g) - 0.040849 * sin(2*g));
      const dec = 0.006918 - 0.399912 * cos(g) + 0.070257 * sin(g) - 0.006758 * cos(2*g)
        + 0.000907 * sin(2*g) - 0.002697 * cos(3*g) + 0.00148 * sin(3*g);
      const angle = acos(cos(90.833 * rad) / (cos(lat) * cos(dec)) - tan(lat) * tan(dec)) / rad;
      minute = 720 - 4 * longitude - correction + direction * 4 * angle;
    }
    return midnight + Math.round(minute) * 60000;
  }
  return { sunrise: event(-1), sunset: event(1) };
}

function daylightPeriod(campus, now) {
  const { date } = campusTime(new Date(now), campus.zone);
  const { sunrise, sunset } = solarTimes(campus.id, date);
  if (now < sunrise) {
    return { light: false, start: solarTimes(campus.id, addDays(date, -1)).sunset, end: sunrise };
  }
  if (now >= sunset) {
    return { light: false, start: sunset, end: solarTimes(campus.id, addDays(date, 1)).sunrise };
  }
  return { light: true, start: sunrise, end: sunset };
}

// A manual choice inverts exactly one daylight or night interval. Remember
// only its end so a sleeping tab, a reload or a new day cannot extend it.
export function themeClock(storage) {
  const overrides = new Map();
  let active, period;
  return (campus, now, toggle = false) => {
    const id = campus.id;
    const key = 'dining-theme-until-' + id;
    if (id !== active || now < period.start || now >= period.end) {
      active = id;
      period = daylightPeriod(campus, now);
      if (!overrides.has(id)) {
        let saved = null;
        try { saved = storage?.getItem(key) || null; } catch {}
        if (saved) saved = Number(saved);
        overrides.set(id, saved);
      }
      if (overrides.get(id) != null && overrides.get(id) !== period.end) {
        overrides.set(id, null);
        try { storage?.removeItem(key); } catch {}
      }
    }
    let manual = overrides.get(id) === period.end;
    if (toggle) {
      manual = !manual;
      overrides.set(id, manual ? period.end : null);
      try {
        if (manual) storage?.setItem(key, String(period.end));
        else storage?.removeItem(key);
      } catch { /* The in-memory choice still works. */ }
    }
    return period.light !== manual ? 'light' : 'dark';
  };
}
