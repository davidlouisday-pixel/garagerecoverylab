// Checks the built site in dist/ before a PR can merge. Run after `npm run build`.
// Fails if any internal link, image or script points at a file the build did not produce,
// if a page in the sitemap is missing, or if a page has no <title> or <h1>.
// Usage: node scripts/check-dist.mjs [distDir]
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const dist = process.argv[2] || 'dist';
if (!existsSync(join(dist, 'index.html'))) {
  console.error(`No ${dist}/index.html. Run npm run build first.`);
  process.exit(1);
}
const idx = readFileSync(join(dist, 'sitemap-index.xml'), 'utf8');
const origin = new URL(idx.match(/<loc>([^<]+)<\/loc>/)[1]).origin;

const walk = (d) => readdirSync(d).flatMap((f) => {
  const p = join(d, f);
  return statSync(p).isDirectory() ? walk(p) : [p];
});
const pages = walk(dist).filter((f) => f.endsWith('.html'));

// Paths served by code, not files (OutagePowerLab's lead form API) and Cloudflare's own paths.
const skip = /^\/(api\/|cdn-cgi\/|404\/$)/;

function exists(path) {
  let p;
  try { p = decodeURIComponent(path); } catch { p = path; }
  const f = join(dist, p);
  if (p.endsWith('/')) return existsSync(join(f, 'index.html'));
  return (existsSync(f) && statSync(f).isFile()) || existsSync(join(f, 'index.html')) || existsSync(f + '.html');
}

const problems = [];
for (const file of pages) {
  const html = readFileSync(file, 'utf8');
  const page = '/' + relative(dist, file).replace(/index\.html$/, '');
  if (!/<title>[^<\s][^<]*<\/title>/.test(html)) problems.push(`${page}: empty or missing <title>`);
  if (!/<h1[\s>]/.test(html) && !/^\/(404\.html|links\/)$/.test(page)) problems.push(`${page}: no <h1>`);
  const refs = new Set();
  for (const m of html.matchAll(/\s(?:href|src)="([^"]+)"/g)) refs.add(m[1].replace(/&amp;/g, '&'));
  for (const m of html.matchAll(/\ssrcset="([^"]+)"/g)) for (const part of m[1].split(',')) refs.add(part.trim().split(/\s+/)[0]);
  for (let ref of refs) {
    if (ref.startsWith(origin)) ref = ref.slice(origin.length) || '/';
    if (!ref.startsWith('/') || ref.startsWith('//')) continue; // external, mailto, tel, #anchor, data:
    const path = ref.split(/[?#]/)[0];
    if (!path || skip.test(path)) continue;
    if (!exists(path)) problems.push(`${page}: broken link ${ref}`);
  }
}

// Every URL in the sitemap must be a page we built.
const maps = walk(dist).filter((f) => /sitemap-\d+\.xml$/.test(f));
let sitemapUrls = 0;
for (const m of maps) {
  for (const [, loc] of readFileSync(m, 'utf8').matchAll(/<loc>([^<]+)<\/loc>/g)) {
    sitemapUrls++;
    const path = new URL(loc).pathname;
    if (!exists(path)) problems.push(`sitemap lists ${loc} but the build has no such page`);
  }
}
if (sitemapUrls < 5) problems.push(`sitemap has only ${sitemapUrls} URLs, expected the whole site`);

if (problems.length) {
  console.error(problems.slice(0, 100).join('\n'));
  console.error(`\n${problems.length} problem(s) in ${dist}.`);
  process.exit(1);
}
console.log(`dist OK: ${pages.length} pages, ${sitemapUrls} sitemap URLs, no broken internal links.`);
