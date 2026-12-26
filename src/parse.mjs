/* Every source, whatever its format, becomes a list of the same raw item:
   { title, url, date (ms or null), excerpt, scan, tags, image, video, unsafe } */
import { XMLParser } from 'fast-xml-parser';
import { LIMITS } from './config.mjs';
import { httpsUrl, tidyImage } from './images.mjs';
import { clip, decode, excerptOf, plain } from './text.mjs';

const MANY = ['item', 'entry', 'link', 'category', 'enclosure', 'media:content', 'media:thumbnail', 'media:group'];
const xml = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@', parseTagValue: false, processEntities: false, isArray: (n) => MANY.includes(n) });
const list = (v) => v == null ? [] : Array.isArray(v) ? v : [v];
const text = (v) => v == null ? '' : typeof v === 'object' ? (Array.isArray(v) ? text(v[0]) : String(v['#text'] ?? '')) : String(v);

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
/* "26 December 2026 - 12:00" carries no zone, so the source must name one. */
export function parseDate(raw, timezone) {
  const s = decode(raw).trim();
  if (!s) return null;
  const m = s.match(/^(\d{1,2}) ([a-z]+) (\d{4}) - (\d{1,2}):(\d{2})$/i);
  if (m && timezone) {
    const mon = MONTHS.indexOf(m[2].slice(0, 3).toLowerCase());
    if (mon < 0) return null;
    const asUtc = Date.UTC(+m[3], mon, +m[1], +m[4], +m[5]);
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: timezone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }).formatToParts(asUtc).map((x) => [x.type, +x.value]));
    return asUtc - (Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - asUtc);
  }
  const t = Date.parse(s);
  return Number.isNaN(t) ? null : t;
}

const attr = (tag, name) => decode((tag.match(new RegExp(`\\b${name}\\s*=\\s*["']([^"']*)["']`, 'i')) || [])[1] || '');
function pickImage(it, html) {
  const groups = list(it['media:group']);
  const media = [...list(it['media:content']), ...groups.flatMap((g) => list(g['media:content']))]
    .filter((m) => /^image/.test(m['@medium'] || m['@type'] || 'image') && !/\.(mp4|mp3|m3u8|webm)(\?|$)/i.test(m['@url'] || ''));
  const width = (m) => +m['@width'] || 0;
  // The smallest picture that is still sharp on a phone, else the widest.
  const wide = media.filter((m) => width(m) >= 600).sort((a, b) => width(a) - width(b));
  const rest = media.filter((m) => width(m) < 600).sort((a, b) => width(b) - width(a));
  const thumbs = [...list(it['media:thumbnail']), ...groups.flatMap((g) => list(g['media:thumbnail']))].sort((a, b) => width(b) - width(a));
  const inline = [...html.matchAll(/<img\b[^>]*>/gi)].map((m) => m[0])
    .filter((t) => !(/^\d+$/.test(attr(t, 'width')) && +attr(t, 'width') < 100)).map((t) => attr(t, 'src'));
  const candidates = [...wide.map((m) => m['@url']), ...rest.map((m) => m['@url']), ...thumbs.map((m) => m['@url']),
    ...list(it.enclosure).filter((e) => /^image/.test(e['@type'] || '')).map((e) => e['@url']),
    ...inline, ...[text(it.image?.url ?? it.image)].filter((u) => /\.(jpe?g|png|webp|avif)(\?|$)/i.test(u))];
  for (const c of candidates) {
    const u = tidyImage(c);
    if (u) return u;
  }
  return null;
}

export function parseFeed(body, source) {
  const d = xml.parse(body);
  const items = d.rss ? list(d.rss.channel?.item) : d.feed ? list(d.feed.entry) : d['rdf:RDF'] ? list(d['rdf:RDF'].item) : null;
  if (!items) throw new Error('not an RSS or Atom feed');
  return items.map((it) => {
    const links = list(it.link);
    const link = links.find((l) => typeof l === 'object' && l['@href'] && (l['@rel'] || 'alternate') === 'alternate')?.['@href'] || text(links.find((l) => text(l)) ?? '') || text(it.guid);
    const summary = text(it.description) || text(it.summary);
    const full = text(it['content:encoded']) || text(it.content);
    const title = plain(text(it.title));
    const enclosures = list(it.enclosure);
    const html = decode(summary) + ' ' + decode(full);
    const image = pickImage(it, html);
    let excerpt = excerptOf(summary || full, title, LIMITS.excerptChars);
    // Some feeds put page menus where the summary should be.
    if (source.junkExcerpt && new RegExp(source.junkExcerpt, 'i').test(excerpt)) excerpt = '';
    // Wikimedia's headlines are only dates; its caption says what the picture is.
    let headline = title;
    if (source.titleFromExcerpt && excerpt) { headline = clip(excerpt.replace(/^Picture of the day\s*/i, ''), 120); excerpt = ''; }
    return {
      title: headline,
      url: httpsUrl(link),
      date: parseDate(text(it.pubDate) || text(it.published) || text(it['dc:date']) || text(it.updated), source.timezone),
      excerpt,
      scan: plain(summary || full).slice(0, 800),
      credit: plain(html.match(/<figcaption[\s\S]*?<\/figcaption>/gi)?.join(' ') || '').slice(0, 1000) + ' ' + list(it['media:content']).map((m) => plain(text(m['media:credit']))).join(' '),
      tags: list(it.category).map((c) => plain(typeof c === 'object' ? (c['@term'] || text(c)) : c)).filter(Boolean),
      image,
      video: enclosures.some((e) => /^video/.test(e['@type'] || '')) || (!image && list(it['media:content']).some((m) => /video/.test((m['@medium'] || '') + (m['@type'] || ''))))
    };
  });
}

