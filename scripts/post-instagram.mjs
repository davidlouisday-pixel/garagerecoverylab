// Posts each given guide's carousel (rendered by make-carousels.mjs, live on the site under /ig/<slug>/)
// to Instagram through the Instagram API with Instagram Login. Needs IG_TOKEN (a long-lived token for the
// account). Skips quietly when IG_TOKEN is unset, so the release job works before the account exists.
// Two token types work. A token starting "IG" is an Instagram Login token (graph.instagram.com, 60 days,
// renewed weekly). Any other token is a Meta system-user token (graph.facebook.com, never expires) and
// needs IG_USER_ID, the account's Instagram id. IG_USER_ID is optional for Instagram Login tokens.
// A guide whose path already appears in a recent caption is not posted again, so reruns are safe.
// Run: IG_TOKEN=... node scripts/post-instagram.mjs --slugs a,b [--site https://garagerecoverylab.com] [--dry-run]
//      IG_TOKEN=... node scripts/post-instagram.mjs --backfill 1   (posts the oldest live guide not yet on Instagram)
//      IG_TOKEN=... node scripts/post-instagram.mjs --queue [--now]   (posts the next fact post from ig/posts.yml
//                   if this hour is one of today's slots under ig/ramp.json; --now ignores the slot)
//      IG_TOKEN=... node scripts/post-instagram.mjs --refresh   (prints a renewed 60-day token)
import fs from 'node:fs';

const args = process.argv.slice(2);
const opt = (n) => (args.includes(n) ? args[args.indexOf(n) + 1] : null);
const SITE = (opt('--site') ?? 'https://garagerecoverylab.com').replace(/\/$/, '');
const DRY = args.includes('--dry-run');
const TOKEN = process.env.IG_TOKEN;
const IG_USER_ID = process.env.IG_USER_ID;
const IG_LOGIN = TOKEN?.startsWith('IG');
const API = IG_LOGIN ? 'https://graph.instagram.com/v24.0' : 'https://graph.facebook.com/v24.0';
const ME = IG_USER_ID ? `/${IG_USER_ID}` : '/me';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

if (!TOKEN) { console.log('IG_TOKEN not set; skipping Instagram.'); process.exit(0); }
// ig/ramp.json "pausedUntil": "YYYY-MM-DD" stops all posting (release and queue) until that date, e.g. after a spam block.
const RAMP = fs.existsSync('ig/ramp.json') ? JSON.parse(fs.readFileSync('ig/ramp.json', 'utf8')) : {};
if (RAMP.pausedUntil && new Date().toISOString().slice(0, 10) < RAMP.pausedUntil && !args.includes('--check')) {
  console.log(`Instagram paused until ${RAMP.pausedUntil} (ig/ramp.json); nothing posted.`); process.exit(0);
}
if (!IG_LOGIN && !IG_USER_ID) { console.error('IG_USER_ID is required with a system-user token.'); process.exit(1); }

async function call(method, path, params = {}) {
  const url = new URL(API + path);
  const body = new URLSearchParams({ ...params, access_token: TOKEN });
  const res = method === 'GET'
    ? await fetch(url + '?' + body)
    : await fetch(url, { method, body });
  const json = await res.json();
  if (!res.ok || json.error) throw new Error(`${method} ${path}: ${JSON.stringify(json.error ?? json)}`);
  return json;
}

if (args.includes('--refresh')) {
  if (!IG_LOGIN) { console.log('System-user token: no renewal needed.'); process.exit(0); }
  // Long-lived tokens last 60 days and can be renewed once they are at least 24 hours old.
  const r = await fetch(`https://graph.instagram.com/refresh_access_token?grant_type=ig_refresh_token&access_token=${TOKEN}`);
  const j = await r.json();
  if (!j.access_token) { console.error('Token refresh failed:', JSON.stringify(j.error ?? j)); process.exit(1); }
  console.log(`::add-mask::${j.access_token}`);
  fs.writeFileSync(process.env.GITHUB_OUTPUT ?? '/dev/stdout', `token=${j.access_token}\n`, { flag: 'a' });
  console.log(`Token renewed, expires in ${Math.round(j.expires_in / 86400)} days.`);
  process.exit(0);
}

