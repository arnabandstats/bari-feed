/* The rules. dropReason() returns null to keep an item, or { rule, why }.
   Words are matched whole; a trailing * matches any ending. */
import { DAY, SOCIAL, maxAgeDays } from './config.mjs';

const words = (s) => new RegExp('(?<![\\p{L}\\p{N}])(' + s.trim().split(/\s*,\s*/).map((w) =>
  w.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[\\p{L}]*').replace(/ /g, '[\\s-]+')).join('|') + ')(?![\\p{L}\\p{N}])', 'iu');

export const RULES = {
  sexual: words('porn*, erotic*, onlyfans, sex tape, sex toy*, sexy, sexier, sexiest, nude, nudes, nudity, naked, topless, lingerie, striptease, stripper*, brothel*, escort service*, orgasm*, fetish*, kink, kinky, raunchy, steamy, naakt, naaktfoto*, seksfilm*, bordeel, nsfw'),
  gore: words('gruesome, beheaded, beheading*, decapitat*, dismember*, mutilat*, disembowel*, gory, bloodbath, graphic footage, graphic images, severed head, onthoofd*, verminkt*'),
  gambling: words('casino*, betting, sportsbook*, bookmaker*, gambling, lottery, jackpot, powerball, mega millions, poker, slot machine*, free bets, kansspel*, gokken, goksite*, loterij, staatsloterij, postcodeloterij'),
  ads: words('sponsored, advertorial, advertisement feature, paid partnership, partner content, paid content, promoted content, brought to you by, affiliate link*, promo code*, discount code*, coupon*, gift guide*, best gifts, gift ideas, black friday, cyber monday, prime day, deals of the day, best deals, gesponsord*, kortingscode*, partnerbijdrage'),
  video: /^(watch|video|look|livestream|live stream|kijk|bekijk)\s*[:|-]|^watch newsround|\bin (\d+|sixty) seconds\b|\((video|watch)\)\s*$|\[(video|watch)\]/iu
};
const VIDEO_URL = /\/(video|videos|shorts|av|iplayer|sounds)\/|\/watch(\/|\?|$)|youtube\.com|youtu\.be|vimeo\.com|tiktok\.com|(instagram|facebook)\.com\/reel/i;
const AD_TAG = /^(sponsored|advertorial|partner|partner content|paid post|deals?|shopping|gift guides?|advertentie)$/i;

/* Only labels and credits count. An article *about* AI is ordinary news. */
const AI_TAG = /^#?(ai[\s_-]?(art|generated|image|images|artwork|video|artist|artcommunity)|generative[\s_-]?art[\s_-]?ai|midjourney|stable[\s_-]?diffusion|dall[\s_-]?e|made[\s_-]?with[\s_-]?ai|sora)$/i;
const AI_CREDIT = /\b(image|images|photo|illustration|artwork|picture|credit|credits|text|article|story|written|created|made|generated|produced)\b[^.]{0,25}\b(by|with|using|via|:)\s*(ai|chatgpt|midjourney|dall[\s-]?e|stable diffusion|generative ai|adobe firefly|gemini|grok)\b|\b(ai|midjourney)[\s-]generated (image|illustration|artwork|photo)\b/i;

/* Extra list for children, on top of picking only kidSafe sources. It is
   deliberately blunt: losing a good item is better than showing a bad one. */
export const KIDS = words(`kill*, dead, deadly, death*, die, dies, died, dying, fatal*, murder*, manslaughter, corpse*, funeral*,
  war, warfare, wartime, bomb*, missile*, gun, guns, gunman, gunmen, shooting*, shot dead, shooter*, weapon*, terror*, attack*, stab*, knife, hostage*, kidnap*, abduct*, massacre*, genocide, tortur*,
  sex, sexual*, rape*, rapist*, abus*, assault*, harass*, porn*, naked, nude*, suicid*, self harm, drug, drugs, cocaine, heroin, cannabis, overdos*, alcohol*, beer, wine, whisky, vodka, drunk*, smoking, vape*, vaping,
  arrest*, prison*, jail*, police, victim*, violen*, blood, bloody, crash*, disaster*, abortion*, racis*, racist*, slur*, cancer,
  election*, president*, parliament*, congress, senat*, prime minister*, government*, politic*, minister*, protest*, trump, putin, war crimes, brain rot`);

export function dropReason(item, source, now, { kids = false } = {}) {
  const no = (rule, why) => ({ rule, why });
  if (!item.title) return no('incomplete', 'no text');
  if (!item.url) return no('incomplete', 'no usable link');
  if (item.date == null) return no('incomplete', 'no readable date');
  const days = (now - item.date) / DAY;
  if (days > maxAgeDays(source)) return no('too old', `older than ${maxAgeDays(source)} days`);
  if (days < -1) return no('bad date', 'dated in the future');
  if (item.unsafe) return no('uncertain social post', item.unsafe);
  if (item.video) return no('video', 'video or audio attachment');
  if (VIDEO_URL.test(item.url)) return no('video', 'link goes to a video');
  if (RULES.video.test(item.title)) return no('video', `title: ${item.title.match(RULES.video)[0].trim()}`);

  const all = [item.title, item.excerpt, item.scan, ...(item.tags || [])].join(' \n ');
  for (const rule of ['sexual', 'gore', 'gambling', 'ads']) {
    const hit = all.match(RULES[rule]);
    if (hit) return no(rule, `word: ${hit[0].toLowerCase()}`);
  }
  const adTag = (item.tags || []).find((t) => AD_TAG.test(t));
  if (adTag) return no('ads', `tag: ${adTag}`);
  const aiTag = (item.tags || []).find((t) => AI_TAG.test(t));
  if (aiTag) return no('ai', `tag: ${aiTag}`);
  // Credits always count; body text only on social posts, where makers self-label.
  const ai = (item.credit || '').match(AI_CREDIT) || (SOCIAL.includes(source.type) ? all.match(AI_CREDIT) : null);
  if (ai) return no('ai', `credit: ${ai[0]}`);

  if (kids) {
    if (source.kidSafe !== true) return no('not kidSafe', source.name);
    const hit = all.match(KIDS);
    if (hit) return no('kids word list', `word: ${hit[0].toLowerCase()}`);
  }
  return null;
}

export function urlKey(u) {
  const x = new URL(u);
  for (const k of [...x.searchParams.keys()]) if (/^(utm_|at_|ns_|cmp|fbclid|gclid|ref|traffic_source|maca|source|ftag)/i.test(k)) x.searchParams.delete(k);
  return x.hostname.replace(/^www\./, '') + x.pathname.replace(/\/$/, '') + x.search;
}
export const titleKey = (t) => t.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
