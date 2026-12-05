// Live-site check. Run after each deploy of main and once a day after the scheduled release.
// Fails (and GitHub emails the owner) if any page in the sitemap, or any guide due today,
// does not return a real 200 page from the live domain.
// Usage: SITE=https://example.com node scripts/verify-live.mjs
import { readdirSync, readFileSync } from 'node:fs';

const SITE = (process.env.SITE || '').replace(/\/$/, '');
if (!SITE) { console.error('Set SITE, e.g. SITE=https://example.com'); process.exit(2); }

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function get(url) {
  let last;
  for (let i = 0; i < 3; i++) {
    try {
      const res = await fetch(url, { redirect: 'follow', headers: { 'user-agent': 'site-verify-live' } });
      const body = await res.text();
      if (res.status === 200) return { status: 200, body };
      last = { status: res.status, body };
    } catch (e) { last = { status: 0, body: String(e) }; }
    await sleep(2000 * (i + 1));
  }
  return last;
}
const locs = (xml) => [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].trim());

const problems = [];
const index = await get(`${SITE}/sitemap-index.xml`);
if (index.status !== 200) { console.error(`sitemap-index.xml returned ${index.status}`); process.exit(1); }
let urls = [];
for (const sm of locs(index.body)) {
  const r = await get(sm);
  if (r.status !== 200) problems.push(`${sm} returned ${r.status}`);
  else urls.push(...locs(r.body));
}
urls = [...new Set([`${SITE}/`, ...urls])];

// Guides scheduled for today must be in the sitemap and live.
const today = new Date().toISOString().slice(0, 10);
const dir = 'src/content/articles';
for (const f of readdirSync(dir).filter((f) => f.endsWith('.md') && !f.startsWith('_'))) {
  const fm = readFileSync(`${dir}/${f}`, 'utf8').split('---')[1] || '';
  const pub = fm.match(/^published:\s*(\S+)/m)?.[1];
  if (pub === today && !/^draft:\s*true/m.test(fm)) {
    const u = `${SITE}/${f.replace(/\.md$/, '')}/`;
    if (!urls.includes(u)) { problems.push(`${u} is due today but missing from the sitemap`); urls.push(u); }
  }
}

let checked = 0;
const queue = [...urls];
async function worker() {
  while (queue.length) {
    const u = queue.shift();
    const r = await get(u);
    checked++;
    if (r.status !== 200) problems.push(`${u} returned ${r.status}`);
    else if (!/<title>[^<]{3,}<\/title>/i.test(r.body)) problems.push(`${u} has no <title> (blank or broken page)`);
    else if (r.body.length < 2000) problems.push(`${u} is only ${r.body.length} bytes (likely broken)`);
  }
}
await Promise.all(Array.from({ length: 4 }, worker));

if (problems.length) {
  console.error(`Live check FAILED on ${SITE}: ${problems.length} problem(s) across ${checked} page(s)`);
  for (const p of problems) console.error(`  ${p}`);
  process.exit(1);
}
console.log(`Live check passed: ${checked} page(s) on ${SITE} returned 200 with content.`);
