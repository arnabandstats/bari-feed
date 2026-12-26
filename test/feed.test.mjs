/* The items here are made-up test inputs. They never reach a published feed. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { DAY, LIMITS, checkConfig } from '../src/config.mjs';
import { makeFeed } from '../src/feed.mjs';
import { dropReason } from '../src/filters.mjs';
import { tidyImage } from '../src/images.mjs';
import { parseBluesky, parseDate, parseFeed, parseMastodon } from '../src/parse.mjs';
import { excerptOf, plain } from '../src/text.mjs';

const NOW = Date.UTC(2026, 0, 31, 12);
const src = (x = {}) => ({ id: 's', name: 'Test source', url: 'https://example.org/rss', type: 'news', categories: ['world'], language: 'en', region: 'WORLD', kidSafe: false, ...x });
let n = 0;
const item = (x = {}) => ({ title: `Test headline number ${++n}`, url: `https://example.org/a/${n}`, date: NOW - 36e5, excerpt: 'Plain words.', scan: 'Plain words.', credit: '', tags: [], image: null, video: false, ...x });
const rule = (x, s, o) => dropReason(item(x), src(s), NOW, o)?.rule ?? null;
const config = JSON.parse(fs.readFileSync(new URL('../sources.json', import.meta.url)));

test('an ordinary item is kept', () => assert.equal(rule(), null));

test('age limits: 7 days for news, 30 for long reads, photos and kids', () => {
  assert.equal(rule({ date: NOW - 6.9 * DAY }), null);
  assert.equal(rule({ date: NOW - 7.1 * DAY }), 'too old');
  for (const type of ['longread', 'photo', 'kids']) {
    assert.equal(rule({ date: NOW - 29 * DAY }, { type }), null);
    assert.equal(rule({ date: NOW - 31 * DAY }, { type }), 'too old');
  }
  assert.equal(rule({ date: NOW - 8 * DAY }, { type: 'mastodon' }), 'too old');
  assert.equal(rule({ date: NOW + 3 * DAY }), 'bad date');
  assert.equal(rule({ date: null }), 'incomplete');
});

test('video, Reels and Shorts are dropped', () => {
  for (const url of ['https://www.bbc.co.uk/news/videos/c1', 'https://www.youtube.com/shorts/x', 'https://youtu.be/x', 'https://www.instagram.com/reel/x', 'https://a.org/world/video/2026/x']) assert.equal(rule({ url }), 'video', url);
  for (const title of ['Watch: Pig on the loose', 'VIDEO: Big storm', 'Watch Newsround', 'Storm hits coast (video)']) assert.equal(rule({ title }), 'video', title);
  assert.equal(rule({ video: true }), 'video');
  assert.equal(rule({ title: 'Swiss watch makers have a good year' }), null);
  assert.equal(rule({ url: 'https://scroll.in/reel/108/a-film-review' }), null, 'a film section called "reel" is not a Reel');
});

test('sexual content, gore, gambling and ads are dropped', () => {
  for (const [title, want] of [['A nude calendar', 'sexual'], ['Porn site fined', 'sexual'], ['Man found beheaded', 'gore'], ['Online casino opens', 'gambling'], ['Staatsloterij trekking', 'gambling'], ['Sponsored: a new sofa', 'ads'], ['The Christmas gift guide', 'ads'], ['Black Friday starts', 'ads']]) assert.equal(rule({ title }), want, title);
  assert.equal(rule({ tags: ['Sponsored'] }), 'ads');
  assert.equal(rule({ scan: 'This page contains affiliate links.' }), 'ads');
});

test('whole words only, so innocent words survive', () => {
  for (const title of ['Essex and Sussex councils merge', 'Alphabet shares rise', 'A pokerfaced minister', 'Firm works in partnership with a museum']) assert.equal(rule({ title }), null, title);
});

test('AI: labels and credits are dropped, news about AI is not', () => {
  assert.equal(rule({ tags: ['AIart'] }), 'ai');
  assert.equal(rule({ tags: ['midjourney'] }), 'ai');
  assert.equal(rule({ credit: 'Image generated with Midjourney' }), 'ai');
  assert.equal(rule({ credit: 'Illustration: AI-generated image' }), 'ai');
  assert.equal(rule({ scan: 'A castle, made with AI' }, { type: 'mastodon' }), 'ai');
  assert.equal(rule({ title: 'Court rules on AI-generated images', tags: ['AI', 'Law'] }), null);
});

test('duplicates become one card listed under both categories', () => {
  const a = item({ url: 'https://www.example.org/x?utm_source=rss' }), b = item({ url: 'https://example.org/x/' });
  const c = item({ title: 'Exactly the same long headline' }), d = item({ title: 'Exactly the same, long headline!' });
  const f = makeFeed([{ source: src({ id: 'one' }), items: [a, c] }, { source: src({ id: 'two', categories: ['eu'] }), items: [b, d] }], NOW);
  assert.equal(f.items.length, 2);
  for (const i of f.items) assert.deepEqual(i.categories, ['world', 'eu']);
  assert.equal(f.dropped.filter((x) => x.rule === 'duplicate').length, 2);
});

test('newest first, limited per source, every drop has a reason', () => {
  const items = Array.from({ length: LIMITS.perSource + 5 }, (_, i) => item({ date: NOW - i * 6e4 }));
  const f = makeFeed([{ source: src(), items }], NOW);
  assert.equal(f.items.length, LIMITS.perSource);
  assert.deepEqual(f.items.map((i) => i.date), f.items.map((i) => i.date).sort().reverse());
  assert.equal(f.dropped.length, 5);
  assert.ok(f.dropped.every((d) => d.rule && d.why && d.source));
});

test('one failed source does not affect the others', () => {
  assert.equal(makeFeed([{ source: src({ id: 'broken' }), items: [], error: 'HTTP 500' }, { source: src(), items: [item()] }], NOW).items.length, 1);
});

/* ---------- Children ---------- */
test('the kids feed never contains an item from a source that is not kidSafe', () => {
  // Every real source, each given a harmless item, plus one story shared by all.
  const batches = config.sources.map((source) => ({ source, items: [item(), item({ url: 'https://example.org/shared', title: 'One shared harmless headline' })] }));
  const safe = new Set(config.sources.filter((s) => s.kidSafe === true).map((s) => s.id));
  const adultOnly = new Set(config.categories.filter((c) => c.adultOnly).map((c) => c.id));
  for (const order of [batches, [...batches].reverse()]) {
    const { items } = makeFeed(order, NOW, { kids: true });
    assert.ok(items.length >= safe.size);
    for (const i of items) {
      assert.ok(safe.has(i.sourceId), i.sourceId);
      assert.equal(i.kidSafe, true);
      assert.ok(!i.social);
      assert.ok(!i.categories.some((c) => adultOnly.has(c)), `${i.sourceId}: ${i.categories}`);
    }
  }
});
test('kidSafe must be exactly true', () => {
  for (const kidSafe of [false, undefined, null, 'true', 1]) {
    assert.equal(makeFeed([{ source: src({ kidSafe }), items: [item()] }], NOW, { kids: true }).items.length, 0);
    assert.equal(rule({}, { kidSafe }, { kids: true }), 'not kidSafe');
  }
});
test('children get an extra word list', () => {
  const kid = { type: 'kids', kidSafe: true };
  for (const title of ['Man killed in storm', 'Who won the election?', 'Police find a python', 'War in the north']) {
    assert.equal(rule({ title }, kid, { kids: true }), 'kids word list', title);
    assert.equal(rule({ title }, kid), null, title);
  }
  assert.equal(rule({ title: 'Baby okapi born at the zoo' }, kid, { kids: true }), null);
});
test('sources.json is valid, and unsafe kidSafe settings are refused', () => {
  assert.deepEqual(checkConfig(config), []);
  const bad = (x) => checkConfig({ categories: config.categories, sources: [src(x)] }).length > 0;
  assert.ok(bad({ kidSafe: true, categories: ['politics'] }));
  assert.ok(bad({ kidSafe: true, categories: ['world'] }));
  assert.ok(bad({ kidSafe: true, categories: ['science'], type: 'bluesky' }));
  assert.ok(bad({ kidSafe: 'yes', categories: ['kids'] }));
  assert.ok(bad({ categories: ['nope'] }));
  assert.ok(bad({ url: 'http://example.org' }));
});