if (args.includes('--check')) {
  // Read-only: proves the token works for this account without posting anything.
  const me = await call('GET', ME, { fields: 'username,media_count' });
  console.log(`Token OK for @${me.username} (${me.media_count} posts).`);
  process.exit(0);
}

// Queue mode decides from ig/ramp.json and the clock alone whether this hour posts, before any API call.
const QUEUE = args.includes('--queue');
let perDay = 1;
if (QUEUE) {
  // Ramp: ig/ramp.json perDay = total posts a day on this account, counting the daily release post.
  // Fact posts fill perDay - 1 slots spread between 9 AM and 9 PM Eastern; the workflow runs hourly.
  perDay = fs.existsSync('ig/ramp.json') ? Number(JSON.parse(fs.readFileSync('ig/ramp.json', 'utf8')).perDay) || 1 : 1;
  const q = Math.max(0, Math.min(perDay, 25) - 1);
  const hour = Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', hourCycle: 'h23' }).format(new Date()));
  const slots = Array.from({ length: q }, (_, i) => 9 + Math.floor(((i + 0.5) * 12) / q));
  if (!q) { console.log(`Ramp is ${perDay}/day: release post only.`); process.exit(0); }
  // GitHub skips many hourly cron runs, so a missed slot is caught up by the next run that does fire.
  var due = args.includes('--now') ? q : slots.filter((s) => hour >= s).length;
  if (!due || hour > 21) { console.log(`Hour ${hour} ET: no slot due yet (${slots.join(', ')}).`); process.exit(0); }
}

// Up to 300 recent captions, so a fact post isn't repeated even at several posts a day.
const recent = { data: [] };
for (let next = null, i = 0; i < 3; i++) {
  const r = next ? await (await fetch(next)).json() : await call('GET', `${ME}/media`, { fields: 'caption,timestamp', limit: '100' });
  recent.data.push(...(r.data ?? []));
  next = r.paging?.next;
  if (!next) break;
}
const host = new URL(SITE).host;
const posted = (slug) => recent.data.some((m) => m.caption?.includes(`${host}/${slug}/`));

// Creates the carousel, waits for Instagram to fetch the slides, publishes. Returns the media id.
async function publish(urls, caption) {
  for (const u of urls) { const r = await fetch(u, { method: 'HEAD' }); if (!r.ok) throw new Error(`slide not live: ${u} (${r.status})`); }
  const children = [];
  for (const image_url of urls) children.push((await call('POST', `${ME}/media`, { image_url, is_carousel_item: 'true' })).id);
  const { id } = await call('POST', `${ME}/media`, { media_type: 'CAROUSEL', children: children.join(','), caption });
  for (let i = 0; i < 30; i++) {
    const { status_code } = await call('GET', `/${id}`, { fields: 'status_code' });
    if (status_code === 'FINISHED') break;
    if (status_code === 'ERROR' || status_code === 'EXPIRED') throw new Error(`container ${status_code}`);
    await sleep(5000);
  }
  try {
    return (await call('POST', `${ME}/media_publish`, { creation_id: id })).id;
  } catch (e) {
    // Meta sometimes answers media_publish with code 4 / 2207051 ("action is blocked") yet publishes the post
    // (seen Dec 6 to 10, 2026). Look for the caption before calling it a failure, so it isn't retried or counted as a block.
    if (!/2207051/.test(e.message)) throw e;
    await sleep(20000);
    const latest = await call('GET', `${ME}/media`, { fields: 'id,caption', limit: '5' });
    const live = latest.data?.find((m) => m.caption?.trim() === caption.trim());
    if (live) { console.log(`Meta returned 2207051, but the post is live (media ${live.id}).`); return live.id; }
    throw e;
  }
}
// Meta's "action is blocked" spam flag. The weekly run reads this line and steps the ramp back.
const spam = (e) => /2207051/.test(e.message) && console.error('SPAM BLOCK (code 4 / 2207051): back off the ramp.');

