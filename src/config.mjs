/* Settings, and the check that sources.json is safe to use. */
export const DAY = 864e5;
export const LIMITS = {
  newsDays: 7,
  slowDays: 30,                       // long reads, photos and children's items
  slowTypes: ['longread', 'photo', 'kids'],
  perSource: 25,                      // newest N per source, so files stay small
  excerptChars: 180,
  timeoutMs: 20000,
  maxBytes: 6_000_000,
  parallel: 10,
  minWorkingShare: 0.5                // publish nothing if more than half the sources fail
};
export const SOCIAL = ['mastodon', 'bluesky'];
export const TYPES = ['news', 'longread', 'photo', 'kids', 'comic', 'satire', ...SOCIAL];
export const maxAgeDays = (source) => LIMITS.slowTypes.includes(source.type) ? LIMITS.slowDays : LIMITS.newsDays;

/* Returns a list of problems; an empty list means the config is fine. */
export function checkConfig({ categories = [], sources = [] }) {
  const bad = [];
  const cats = new Map(categories.map((c) => [c.id, c]));
  const ids = new Set();
  for (const s of sources) {
    const say = (m) => bad.push(`${s.id || s.name || '?'}: ${m}`);
    for (const k of ['id', 'name', 'url', 'type', 'language', 'region']) if (!s[k] || typeof s[k] !== 'string') say(`missing ${k}`);
    if (ids.has(s.id)) say('duplicate id');
    ids.add(s.id);
    if (typeof s.kidSafe !== 'boolean') say('kidSafe must be true or false');
    if (!TYPES.includes(s.type)) say(`unknown type ${s.type}`);
    if (!/^https:\/\//.test(s.url || '')) say('url must start with https://');
    if (!Array.isArray(s.categories) || !s.categories.length) say('needs at least one category');
    for (const c of s.categories || []) {
      if (!cats.has(c)) say(`unknown category ${c}`);
      else if (s.kidSafe && cats.get(c).adultOnly) say(`kidSafe source cannot be in adult-only category ${c}`);
    }
    if (s.kidSafe && [...SOCIAL, 'satire'].includes(s.type)) say(`${s.type} sources cannot be kidSafe`);
  }
  return bad;
}
