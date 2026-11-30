// Structured data (JSON-LD) shared by every page. Answer engines (Google AI Overviews,
// ChatGPT search, Perplexity, Copilot) read these to work out who wrote a page, what it
// covers and which items it compares. Keep every field true: no ratings, no reviews,
// no "tested" claims. Cole Garrison does not test products, so we never emit Review,
// AggregateRating or Product markup. Comparisons are an ItemList of names only.

export const SITE_NAME = 'GarageRecoveryLab';
export const AUTHOR = 'Cole Garrison';
const AUTHOR_BIO = 'Pen name of the owner of GarageRecoveryLab. Trains seven days a week and uses the electric sauna at a commercial gym four or more times a week after training, after years of training in a home gym. Has not tested the products reviewed on this site.';

const abs = (site: URL | string, path: string) => new URL(path, site).toString();
export const ids = (site: URL | string) => ({
  org: abs(site, '/#organization'),
  website: abs(site, '/#website'),
  author: abs(site, '/about/#author'),
});

export const organization = (site: URL | string) => ({
  '@context': 'https://schema.org',
  '@type': 'Organization',
  '@id': ids(site).org,
  name: SITE_NAME,
  url: abs(site, '/'),
  logo: abs(site, '/favicon.svg'),
});

export const website = (site: URL | string) => ({
  '@context': 'https://schema.org',
  '@type': 'WebSite',
  '@id': ids(site).website,
  name: SITE_NAME,
  url: abs(site, '/'),
  inLanguage: 'en-US',
  publisher: { '@id': ids(site).org },
});

// The full author entity lives on /about/; articles point at it by @id.
export const authorPerson = (site: URL | string) => ({
  '@context': 'https://schema.org',
  '@type': 'Person',
  '@id': ids(site).author,
  name: AUTHOR,
  url: abs(site, '/about/'),
  description: AUTHOR_BIO,
  worksFor: { '@id': ids(site).org },
});

export const authorRef = (site: URL | string, name: string) =>
  name === AUTHOR
    ? { '@type': 'Person', '@id': ids(site).author, name, url: abs(site, '/about/') }
    : { '@type': 'Person', name };

export const breadcrumbs = (site: URL | string, trail: { name: string; path: string }[]) => ({
  '@context': 'https://schema.org',
  '@type': 'BreadcrumbList',
  itemListElement: trail.map((t, i) => ({ '@type': 'ListItem', position: i + 1, name: t.name, item: abs(site, t.path) })),
});

// The products a roundup or versus page compares, in page order. Names only, on purpose.
export const itemList = (name: string, items: string[]) => ({
  '@context': 'https://schema.org',
  '@type': 'ItemList',
  name,
  numberOfItems: items.length,
  itemListElement: items.map((n, i) => ({ '@type': 'ListItem', position: i + 1, name: n })),
});