/* ---------- Social ---------- */
const toot = (x = {}) => ({ content: '<p>A calm harbour at sunrise today.</p>', url: 'https://m.example/@a/1', created_at: '2026-01-31T10:00:00Z', sensitive: false, spoiler_text: '', visibility: 'public', reblog: null, in_reply_to_id: null, media_attachments: [], tags: [], ...x });
const viaMasto = (x) => dropReason(parseMastodon([toot(x)])[0], src({ type: 'mastodon' }), NOW)?.rule ?? null;
test('Mastodon: anything labelled or uncertain is dropped', () => {
  assert.equal(viaMasto(), null);
  for (const x of [{ sensitive: true }, { spoiler_text: 'CW' }, { sensitive: undefined }, { in_reply_to_id: '9' }, { visibility: 'unlisted' }, { media_attachments: [{ type: 'unknown' }] }]) assert.equal(viaMasto(x), 'uncertain social post', JSON.stringify(x));
  assert.equal(viaMasto({ media_attachments: [{ type: 'gifv' }] }), 'video');
  assert.equal(viaMasto({ content: '<p>A new castle picture for you <a href="x">#<span>AIart</span></a></p>' }), 'ai');
  assert.equal(viaMasto({ tags: [{ name: 'midjourney' }] }), 'ai');
});
const skeet = (x = {}, reason) => ({ reason, post: { uri: 'at://did/app.bsky.feed.post/abc', author: { handle: 'a.org', labels: [] }, labels: [], record: { text: 'A calm harbour at sunrise today.', createdAt: '2026-01-31T10:00:00Z' }, ...x } });
const viaBsky = (x, r) => dropReason(parseBluesky({ feed: [skeet(x, r)] }, 'a.org')[0], src({ type: 'bluesky' }), NOW)?.rule ?? null;
test('Bluesky: anything labelled or uncertain is dropped', () => {
  assert.equal(viaBsky(), null);
  for (const x of [{ labels: [{ val: 'porn' }] }, { labels: undefined }, { author: { handle: 'a.org', labels: [{ val: 'nudity' }] } }, { author: { handle: 'other.org', labels: [] } }, { embed: { $type: 'app.bsky.embed.record#view' } }]) assert.equal(viaBsky(x), 'uncertain social post', JSON.stringify(x));
  assert.equal(viaBsky({}, { $type: 'repost' }), 'uncertain social post');
  assert.equal(viaBsky({ embed: { $type: 'app.bsky.embed.video#view' } }), 'video');
});

