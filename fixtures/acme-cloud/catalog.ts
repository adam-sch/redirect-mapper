/**
 * Deterministic content for the fictional "Acme Cloud" demo site. Every entry
 * knows its path on the old site and on the new site (or null when the page
 * was dropped), so later mapping tests have a ground truth.
 *
 * All names, products, customers and posts are invented sample data.
 */

export type Scale = 'full' | 'small';

export type Section =
  | 'home'
  | 'product'
  | 'solution'
  | 'blog'
  | 'blog-category'
  | 'whitepaper'
  | 'webinar'
  | 'case-study'
  | 'docs'
  | 'company'
  | 'career'
  | 'press'
  | 'legal'
  | 'locale'
  | 'misc';

export interface CatalogEntry {
  readonly section: Section;
  readonly title: string;
  /** Path on the old site, or null when the page only exists on the new site. */
  readonly oldPath: string | null;
  /** Path on the new site, or null when the page was dropped in the relaunch. */
  readonly newPath: string | null;
  /** Title on the new site when it changed. */
  readonly newTitle?: string;
  readonly lastmod?: string;
}

interface Counts {
  readonly products: number;
  readonly industries: number;
  readonly useCases: number;
  readonly posts: number;
  readonly categories: number;
  readonly whitepapers: number;
  readonly webinars: number;
  readonly caseStudies: number;
  readonly docSections: number;
  readonly docPages: number;
  readonly jobs: number;
  readonly pressReleases: number;
  readonly localeProducts: number;
}

const COUNTS: Record<Scale, Counts> = {
  full: {
    products: 12,
    industries: 8,
    useCases: 8,
    posts: 750,
    categories: 8,
    whitepapers: 40,
    webinars: 30,
    caseStudies: 30,
    docSections: 10,
    docPages: 20,
    jobs: 12,
    pressReleases: 24,
    localeProducts: 11,
  },
  small: {
    products: 3,
    industries: 2,
    useCases: 2,
    posts: 12,
    categories: 2,
    whitepapers: 2,
    webinars: 3,
    caseStudies: 2,
    docSections: 2,
    docPages: 2,
    jobs: 1,
    pressReleases: 2,
    localeProducts: 2,
  },
};

const PRODUCTS = [
  ['Edge Cache', 'Content Delivery'],
  ['Object Storage', null],
  ['Managed Postgres', null],
  ['Serverless Functions', null],
  ['Load Balancer', null],
  ['Private Network', null],
  ['Observability', null],
  ['Secrets Vault', null],
  ['Container Registry', null],
  ['Kubernetes Engine', null],
  ['Queue Service', null],
  ['Block Storage', null],
] as const;

const INDUSTRIES = [
  'Fintech',
  'Healthcare',
  'Retail',
  'Media',
  'Gaming',
  'Public Sector',
  'Education',
  'Manufacturing',
];
const USE_CASES = [
  'Website Acceleration',
  'Data Backup',
  'Disaster Recovery',
  'CI/CD Pipelines',
  'Machine Learning',
  'SaaS Platforms',
  'IoT Telemetry',
  'Analytics',
];
const CATEGORIES = [
  'Engineering',
  'Product News',
  'Security',
  'Customers',
  'Tutorials',
  'Culture',
  'Performance',
  'Events',
];
const DOC_SECTIONS = [
  'Getting Started',
  'Storage',
  'Networking',
  'Databases',
  'Compute',
  'Security',
  'Billing',
  'API Reference',
  'CLI',
  'Migrations',
];
const ADJECTIVES = [
  'Faster',
  'Simpler',
  'Safer',
  'Cheaper',
  'Smarter',
  'Quieter',
  'Leaner',
  'Sturdier',
  'Clearer',
  'Calmer',
];
const TOPICS = [
  'Deploys',
  'Backups',
  'Caching',
  'Queries',
  'Pipelines',
  'Dashboards',
  'Alerts',
  'Certificates',
  'Migrations',
  'Cold Starts',
  'Failovers',
  'Audits',
  'Builds',
  'Rollouts',
];
const ANGLES = [
  'What We Learned',
  'A Practical Guide',
  'Five Common Mistakes',
  'Behind the Scenes',
  'Notes From the Field',
  'A Checklist',
  'Questions to Ask',
];
const JOBS = [
  'Senior Platform Engineer',
  'Site Reliability Engineer',
  'Product Designer',
  'Developer Advocate',
  'Technical Writer',
  'Support Engineer',
  'Security Engineer',
  'Data Engineer',
  'Engineering Manager',
  'Solutions Architect',
  'Frontend Engineer',
  'Account Executive',
];

export function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

