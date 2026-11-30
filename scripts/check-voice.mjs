// Flags AI-writing tells in guides. See VOICE.md.
// Usage: node scripts/check-voice.mjs [--strict] [--require-review] [files...]
// Default: every article, warnings only. --strict exits 1 on any hard error
// (dashes, banned phrases, third-person author, shared openers, repeated headings).
import { readFileSync, readdirSync } from 'node:fs';
import { join, basename } from 'node:path';

const DIR = 'src/content/articles';
const args = process.argv.slice(2);
const strict = args.includes('--strict');
const requireReview = args.includes('--require-review') || process.env.REQUIRE_REVIEW === '1';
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

// Evidence rules (VOICE.md "Evidence rules" and "Who Cole is"). Cole never tests products and has
// only the first-hand facts listed in VOICE.md, so claims of testing or ownership are hard errors.
const TESTING = /\b(I|we) (tested|have tested|put .{1,30} through|ran .{1,20} tests?)\b|\b(our|my) (testing|tests|test results|hands-on testing)\b|\bafter (testing|weeks of use)\b|\bin our lab\b/i;
const FIRST_HAND = [
  'my (home |own |backyard |garage )?(sauna|hot tub|cold plunge|plunge|massage chair|swim spa)\\b(?! at (the|my) gym)',
  'when I (installed|bought|built) (my|a|the)',
  'I (own|bought) (a|an|the) (sauna|hot tub|cold plunge|massage chair)',
  'my (wife|husband|kids|son|daughter|family|neighbor)'
].map((r) => new RegExp(r, 'i'));
const VAGUE = /\b(studies (show|suggest|have shown|prove)|research (shows|suggests|proves|has shown)|experts (say|agree|recommend)|scientists (say|agree)|it is (well )?known that|doctors recommend)\b/i;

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

  // Evidence: no testing claims, no invented first-hand facts, no unnamed "studies show".
  const sentencesText = prose.replace(/^(\||#).*$/gm, ' ').split(/(?<=[.!?])\s+/);
  for (const s of sentencesText) {
    if (/\b(not|never|none|haven't|hasn't|didn't|don't|no)\b/i.test(s) || /\bgym\b|\b(guide|article|page|calculator)\b/i.test(s)) continue;
    if (TESTING.test(s)) report(f, 'error', `claims hands-on testing: "${s.trim().slice(0, 80)}"`);
    for (const r of FIRST_HAND) if (r.test(s)) report(f, 'error', `first-hand claim not on the VOICE.md list: "${s.trim().slice(0, 80)}"`);
  }
  for (const s of (front.replace(/^(title|description):.*$/gm, '') + '\n' + body.replace(/^(\||#).*$/gm, ' ')).split(/(?<=[.!?"])\s+/)) {
    if (!VAGUE.test(s) || /what the (research|studies)/i.test(s)) continue;
    const named = /\]\(http|\b(19|20)\d\d\b|\b[A-Z][a-z]+ (et al|University|Clinic|College|Institute|Association|Review)|\b(CDC|NIH|FDA|CPSC|NFPA|EIA|DOE|Cochrane|Mayo|Cleveland|Harvard|JAMA|BMJ|ACP)\b/.test(s);
    if (!named) report(f, 'warn', `unnamed source ("studies show"): name the study, body or year in the same sentence: "${s.trim().slice(0, 70)}"`);
  }
  const sourcesSection = (raw.match(/^## Sources[\s\S]*$/m) || [''])[0];
  const sourceLinks = (sourcesSection.match(/\]\(https?:\/\//g) || []).length;
  if (!sourcesSection) report(f, 'error', 'no ## Sources section');
  else if (sourceLinks < 2) report(f, 'error', `${sourceLinks} linked source(s); link at least 2 so readers can check the claims`);

  // Human review gate (VOICE.md "Human review"). A guide counts as reviewed when its front matter
  // has a review block with the reviewer, date and what the reviewer added or changed.
  const reviewed = /^review:\s*\n(\s+\w+:.*\n)*?\s+by:\s*\S/m.test(front) && /^\s+added:\s*\S/m.test(front);
  if (!reviewed) report(f, requireReview ? 'error' : 'warn', 'no human review recorded (review: by / date / added)');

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