/* ---------- Reading feeds ---------- */
test('RSS and Atom are read, markup is removed, long text is cut', () => {
  const long = 'word '.repeat(200);
  const [a] = parseFeed(`<rss><channel><item><title>Tom &amp; Jerry&#8217;s <![CDATA[<b>day</b>]]></title><link>http://example.org/1</link><pubDate>Sat, 31 Jan 2026 10:00:00 GMT</pubDate><description>&lt;p onclick="x()"&gt;${long}&lt;/p&gt;&lt;script&gt;alert(1)&lt;/script&gt;</description><media:content url="https://example.org/i.jpg" medium="image"/></item></channel></rss>`, src());
  assert.match(a.title, /^Tom & Jerry’s\s+day$/);
  assert.equal(a.url, 'https://example.org/1');
  assert.equal(a.image, 'https://example.org/i.jpg');
  assert.ok(a.excerpt.length <= LIMITS.excerptChars);
  assert.doesNotMatch(a.excerpt, /[<>]|alert/);
  const [b] = parseFeed('<feed><entry><title>One</title><link rel="self" href="https://example.org/no"/><link href="https://example.org/2"/><updated>2026-01-31T10:00:00Z</updated></entry></feed>', src());
  assert.equal(b.url, 'https://example.org/2');
  assert.throws(() => parseFeed('<html><body>Blocked</body></html>', src()));
});
test('unsafe links are refused', () => {
  const [a] = parseFeed('<rss><channel><item><title>One</title><link>javascript:alert(1)</link></item></channel></rss>', src());
  assert.equal(a.url, null);
});
test('NL Times dates are Amsterdam time, winter and summer', () => {
  assert.equal(new Date(parseDate('26 December 2026 - 12:00', 'Europe/Amsterdam')).toISOString(), '2026-12-26T11:00:00.000Z');
  assert.equal(new Date(parseDate('1 July 2026 - 12:00', 'Europe/Amsterdam')).toISOString(), '2026-07-01T10:00:00.000Z');
  assert.equal(parseDate('26 December 2026 - 12:00'), null);
  assert.equal(parseDate('rubbish'), null);
});
test('images: no trackers, tiny thumbnails or GIFs; huge originals are shrunk', () => {
  for (const u of ['https://media.npr.org/include/images/tracking/npr-rss-pixel.png?story=1', 'https://a.org/moving.gif', 'https://assets2.cbsnewsstatic.com/x/thumbnail/60x60/a.jpg', 'data:image/png;base64,AA', '']) assert.equal(tidyImage(u), null, u);
  assert.equal(tidyImage('https://www.nasa.gov/wp-content/uploads/2026/12/a.jpg'), 'https://www.nasa.gov/wp-content/uploads/2026/12/a.jpg?w=1024');
  assert.match(tidyImage('https://npr.brightspotcdn.com/d/resize/4000x3000!/q/?url=x'), /resize\/800x600!/);
  assert.equal(tidyImage('http://a.org/a.jpg'), 'https://a.org/a.jpg');
});
test('text helpers', () => {
  assert.equal(plain('a &lt;b&gt;bold&lt;/b&gt; move, 3 &lt; 5'), 'a bold move, 3 < 5');
  assert.equal(excerptOf('<p>Short.</p><p>The post X appeared first on Y.</p>', '', 180), 'Short.');
});
