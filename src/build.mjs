/* Fetch every source, filter, and write out/:
   feed.json, feed-kids.json, dropped.json (what was dropped and why), status.json */
import fs from 'node:fs/promises';
import { LIMITS, checkConfig } from './config.mjs';
import { makeFeed } from './feed.mjs';
import { parseBluesky, parseFeed, parseMastodon } from './parse.mjs';

const HEADERS = { 'user-agent': 'bari-feed/1.0 (private family feed reader)', accept: 'application/rss+xml, application/atom+xml, application/xml, application/json;q=0.9, */*;q=0.5' };

async function get(url) {
  const res = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(LIMITS.timeoutMs) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const chunks = []; let size = 0;
  for await (const c of res.body) {
    if ((size += c.length) > LIMITS.maxBytes) throw new Error('reply too large');
    chunks.push(c);
  }
  return Buffer.concat(chunks).toString('utf8');
}
const json = async (url) => JSON.parse(await get(url));

async function load(source) {
  const u = new URL(source.url);
  if (source.type === 'mastodon') {
    const api = `${u.origin}/api/v1/accounts/`;
    const { id } = await json(`${api}lookup?acct=${encodeURIComponent(u.pathname.slice(2))}`);
    return parseMastodon(await json(`${api}${encodeURIComponent(id)}/statuses?limit=30&exclude_replies=true&exclude_reblogs=true`));
  }
  if (source.type === 'bluesky') {
    const handle = u.pathname.split('/')[2];
    return parseBluesky(await json(`https://public.api.bsky.app/xrpc/app.bsky.feed.getAuthorFeed?actor=${encodeURIComponent(handle)}&limit=30&filter=posts_no_replies`), handle);
  }
  return parseFeed(await get(source.url), source);
}

async function loadSafely(source) {
  let error;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const items = await load(source);
      if (!items.length) throw new Error('feed is empty');
      return { source, items };
    } catch (e) {
      error = e.cause?.code || e.message;
      if (/^HTTP 4/.test(error)) break;               // refused: asking again will not help
      if (!attempt) await new Promise((r) => setTimeout(r, 2000));
    }
  }
  return { source, items: [], error };
}

const config = JSON.parse(await fs.readFile(new URL('../sources.json', import.meta.url), 'utf8'));
const problems = checkConfig(config);
if (problems.length) { console.error('sources.json has problems:\n' + problems.join('\n')); process.exit(1); }

const now = Date.now(), batches = new Array(config.sources.length);
let next = 0;
await Promise.all(Array.from({ length: LIMITS.parallel }, async () => {
  while (next < config.sources.length) { const i = next++; batches[i] = await loadSafely(config.sources[i]); }
}));

const failed = batches.filter((b) => b.error);
for (const b of failed) console.warn(`FAILED ${b.source.id}: ${b.error}`);
if (batches.length - failed.length < batches.length * LIMITS.minWorkingShare) {
  console.error('More than half the sources failed; keeping the feed that is already published.');
  process.exit(1);
}

const adult = makeFeed(batches, now), kids = makeFeed(batches, now, { kids: true });
const generatedAt = new Date(now).toISOString();
const cats = (forKids) => config.categories.filter((c) => !(forKids && c.adultOnly)).map(({ id, label }) => ({ id, label }));
const tally = (d) => d.reduce((n, x) => ({ ...n, [x.rule]: (n[x.rule] || 0) + 1 }), {});
// Old items are only counted: listing hundreds of them would hide the useful lines.
const log = (d) => ({ counts: tally(d), items: d.filter((x) => x.rule !== 'too old') });
const sources = batches.map(({ source, items, error }) => ({
  id: source.id, name: source.name, ok: !error, ...(error ? { error } : {}), fetched: items.length,
  inFeed: adult.items.filter((x) => x.sourceId === source.id).length, inKidsFeed: kids.items.filter((x) => x.sourceId === source.id).length
}));

const out = new URL('../out/', import.meta.url);
await fs.mkdir(out, { recursive: true });
const write = (name, data, pretty) => fs.writeFile(new URL(name, out), JSON.stringify(data, null, pretty ? 1 : 0) + '\n');
await write('feed.json', { version: 1, generatedAt, categories: cats(false), items: adult.items });
await write('feed-kids.json', { version: 1, generatedAt, categories: cats(true), items: kids.items });
await write('dropped.json', { generatedAt, adult: log(adult.dropped), kids: log(kids.dropped) }, true);
await write('status.json', { generatedAt, working: batches.length - failed.length, total: batches.length, sources }, true);
console.log(`${adult.items.length} items, ${kids.items.length} for children, ${batches.length - failed.length}/${batches.length} sources working`);
console.log('Dropped (adult):', tally(adult.dropped));
console.log('Dropped (kids):', tally(kids.dropped));
