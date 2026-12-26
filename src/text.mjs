/* Turning feed markup into short plain text. */
const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', ndash: '–', mdash: '—', hellip: '…', eacute: 'é', egrave: 'è', euml: 'ë', iuml: 'ï', ouml: 'ö', uuml: 'ü', aacute: 'á', oacute: 'ó', ccedil: 'ç', euro: '€', pound: '£', copy: '©', reg: '®', trade: '™', times: '×', deg: '°', middot: '·', bull: '•', shy: '' };
export function decode(s) {
  return String(s ?? '').replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]+);/gi, (all, e) => {
    if (e[0] === '#') {
      const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : +e.slice(1);
      return n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : '';
    }
    return NAMED[e.toLowerCase()] ?? all;
  });
}
export function plain(s) {
  const strip = (x) => x.replace(/<(script|style|figcaption)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<\/?[a-z][^>]*>/gi, ' ');
  return decode(strip(decode(strip(String(s ?? '')))))
    .replace(/[\u0000-\u001f\u200b-\u200f\u202a-\u202e\ufeff]/g, ' ').replace(/\s+/g, ' ').trim();
}
export function clip(s, max) {
  if (s.length <= max) return s;
  const cut = s.slice(0, max - 1);
  const at = cut.lastIndexOf(' ');
  return cut.slice(0, at > max * 0.6 ? at : cut.length).replace(/[\s,;:.–—-]+$/, '') + '…';
}
/* The feed's own summary minus the usual footer lines. */
export function excerptOf(html, title, max) {
  let t = plain(html)
    .replace(/The post .{0,300}? (appeared first on|first appeared on) .*$/i, '')
    .replace(/\s*(Continue reading|Read more|Lees verder)\s*(\.{3}|…|→|»)?\s*$/i, '').trim();
  if (title && t.toLowerCase().startsWith(title.toLowerCase())) t = t.slice(title.length).replace(/^[\s.:–—-]+/, '');
  return clip(t, max);
}
