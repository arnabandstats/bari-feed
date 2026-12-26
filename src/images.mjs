/* Picture links as publishers give them can be 6 MB originals, 60-pixel
   thumbnails, tracking pixels or moving GIFs. tidyImage() returns a phone-sized
   https link, or null when there is no usable still picture. */
import { decode } from './text.mjs';

export function httpsUrl(u) {
  try {
    const x = new URL(decode(u).trim());
    if (x.protocol === 'http:') x.protocol = 'https:';
    return x.protocol === 'https:' ? x.href : null;
  } catch { return null; }
}
const JUNK = /feedburner|doubleclick|[/-]pixel|\/tracking\/|stats\.wordpress|gravatar|s\.w\.org\/images\/core\/emoji|\.gif(\?|$)|\.svg(\?|$)|\/thumbnail\/60x60\//i;
const RESIZE = [
  [/^(https:\/\/ichef\.bbci\.co\.uk\/ace\/standard\/)240\//, () => '$1480/'],
  [/^(https:\/\/scx\d\.b-cdn\.net\/csz\/news\/)tmb\//, () => '$1800a/'],
  [/^(https:\/\/npr\.brightspotcdn\.com\/.*\/resize\/)(\d+)x(\d+)!/, (m) => +m[2] > 800 ? `$1800x${Math.round(800 * m[3] / m[2])}!` : m[0]],
  [/^(https:\/\/www\.nasa\.gov\/wp-content\/uploads\/[^?]+)$/, () => '$1?w=1024'],
  [/^(https:\/\/directus\.iamexpat\.com\/assets\/[^?]+)$/, () => '$1?width=800&format=webp']
];
export function tidyImage(raw) {
  const u = raw && httpsUrl(raw);
  if (!u || JUNK.test(u)) return null;
  for (const [re, to] of RESIZE) { const m = u.match(re); if (m) return u.replace(re, to(m)); }
  return u;
}
