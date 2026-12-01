// Finds template sameness and copied passages, inside this site and across our other sites.
// Google's scaled content abuse policy targets many pages that add little value and share one
// pattern; three sites under one author with the same skeleton is that footprint. See VOICE.md.
//
// Usage: node scripts/check-originality.mjs [--strict] [--against dir ...] [files...]
// With no files, checks every guide. Sibling sites are found automatically when their repos sit
// next to this one (../garagerecoverylab, ../outagepowerlab, ../robotchorelab); --against adds more.
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, basename, resolve } from 'node:path';

const DIR = 'src/content/articles';
const SIBLINGS = ['garagerecoverylab', 'outagepowerlab', 'robotchorelab'];
const args = process.argv.slice(2);
const strict = args.includes('--strict');
const against = [];
const files = [];
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--against') against.push(args[++i]);
  else if (!args[i].startsWith('--')) files.push(args[i]);
}

const here = resolve('.');
const siteOf = (p) => (resolve(p).startsWith(here) ? basename(here) : basename(resolve(p, '../../../..')));
const listDir = (d) => readdirSync(d).filter((f) => f.endsWith('.md') && !f.startsWith('_')).map((f) => join(d, f));
const corpusDirs = [DIR];
for (const s of SIBLINGS) {
  const d = resolve('..', s, DIR);
  if (s !== basename(here) && existsSync(d)) corpusDirs.push(d);
}
for (const d of against) if (existsSync(d)) corpusDirs.push(d);
const corpus = [...new Set(corpusDirs.flatMap(listDir).map((p) => resolve(p)))];
const targets = (files.length ? files : listDir(DIR)).map((p) => resolve(p));

// Plain prose: no front matter, no Sources list, no tables, no link targets, no markdown marks.
function load(p) {
  const raw = readFileSync(p, 'utf8');
  const parts = raw.split(/^---$/m);
  let body = parts.slice(2).join('---').replace(/^## Sources[\s\S]*$/m, '');
  const heads = [...body.matchAll(/^#{2,3} (.+)$/gm)].map((m) => m[1].trim().toLowerCase());
  body = body
    .replace(/^\|.*$/gm, ' ')
    .replace(/^#{1,6} .*$/gm, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[*_`>]/g, ' ');
  const first = body.split('\n').map((l) => l.trim()).find((l) => l && !l.startsWith('<') && !l.startsWith('-'));
  const words = body.toLowerCase().replace(/[^a-z0-9$%' ]+/g, ' ').split(/\s+/).filter(Boolean);
  const sentences = body.split(/(?<=[.!?])\s+/).map((s) => s.replace(/\s+/g, ' ').trim().toLowerCase())
    .filter((s) => s.split(' ').length >= 9);
  const opener = (first || '').toLowerCase().split(/\s+/).slice(0, 6).join(' ');
  return { p, site: siteOf(p), name: basename(p), heads, words, sentences, opener };
}
const shingles = (w, n = 6) => {
  const s = new Set();
  for (let i = 0; i + n <= w.length; i++) s.add(w.slice(i, i + n).join(' '));
  return s;
};

const docs = corpus.map(load);
for (const d of docs) d.sh = shingles(d.words);
const byPath = new Map(docs.map((d) => [d.p, d]));
const sentenceIndex = new Map();
for (const d of docs) for (const s of new Set(d.sentences)) {
  if (!sentenceIndex.has(s)) sentenceIndex.set(s, []);
  sentenceIndex.get(s).push(d);
}

let errors = 0, warnings = 0;
const report = (d, level, msg) => {
  if (level === 'error') errors++; else warnings++;
  console.log(`${level === 'error' ? 'ERROR' : 'warn '} ${d.site}/${d.name}: ${msg}`);
};

// Thresholds: share of this page's 6-word runs that also appear in one other page.
const SAME_SITE = { warn: 0.08, error: 0.15 };
const CROSS_SITE = { warn: 0.04, error: 0.08 };

for (const t of targets) {
  const d = byPath.get(t) || load(t);
  if (!d.sh) d.sh = shingles(d.words);
  if (d.sh.size < 50) continue;
  for (const o of docs) {
    if (o.p === d.p) continue;
    let hit = 0;
    for (const s of d.sh) if (o.sh.has(s)) hit++;
    const share = hit / d.sh.size;
    const cross = o.site !== d.site;
    const lim = cross ? CROSS_SITE : SAME_SITE;
    if (share >= lim.warn)
      report(d, share >= lim.error ? 'error' : 'warn', `${Math.round(share * 100)}% of its 6-word phrases also appear in ${cross ? o.site + '/' : ''}${o.name}`);
  }
  for (const s of new Set(d.sentences)) {
    const others = (sentenceIndex.get(s) || []).filter((o) => o.p !== d.p);
    if (!others.length) continue;
    const cross = others.some((o) => o.site !== d.site);
    report(d, cross ? 'error' : 'warn', `sentence also in ${others.map((o) => (o.site !== d.site ? o.site + '/' : '') + o.name).join(', ')}: "${s.slice(0, 70)}..."`);
  }
  const sameOpen = docs.filter((o) => o.p !== d.p && d.opener && o.opener === d.opener);
  if (sameOpen.length) report(d, 'warn', `opens with the same six words as ${sameOpen.map((o) => o.site + '/' + o.name).join(', ')}`);
}

// Footprints: the same heading or opener used on more than one site.
const headSites = new Map();
for (const d of docs) for (const h of new Set(d.heads)) {
  if (h === 'sources') continue;
  if (!headSites.has(h)) headSites.set(h, new Set());
  headSites.get(h).add(d.site);
}
for (const [h, sites] of headSites) if (sites.size > 1) {
  warnings++;
  console.log(`warn  cross-site: heading "${h}" is used on ${[...sites].join(' and ')}`);
}

const sites = [...new Set(docs.map((d) => d.site))];
console.log(`\n${errors} error(s), ${warnings} warning(s). Checked ${targets.length} guide(s) against ${docs.length} on ${sites.join(', ')}.`);
if (strict && errors) process.exit(1);
