// Shared by the Discord Worker and the browser. Withdrawn votes are already
// excluded from the three counts. A missing rating is distinct from 0%.
export function ratingPercent({ up, fine = 0, down }) {
  const total = up + fine + down;
  return total ? Math.round((100 * up + 50 * fine) / total) : null;
}
