// Optional. The bot stays fully functional without the separate dining Worker.
// Use the private binding only after a successful vote state write. The board
// reads current totals from D1, so an older delivery cannot roll back a vote.
export async function notifyDining(env, guild, school, dish) {
  if (!env.RATING_ROOM || !guild || guild !== env.PUBLIC_RATINGS_GUILD_ID || school !== 'sps') return;
  try {
    const response = await env.RATING_ROOM.getByName('sps').fetch('https://ratings.internal/changed', {
      method: 'POST', body: JSON.stringify({ guild, school, dish }),
    });
    if (!response.ok) throw new Error('Rating room unavailable');
  } catch {
    console.warn('Dining board update unavailable');
  }
}