if (QUEUE) {
  // Never go past the day's total, whatever else posted (Meta's own cap is 50 per rolling 24 hours).
  const lim = await call('GET', `${ME}/content_publishing_limit`, { fields: 'quota_usage' });
  const used = lim.data?.[0]?.quota_usage ?? 0;
  if (used >= perDay) { console.log(`${used} posts in the last 24 hours, ramp allows ${perDay}; waiting.`); process.exit(0); }
  // At most one post per due slot today (plus the release post), so a catch-up never bursts.
  const etDay = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(d);
  const postsToday = recent.data.filter((m) => m.timestamp && etDay(new Date(m.timestamp)) === etDay(new Date())).length;
  if (postsToday >= due + 1) { console.log(`${postsToday} posts today, ${due} fact slot(s) due; waiting.`); process.exit(0); }
  const today = new Date().toISOString().slice(0, 10);
  const YAML = (await import('yaml')).default;
  const posts = (YAML.parse(fs.readFileSync('ig/posts.yml', 'utf8'))?.posts ?? []);
  const next = posts.map((p) => ({ p, file: `public/ig/p/${p.id}/slides.json` }))
    .filter(({ file }) => fs.existsSync(file))
    .map(({ p, file }) => ({ p, meta: JSON.parse(fs.readFileSync(file, 'utf8')) }))
    .find(({ p, meta }) => meta.published <= today && !recent.data.some((m) => m.caption?.startsWith(p.hook)));
  if (!next) { console.log('Queue empty: every rendered fact post is already on Instagram.'); process.exit(0); }
  const { p, meta } = next;
  const urls = Array.from({ length: meta.count }, (_, i) => `${SITE}/ig/p/${p.id}/${i + 1}.jpg`);
  if (DRY) { console.log(`${p.id}: would post ${urls.length} slides.\n${meta.caption}`); process.exit(0); }
  try { console.log(`${p.id}: posted ${urls.length} slides, media ${await publish(urls, meta.caption)}.`); }
  catch (e) { console.error(`${p.id}: ${e.message}`); spam(e); process.exit(1); }
  process.exit(0);
}

let slugs = (opt('--slugs') ?? '').split(',').filter(Boolean);
if (opt('--backfill')) {
  // Catch-up mode: the oldest live guides that have a carousel but were never posted, a few per run.
  const today = new Date().toISOString().slice(0, 10);
  slugs = fs.existsSync('public/ig') ? fs.readdirSync('public/ig')
    .filter((s) => fs.existsSync(`public/ig/${s}/slides.json`))
    .map((s) => JSON.parse(fs.readFileSync(`public/ig/${s}/slides.json`, 'utf8')))
    .filter((m) => m.published <= today && !posted(m.slug))
    .sort((a, b) => a.published.localeCompare(b.published))
    .slice(0, Number(opt('--backfill')))
    .map((m) => m.slug) : [];
  console.log(`Backfill: ${slugs.join(', ') || 'nothing left to post'}.`);
}
if (!slugs.length) { console.log('No guides to post.'); process.exit(0); }

let failed = 0;
for (const slug of slugs) {
  try {
    const file = `public/ig/${slug}/slides.json`;
    if (!fs.existsSync(file)) { console.log(`${slug}: no carousel rendered, skipped.`); continue; }
    const meta = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (posted(slug)) { console.log(`${slug}: already posted.`); continue; }
    // The plain-text path (not clickable on Instagram) also marks the post so it is never posted twice.
    const caption = meta.caption.replace(/\n\n(#.*)$/, `\n\n${host}/${slug}/\n\n$1`);
    const urls = Array.from({ length: meta.count }, (_, i) => `${SITE}/ig/${slug}/${i + 1}.jpg`);
    if (DRY) { console.log(`${slug}: would post ${urls.length} slides.\n${caption}`); continue; }
    console.log(`${slug}: posted ${urls.length} slides, media ${await publish(urls, caption)}.`);
  } catch (e) {
    console.error(`${slug}: ${e.message}`);
    spam(e);
    failed++;
  }
}
process.exit(failed ? 1 : 0);