/** Builds the catalog. Output depends only on `scale`. */
export function buildCatalog(scale: Scale): CatalogEntry[] {
  const counts = COUNTS[scale];
  const entries: CatalogEntry[] = [];
  const add = (entry: CatalogEntry): void => {
    entries.push(entry);
  };

  add({ section: 'home', title: 'Acme Cloud', oldPath: '/', newPath: '/' });
  add({ section: 'misc', title: 'Pricing', oldPath: '/pricing', newPath: '/pricing' });

  // Products: an overview page and three sub-pages each. The FAQ pages were
  // folded into the overview on the new site, so they have no counterpart.
  add({ section: 'product', title: 'Products', oldPath: '/products/', newPath: '/platform' });
  for (const [name, renamed] of PRODUCTS.slice(0, counts.products)) {
    const slug = slugify(name);
    const newSlug = slugify(renamed ?? name);
    const dropped = name === 'Queue Service';
    const newBase = dropped ? null : `/platform/${newSlug}`;
    add({
      section: 'product',
      title: name,
      oldPath: `/products/${slug}`,
      newPath: newBase,
      ...(renamed ? { newTitle: renamed } : {}),
    });
    add({
      section: 'product',
      title: `${name} Features`,
      oldPath: `/products/${slug}/features`,
      newPath: newBase && `${newBase}/features`,
    });
    add({
      section: 'product',
      title: `${name} Integrations`,
      oldPath: `/products/${slug}/integrations`,
      newPath: newBase && `${newBase}/integrations`,
    });
    add({
      section: 'product',
      title: `${name} FAQ`,
      oldPath: `/products/${slug}/faq`,
      newPath: null,
    });
  }

  add({ section: 'solution', title: 'Solutions', oldPath: '/solutions/', newPath: '/industries' });
  for (const name of INDUSTRIES.slice(0, counts.industries)) {
    const slug = slugify(name);
    add({
      section: 'solution',
      title: `Acme Cloud for ${name}`,
      oldPath: `/solutions/${slug}`,
      newPath: `/industries/${slug}`,
    });
  }
  for (const name of USE_CASES.slice(0, counts.useCases)) {
    const slug = slugify(name);
    add({
      section: 'solution',
      title: name,
      oldPath: `/solutions/${slug}`,
      newPath: `/use-cases/${slug}`,
    });
  }

  // Blog: dated URLs on the old site, flat URLs on the new one. Posts from
  // 2019 were not migrated.
  add({ section: 'blog', title: 'Blog', oldPath: '/blog/', newPath: '/resources/blog' });
  for (const name of CATEGORIES.slice(0, counts.categories)) {
    const slug = slugify(name);
    add({
      section: 'blog-category',
      title: `${name} posts`,
      oldPath: `/blog/category/${slug}`,
      newPath: `/resources/blog/topic/${slug}`,
    });
  }
  const usedSlugs = new Set<string>();
  for (let i = 0; i < counts.posts; i++) {
    // Each index gets its own adjective, topic and angle combination (980 in
    // all), so post titles are unique, as they are on a real blog.
    const adjective = ADJECTIVES[i % ADJECTIVES.length] ?? '';
    const topic = TOPICS[Math.floor(i / ADJECTIVES.length) % TOPICS.length] ?? '';
    const angle = ANGLES[Math.floor(i / (ADJECTIVES.length * TOPICS.length)) % ANGLES.length] ?? '';
    const title = `${adjective} ${topic}: ${angle}`;
    let slug = slugify(title);
    if (usedSlugs.has(slug)) slug = `${slug}-${i}`;
    usedSlugs.add(slug);
    const monthIndex = Math.floor((i * 84) / counts.posts);
    const year = 2019 + Math.floor(monthIndex / 12);
    const month = (monthIndex % 12) + 1;
    const day = (i % 27) + 1;
    add({
      section: 'blog',
      title,
      oldPath: `/blog/${year}/${pad(month)}/${slug}`,
      newPath: year === 2019 ? null : `/resources/blog/${slug}`,
      lastmod: `${year}-${pad(month)}-${pad(day)}`,
    });
  }

  // A post with a non-ASCII slug, stored percent-encoded as it appears in URLs.
  add({
    section: 'blog',
    title: 'Café launch notes',
    oldPath: '/blog/2022/05/caf%C3%A9-launch-notes',
    newPath: '/resources/blog/cafe-launch-notes',
    lastmod: '2022-05-12',
  });

  add({ section: 'misc', title: 'Resources', oldPath: '/resources/', newPath: '/resources' });
  for (let i = 0; i < counts.whitepapers; i++) {
    const title = `The ${TOPICS[i % TOPICS.length] ?? ''} Handbook, Volume ${i + 1}`;
    const slug = slugify(title);
    add({
      section: 'whitepaper',
      title,
      oldPath: `/resources/whitepapers/${slug}`,
      newPath: `/resources/guides/${slug}`,
    });
  }
  for (let i = 0; i < counts.webinars; i++) {
    // Every fifth webinar reuses the same generic title: a duplicate-title trap.
    const title =
      i % 5 === 0
        ? 'Acme Cloud Live'
        : `Webinar: ${TOPICS[(i * 2) % TOPICS.length] ?? ''} in Practice`;
    const slug = `${slugify(title)}-${i + 1}`;
    add({
      section: 'webinar',
      title,
      oldPath: `/resources/webinars/${slug}`,
      newPath: `/resources/webinars/${slug}`,
    });
  }
  for (let i = 0; i < counts.caseStudies; i++) {
    const industry = INDUSTRIES[i % INDUSTRIES.length] ?? '';
    const topic = TOPICS[(i * 7) % TOPICS.length] ?? '';
    const title = `Sample case study: a ${industry.toLowerCase()} team speeds up ${topic.toLowerCase()} (${i + 1})`;
    const slug = slugify(`${industry} ${topic} ${i + 1}`);
    add({
      section: 'case-study',
      title,
      oldPath: `/resources/case-studies/${slug}`,
      newPath: `/customers/${slug}`,
    });
  }

  // Docs keep their paths but drop the trailing slash on the new site.
  for (const sectionName of DOC_SECTIONS.slice(0, counts.docSections)) {
    const section = slugify(sectionName);
    add({
      section: 'docs',
      title: `${sectionName} documentation`,
      oldPath: `/docs/${section}/`,
      newPath: `/docs/${section}`,
    });
    for (let page = 0; page < counts.docPages; page++) {
      const title =
        page === 0
          ? 'Quickstart'
          : `${TOPICS[(page + section.length) % TOPICS.length] ?? ''} ${page}`;
      const slug = slugify(title);
      add({
        section: 'docs',
        title: `${sectionName}: ${title}`,
        oldPath: `/docs/${section}/${slug}/`,
        newPath: `/docs/${section}/${slug}`,
      });
    }
  }

  add({ section: 'company', title: 'Company', oldPath: '/company/', newPath: '/about' });
  add({ section: 'company', title: 'About Us', oldPath: '/company/about-us', newPath: '/about' });
  add({
    section: 'company',
    title: 'Leadership',
    oldPath: '/company/leadership',
    newPath: '/about/leadership',
  });
  add({ section: 'company', title: 'Careers', oldPath: '/company/careers', newPath: '/careers' });
  for (const job of JOBS.slice(0, counts.jobs)) {
    const slug = slugify(job);
    add({
      section: 'career',
      title: job,
      oldPath: `/company/careers/${slug}`,
      newPath: `/careers/${slug}`,
    });
  }
  for (let i = 0; i < counts.pressReleases; i++) {
    const product = PRODUCTS[i % PRODUCTS.length]?.[0] ?? '';
    const title = `Acme Cloud announces ${product} update ${i + 1}`;
    const slug = slugify(title);
    add({
      section: 'press',
      title,
      oldPath: `/company/press/${slug}`,
      newPath: `/newsroom/${slug}`,
    });
  }
  add({ section: 'company', title: 'Contact', oldPath: '/company/contact', newPath: '/contact' });

  for (const name of [
    'Privacy Policy',
    'Terms of Service',
    'Cookie Policy',
    'Data Processing Addendum',
  ]) {
    const slug =
      { 'Privacy Policy': 'privacy', 'Terms of Service': 'terms', 'Cookie Policy': 'cookies' }[
        name
      ] ?? 'dpa';
    add({ section: 'legal', title: name, oldPath: `/legal/${slug}`, newPath: `/legal/${slug}` });
  }

  // German pages: /de/ on the old site, /de-de/ on the new one.
  add({ section: 'locale', title: 'Acme Cloud Deutschland', oldPath: '/de/', newPath: '/de-de' });
  for (const [name, renamed] of PRODUCTS.slice(0, counts.localeProducts)) {
    add({
      section: 'locale',
      title: `${name} (Deutsch)`,
      oldPath: `/de/products/${slugify(name)}`,
      newPath: name === 'Queue Service' ? null : `/de-de/platform/${slugify(renamed ?? name)}`,
    });
  }
  add({
    section: 'locale',
    title: 'Über uns',
    oldPath: '/de/company/about-us',
    newPath: '/de-de/about',
  });

  // Pages that only exist on the new site.
  add({ section: 'misc', title: 'Changelog', oldPath: null, newPath: '/changelog' });
  add({ section: 'misc', title: 'Trust Center', oldPath: null, newPath: '/trust' });

  return entries;
}
