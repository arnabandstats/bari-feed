/* From raw items to a finished feed. No network here, so all of it is testable. */
import { createHash } from 'node:crypto';
import { LIMITS, SOCIAL } from './config.mjs';
import { dropReason, titleKey, urlKey } from './filters.mjs';

/* batches: [{ source, items }]. With kids:true, sources that are not kidSafe
   are skipped before their items are even looked at. */
export function makeFeed(batches, now, { kids = false } = {}) {
  const dropped = [], byUrl = new Map(), byTitle = new Map();
  for (const { source, items } of batches) {
    if (kids && source.kidSafe !== true) continue;
    let kept = 0;
    for (const it of [...items].sort((a, b) => (b.date ?? 0) - (a.date ?? 0))) {
      const drop = (rule, why) => dropped.push({ source: source.id, title: it.title || '(none)', rule, why });
      const r = dropReason(it, source, now, { kids });
      if (r) { drop(r.rule, r.why); continue; }
      const uk = urlKey(it.url), tk = titleKey(it.title);
      const twin = byUrl.get(uk) || (tk.length > 15 && byTitle.get(tk));
      if (twin) {
        // Same story in two sections: one card, listed under both categories.
        for (const c of source.categories) if (!twin.categories.includes(c)) twin.categories.push(c);
        drop('duplicate', `same as one from ${twin.sourceId}`);
        continue;
      }
      if (kept >= LIMITS.perSource) { drop('source limit', `over ${LIMITS.perSource} items`); continue; }
      kept++;
      const out = {
        id: createHash('sha256').update(uk).digest('hex').slice(0, 16),
        title: it.title, excerpt: it.excerpt, url: it.url, image: it.image || null,
        date: new Date(Math.min(it.date, now)).toISOString(),
        sourceId: source.id, source: source.name, type: source.type, categories: [...source.categories],
        language: source.language, kidSafe: source.kidSafe
      };
      if (source.paywall) out.paywall = true;
      if (SOCIAL.includes(source.type)) out.social = true;
      byUrl.set(uk, out); byTitle.set(tk, out);
    }
  }
  const items = [...byUrl.values()].sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id));
  return { items, dropped };
}