const hashtags = (s) => [...s.matchAll(/#([\p{L}\p{N}_]+)/gu)].map((m) => m[1]);
/* Social posts have no headline: the first sentence becomes one. */
function socialText(raw, tags = []) {
  const t = raw.replace(/https?:\/\/\S+/g, '').replace(/\s+/g, ' ').trim();
  const first = (t.match(/^.{25,140}?[.!?…](?=\s|$)/u) || [clip(t, 120)])[0];
  return { title: first, excerpt: t.length > first.length ? clip(first.endsWith('…') ? t : t.slice(first.length).trim(), LIMITS.excerptChars) : '', scan: raw, tags: [...hashtags(raw), ...tags] };
}

/* `unsafe` is the reason a post is not clearly fine. Missing label fields count
   as uncertain, and an uncertain post is dropped. */
export function parseMastodon(statuses) {
  if (!Array.isArray(statuses)) throw new Error('unexpected Mastodon reply');
  return statuses.map((p) => {
    const media = p.media_attachments || [];
    const kinds = media.map((m) => m.type);
    let unsafe = null;
    if (typeof p.sensitive !== 'boolean' || typeof p.spoiler_text !== 'string') unsafe = 'label fields missing';
    else if (p.sensitive) unsafe = 'marked sensitive';
    else if (p.spoiler_text) unsafe = 'content warning';
    else if (p.reblog || p.in_reply_to_id) unsafe = 'boost or reply';
    else if (p.visibility !== 'public') unsafe = 'not a public post';
    else if (kinds.some((k) => !['image', 'video', 'gifv', 'audio'].includes(k))) unsafe = 'unknown attachment';
    return {
      // Tags are split across <span>s, so those go first or "#AIart" becomes "# AIart".
      ...socialText(plain(String(p.content || '').replace(/<\/?(span|a)\b[^>]*>/gi, '').replace(/<(br|\/p)[^>]*>/gi, ' ')), (p.tags || []).map((t) => String(t.name))),
      url: httpsUrl(p.url), date: parseDate(p.created_at),
      image: httpsUrl(media.find((m) => m.type === 'image')?.preview_url || p.card?.image || ''),
      video: kinds.some((k) => ['video', 'gifv', 'audio'].includes(k)) || p.card?.type === 'video', unsafe
    };
  });
}

export function parseBluesky(reply, handle) {
  if (!Array.isArray(reply?.feed)) throw new Error('unexpected Bluesky reply');
  return reply.feed.map(({ post, reason }) => {
    const e = post.embed, kind = e?.$type || '';
    const known = ['', 'app.bsky.embed.images#view', 'app.bsky.embed.gallery#view', 'app.bsky.embed.external#view', 'app.bsky.embed.video#view'];
    let unsafe = null;
    if (!Array.isArray(post.labels) || !Array.isArray(post.author?.labels)) unsafe = 'label fields missing';
    else if (post.labels.length || post.author.labels.some((l) => !String(l.val).startsWith('!no-')) || post.record.labels?.values?.length) unsafe = 'has a content label';
    else if (reason || post.record.reply || post.author.handle !== handle) unsafe = 'repost or reply';
    else if (!known.includes(kind)) unsafe = 'quote or unknown attachment';
    return {
      ...socialText(plain(post.record.text)),
      url: `https://bsky.app/profile/${handle}/post/${post.uri.split('/').pop()}`, date: parseDate(post.record.createdAt),
      image: httpsUrl(e?.images?.[0]?.thumb || e?.items?.[0]?.thumbnail || e?.external?.thumb || ''),
      video: kind.includes('video') || /youtu\.?be|vimeo|tiktok/i.test(e?.external?.uri || ''), unsafe
    };
  });
}
