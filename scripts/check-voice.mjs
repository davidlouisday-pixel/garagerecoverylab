// Flags AI-writing tells in guides. See VOICE.md.
// Usage: node scripts/check-voice.mjs [--strict] [files...]
// Default: every article, warnings only. --strict exits 1 on any hard error
// (dashes, banned phrases, third-person author, shared openers, repeated headings).
import { readFileSync, readdirSync } from 'node:fs';
import { join, basename } from 'node:path';

const DIR = 'src/content/articles';
const args = process.argv.slice(2);
const strict = args.includes('--strict');
let files = args.filter((a) => !a.startsWith('--'));
if (!files.length) files = readdirSync(DIR).filter((f) => f.endsWith('.md') && !f.startsWith('_')).map((f) => join(DIR, f));

const BANNED = [
  'delve', 'dive in', "let's dive", "in today's", 'when it comes to', "it's worth noting", 'it is worth noting',
  "it's important to note", 'it is important to note', 'game-changer', 'game changer', 'unlock', 'elevate', 'seamless',
  'robust', 'comprehensive', 'ultimate guide', "whether you're a", 'look no further', 'in conclusion',
  'at the end of the day', 'the bottom line', 'bottom line', 'key takeaway', 'plays a crucial role', 'plays a vital role',
  'plays a key role', 'tapestry', 'testament to', 'realm', 'embark', 'journey', 'boasts', 'nestled', 'peace of mind',
  'furthermore', 'moreover', 'treat yourself', 'you deserve', 'transform your', 'may potentially', 'can help to support',
];
const SHARED_OPENERS = [/^this guide (is based on|uses|pulls together|combines|summarizes|explains|shows)/i];
const BANNED_HEADINGS = [/^the short (answer|version)$/i, /^bottom line$/i, /^conclusion$/i, /^overview$/i, /^cole's /i];

let errors = 0, warnings = 0;
const headingCount = new Map();
const report = (f, level, msg) => {
  if (level === 'error') errors++; else warnings++;
  console.log(`${level === 'error' ? 'ERROR' : 'warn '} ${basename(f)}: ${msg}`);
};

for (const f of files) {
  const raw = readFileSync(f, 'utf8');
  const parts = raw.split(/^---$/m);
  const front = parts[1] ?? '';
  let body = parts.slice(2).join('---');
  body = body.replace(/^## Sources[\s\S]*$/m, '');
  const prose = body.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1');

  for (const [ch, name] of [['—', 'em-dash'], ['–', 'en-dash']]) {
    const n = (raw.match(new RegExp(ch, 'g')) || []).length;
    if (n) report(f, 'error', `${n} ${name}(es)`);
  }
  const lower = (front + '\n' + prose).toLowerCase();
  for (const p of BANNED) {
    const n = lower.split(p).length - 1;
    if (n) report(f, 'error', `banned phrase "${p}" x${n}`);
  }
  if (/\bCole (uses|trains|has|does|is|says|sits|trained|goes|prefers|likes|takes|found|writes)\b/.test(prose))
    report(f, 'error', 'refers to Cole in the third person; write as "I"');

  const first = prose.split('\n').map((l) => l.trim()).find((l) => l && !l.startsWith('#') && !l.startsWith('|') && !l.startsWith('<'));
  if (first && SHARED_OPENERS.some((r) => r.test(first))) report(f, 'error', `template opener: "${first.slice(0, 60)}..."`);

  // Answer-engine readiness (AEO/GEO). See VOICE.md, "Answers that AI can quote".
  const qa = (front.match(/^quickAnswer:\s*"?(.*?)"?\s*$/m) || [])[1] || '';
  const qaWords = qa.split(/\s+/).filter(Boolean).length;
  if (!qa) report(f, 'error', 'missing quickAnswer');
  else if (qaWords > 75) report(f, 'warn', `quickAnswer is ${qaWords} words; keep it to 75 or fewer so it can be quoted whole`);
  else if (qaWords < 20) report(f, 'warn', `quickAnswer is only ${qaWords} words; give the number or verdict and the main condition`);
  if (/^(it depends|there are (many|several)|when it comes|many people)/i.test(qa)) report(f, 'warn', 'quickAnswer should open with the answer itself, not a hedge');
  const faqN = (front.match(/^\s*-\s*q:/gm) || []).length;
  if (faqN < 3) report(f, 'warn', `${faqN} FAQ entries; add 3 to 6 real follow-up questions`);
  const comparison = /^type:\s*(roundup|versus)\b/m.test(front);
  const hasProducts = /^products:\s*\n\s+-/m.test(front);
  if (comparison && !hasProducts && !/^\|.*\|\s*$/m.test(body)) report(f, 'warn', 'comparison page with no side-by-side table');

  const heads = [...body.matchAll(/^## (.+)$/gm)].map((m) => m[1].trim());
  for (const h of heads) {
    if (BANNED_HEADINGS.some((r) => r.test(h))) report(f, 'error', `generic heading "## ${h}"`);
    headingCount.set(h.toLowerCase(), (headingCount.get(h.toLowerCase()) || 0) + 1);
  }

  // Rhythm: sentence length variation and section length variation.
  const sentences = prose.replace(/^[#|>-].*$/gm, ' ').split(/(?<=[.!?])\s+/).map((s) => s.split(/\s+/).filter(Boolean).length).filter((n) => n > 2);
  if (sentences.length > 10) {
    const mean = sentences.reduce((a, b) => a + b, 0) / sentences.length;
    const sd = Math.sqrt(sentences.reduce((a, b) => a + (b - mean) ** 2, 0) / sentences.length);
    if (sd / mean < 0.45) report(f, 'warn', `sentence lengths too uniform (cv ${(sd / mean).toFixed(2)})`);
  }
  const iCount = (prose.match(/\b(I|I'm|I've|I'd|my|me)\b/g) || []).length;
  if (iCount === 0) report(f, 'warn', 'no first-person voice at all');
  const triads = (prose.match(/\b\w+, \w+,? and \w+\b/g) || []).length;
  const words = prose.split(/\s+/).length;
  if (triads > Math.max(3, words / 250)) report(f, 'warn', `${triads} three-item lists; vary them`);
}

for (const [h, n] of headingCount) if (n >= 5 && h !== 'sources' && files.length > 5)
  console.log(`warn  site-wide: heading "## ${h}" appears in ${n} guides; vary it`);

console.log(`\n${errors} error(s), ${warnings} warning(s) across ${files.length} file(s).`);
if (strict && errors) process.exit(1);
