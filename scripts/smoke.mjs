// Smoke test against the LIVE site. Used before and after an automatic merge and by the daily health check.
// Checks the home page, feeds, sitemap, a spread of pages from the sitemap, any extra paths given,
// and that a missing page returns 404 (so a broken deploy isn't hiding behind a catch-all).
// Usage: node scripts/smoke.mjs https://example.com [/some-slug/ ...]
// Retries each URL a few times, because Cloudflare can take a minute to serve a new deploy everywhere.
const [site, ...extra] = process.argv.slice(2);
if (!site) { console.error('Usage: node scripts/smoke.mjs <site-url> [paths...]'); process.exit(2); }
const base = site.replace(/\/$/, '');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const bust = `smoke=${Date.now()}`;

async function get(path, tries = 4) {
  let last;
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(`${base}${path}${path.includes('?') ? '&' : '?'}${bust}`, { redirect: 'follow', headers: { 'user-agent': 'site-smoke-test' } });
      last = { status: res.status, type: res.headers.get('content-type') || '', body: await res.text() };
      if (last.status < 500) return last;
    } catch (e) { last = { status: 0, type: '', body: String(e) }; }
    await sleep(15000);
  }
  return last;
}

const fails = [];
async function page(path, { html = true, want = 200 } = {}) {
  const r = await get(path);
  if (r.status !== want) return fails.push(`${path}: HTTP ${r.status} (wanted ${want})`);
  if (!html) return;
  if (!r.type.includes('html')) fails.push(`${path}: content-type ${r.type}`);
  else if (!/<h1[\s>]/.test(r.body) || !/<\/html>/i.test(r.body) || !/<title>[^<\s]/.test(r.body)) fails.push(`${path}: page is missing its <title>, <h1> or closing tag`);
}

await page('/');
for (const p of ['/rss.xml', '/robots.txt', '/llms.txt', '/sitemap-index.xml']) await page(p, { html: false });
const sm = await get('/sitemap-0.xml');
const urls = sm.status === 200 ? [...sm.body.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => new URL(m[1]).pathname) : [];
if (urls.length < 5) fails.push(`/sitemap-0.xml: ${sm.status}, ${urls.length} URLs`);
// Up to 12 pages spread across the sitemap, plus the paths this change touched.
const step = Math.max(1, Math.floor(urls.length / 12));
const sample = new Set([...urls.filter((_, i) => i % step === 0).slice(0, 12), ...extra]);
for (const p of sample) await page(p);
await page(`/this-page-should-not-exist-${Date.now()}/`, { want: 404, html: false });

if (fails.length) {
  console.error(`SMOKE FAILED for ${base}:\n` + fails.join('\n'));
  process.exit(1);
}
console.log(`Smoke OK for ${base}: ${sample.size + 6} URLs checked.`);
