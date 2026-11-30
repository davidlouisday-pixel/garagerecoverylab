// /llms.txt: a plain-text map of the site for AI assistants (proposed standard, llmstxt.org).
// Unproven as a ranking signal, but free. Lists every live guide with its one-line answer.
import { getCollection } from 'astro:content';
import { isLive } from '../data/live';
import { categories } from '../data/categories';

export async function GET(context) {
  const site = context.site;
  const live = (await getCollection('articles', ({ data }) => isLive(data)))
    .sort((a, b) => a.data.title.localeCompare(b.data.title));
  const line = (a) => `- [${a.data.title}](${new URL(`/${a.id}/`, site)}): ${a.data.quickAnswer}`;
  const sections = categories
    .map((c) => ({ c, items: live.filter((a) => a.data.category === c.key) }))
    .filter((s) => s.items.length)
    .map((s) => `## ${s.c.title}\n\n${s.items.map(line).join('\n')}`);
  const body = `# GarageRecoveryLab

> Independent buying and how-to guides for home saunas, cold plunges, hot tubs, massage chairs and garage gyms. Written by Cole Garrison (pen name of the site owner), who uses a gym sauna 4+ times a week. He has not tested the products listed; product picks rest on spec sheets, manuals and owner reviews from many sources, and health claims cite published studies. Each guide links its sources.

## About

- [About and author](${new URL('/about/', site)})
- [How we research](${new URL('/how-we-test/', site)})
- [Affiliate disclosure](${new URL('/affiliate-disclosure/', site)})

## Tools

- [Sauna heater size calculator](${new URL('/sauna-heater-size-calculator/', site)})
- [Sauna running cost calculator](${new URL('/sauna-running-cost-calculator/', site)})

${sections.join('\n\n')}
`;
  return new Response(body, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
}
