import { MANUAL_SECTIONS, ManualSection } from './manual.generated';

/**
 * Uliza's guidance comes from the user manual, never from the model's general knowledge.
 * Each manual chapter/section maps to the real page it describes, so answers can offer an
 * "Open page" button; a link is only offered when the user may open that page.
 */
export interface PageLink {
  label: string;
  href: string;
  /** Any one is enough to open the page; empty = every signed-in user. */
  permissions: string[];
}

const PAGE = (label: string, href: string, ...permissions: string[]): PageLink => ({
  label,
  href,
  permissions,
});

/** Most specific id wins (12.2 before 12). */
export const SECTION_PAGES: Record<string, PageLink> = {
  '2.4': PAGE('My account', '/dashboard/account'),
  '3': PAGE('Overview', '/dashboard'),
  '3.3': PAGE('Notifications', '/dashboard/notifications'),
  '3.4': PAGE('Ask', '/dashboard/uliza'),
  '3.6': PAGE('Help & feedback', '/dashboard/help-feedback'),
  '4': PAGE('Roles & permissions', '/dashboard/settings/roles', 'roles.manage', 'users.view'),
  '5': PAGE('Settings', '/dashboard/settings', 'settings.view', 'settings.edit'),
  '5.1': PAGE('Business profile', '/dashboard/settings/business', 'settings.view', 'settings.edit'),
  '5.2': PAGE('General settings', '/dashboard/settings/general', 'settings.view', 'settings.edit'),
  '5.3': PAGE('Locations', '/dashboard/settings/locations', 'settings.view', 'settings.edit'),
  '5.4': PAGE('Tax rates', '/dashboard/settings/tax-settings', 'settings.view', 'settings.edit'),
  '5.5': PAGE(
    'Payment methods',
    '/dashboard/settings/payment-methods',
    'settings.view',
    'settings.edit',
  ),
  '5.6': PAGE(
    'Exchange rates',
    '/dashboard/settings/exchange-rates',
    'settings.view',
    'settings.edit',
  ),
  '5.7': PAGE('Units', '/dashboard/settings/units', 'settings.view', 'settings.edit'),
  '5.8': PAGE(
    'Product categories',
    '/dashboard/settings/product-categories',
    'settings.view',
    'settings.edit',
  ),
  '6': PAGE('Team access', '/dashboard/settings/users', 'users.view'),
  '6.6': PAGE('Roles & permissions', '/dashboard/settings/roles', 'roles.manage', 'users.view'),
  '7': PAGE('Products', '/dashboard/products', 'products.view'),
  '7.1': PAGE('Add product', '/dashboard/products/new', 'products.create'),
  '7.5': PAGE('Catalogs', '/dashboard/products/catalogs', 'products.view'),
  '8': PAGE('Suppliers', '/dashboard/suppliers', 'suppliers.view'),
  '8.1': PAGE('New supplier', '/dashboard/suppliers/new', 'suppliers.create'),
  '9': PAGE('Purchases', '/dashboard/purchases', 'purchases.view'),
  '9.2': PAGE('New purchase order', '/dashboard/purchases/orders/new', 'purchases.create'),
  '10': PAGE('Inventory', '/dashboard/inventory', 'inventory.view'),
  '10.2': PAGE(
    'Stock adjustments',
    '/dashboard/inventory/adjustments',
    'inventory.view',
    'inventory.adjust',
  ),
  '10.3': PAGE(
    'Stock transfers',
    '/dashboard/inventory/transfers',
    'inventory.view',
    'inventory.transfer',
  ),
  '10.4': PAGE('Physical counts', '/dashboard/inventory/counts', 'inventory.view'),
  '10.5': PAGE('Reorder levels', '/dashboard/inventory/settings/reorder-points', 'inventory.view'),
  '10.6': PAGE('Inventory reports', '/dashboard/inventory/reports', 'inventory.view'),
  '11': PAGE('Customers', '/dashboard/customers', 'customers.view'),
  '11.1': PAGE('New customer', '/dashboard/customers/new', 'customers.create'),
  '12': PAGE('Sales invoices', '/dashboard/sales/invoices', 'sales.view'),
  '12.2': PAGE('New invoice', '/dashboard/sales/invoices/new', 'sales.create'),
  '12.6': PAGE('Sales returns', '/dashboard/sales/returns', 'sales.view'),
  '13': PAGE('Payments & Finance', '/dashboard/finance', 'payments.view'),
  '14': PAGE('Collections', '/dashboard/collections', 'collections.view'),
  '15': PAGE('Expenses', '/dashboard/expenses', 'expenses.view'),
  '15.2': PAGE('New expense', '/dashboard/expenses/new', 'expenses.create'),
  '16': PAGE('Overview', '/dashboard'),
  '17': PAGE('Reports & analytics', '/dashboard/reports', 'reports.view'),
  '18.1': PAGE('Business Insights', '/dashboard/intelligence', 'insights.view'),
  '18.2': PAGE('Audit log', '/dashboard/audit', 'audit.view'),
  '19': PAGE('Danger zone', '/dashboard/settings/workspace', 'settings.edit'),
  '21.1': PAGE('Help & feedback', '/dashboard/help-feedback'),
};

export function pageForSection(id: string): PageLink | undefined {
  for (let key = id; key; key = key.includes('.') ? key.slice(0, key.lastIndexOf('.')) : '') {
    if (SECTION_PAGES[key]) return SECTION_PAGES[key];
  }
  return undefined;
}

/** The manual section describing the page the user is on (longest matching route wins). */
export function sectionForPage(pathname: string): { id: string; link: PageLink } | undefined {
  const clean = pathname.split('?')[0].replace(/\/+$/, '');
  let best: { id: string; link: PageLink } | undefined;
  for (const [id, link] of Object.entries(SECTION_PAGES)) {
    const matches = clean === link.href || clean.startsWith(`${link.href}/`);
    if (matches && (!best || link.href.length > best.link.href.length)) best = { id, link };
  }
  return best;
}

/** Words that mean the same thing in the user's questions and the manual (Kiswahili ↔ English). */
const SYNONYMS: string[][] = [
  ['invoice', 'invoices', 'ankara', 'risiti', 'bili'],
  ['sale', 'sales', 'mauzo', 'kuuza', 'nauza', 'kuuzia', 'nunua', 'kununua'],
  ,
  ['mkopo', 'credit', 'kukopa', 'kopa'],
  ['deni', 'madeni', 'anadaiwa', 'receivable', 'debt', 'debts'],
  ['limit', 'kikomo'],
  ['supplier', 'suppliers', 'msambazaji', 'wasambazaji', 'muuzaji'],
  ['purchase', 'purchases', 'manunuzi', 'kununua', 'oda', 'order', 'po'],
  ['receive', 'receiving', 'kupokea', 'pokea', 'mzigo', 'grn', 'goods', 'imefika'],
  ['return', 'returns', 'kurudisha', 'rudisha', 'marejesho', 'amerudisha'],
  ['stock', 'stoo', 'inventory', 'bidhaa', 'product', 'products', 'kiasi'],
  ['adjustment', 'adjust', 'marekebisho', 'rekebisha', 'kurekebisha', 'imevunjika', 'damage'],
  ['transfer', 'kuhamisha', 'hamisha', 'tawi', 'branch'],
  ['count', 'kuhesabu', 'hesabu', 'physical'],
  ['customer', 'customers', 'mteja', 'wateja'],
  ['payment', 'payments', 'malipo', 'kulipa', 'lipa', 'amelipa', 'pesa', 'cash'],
  ['expense', 'expenses', 'matumizi', 'gharama'],
  ['approve', 'approval', 'kuidhinisha', 'idhinisha', 'idhini', 'authorize'],
  ['cancel', 'kusitisha', 'sitisha', 'futa', 'kufuta', 'delete', 'void'],
  ['user', 'users', 'mfanyakazi', 'wafanyakazi', 'mtumiaji', 'watumiaji', 'timu', 'team'],
  ['role', 'roles', 'ruhusa', 'permission', 'permissions', 'access'],
  ['password', 'nenosiri', 'neno'],
  ['location', 'locations', 'tawi', 'matawi', 'warehouse', 'duka'],
  ['report', 'reports', 'ripoti', 'export', 'pakua'],
  ['price', 'bei', 'selling'],
  ['discount', 'punguzo'],
  ['tax', 'kodi', 'vat'],
  ['help', 'msaada', 'ticket', 'tatizo', 'feedback'],
  ['close', 'kufunga', 'funga', 'period', 'kipindi'],
  ['owner', 'mmiliki', 'umiliki'],
  ['error', 'kosa', 'hitilafu', 'ujumbe', 'inakataa', 'imekataa'],
  ['create', 'tengeneza', 'unda', 'andaa'],
  ['add', 'ongeza', 'sajili'],
  ['issue', 'toa', 'tolewa'],
  [
    'start',
    'kuanza',
    'anza',
    'nianzie',
    'mwanzo',
    'setup',
    'kwanza',
    'first',
    'beginner',
    'started',
    'getting',
    'begin',
    'onboarding',
    'mgeni',
  ],
  ['settings', 'mipangilio'],
];

const STOP = new Set(
  'na ya wa kwa ni la za cha vya katika au je mimi wewe yeye sisi nini gani vipi jinsi namna nifanye nifanyeje ninawezaje naweza kufanya kuna hii hiyo hapa the a an to of in on for and or is are do does how can i my me what where why when with from be it this that'.split(
    ' ',
  ),
);

const GROUP = new Map<string, number>();
const GROUP_WORDS = new Set(SYNONYMS.flat());
SYNONYMS.forEach((group, index) => group.forEach((word) => GROUP.set(word, index)));
/**
 * Light Kiswahili stemming: verb prefixes (subject + tense, "ku-") and the "-je" question suffix,
 * so "nitatengenezaje", "kutengeneza" and "tengeneza" are one word. Only when ≥4 letters remain.
 */
const PREFIXES = [
  'nitaku',
  'nita',
  'tuta',
  'ata',
  'wata',
  'nina',
  'tuna',
  'ana',
  'wana',
  'nili',
  'tuli',
  'ali',
  'wali',
  'nime',
  'tume',
  'ame',
  'wame',
  'ku',
  'na',
];
const stem = (word: string) => {
  let w = word.endsWith('je') && word.length > 5 ? word.slice(0, -2) : word;
  if (GROUP_WORDS.has(w)) return w;
  for (const prefix of PREFIXES)
    if (w.startsWith(prefix) && w.length - prefix.length >= 4) {
      w = w.slice(prefix.length);
      break;
    }
  return w;
};

const tokens = (text: string) =>
  text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9.\s-]/g, ' ')
    .split(/[\s-]+/)
    .map((t) => t.replace(/^\.+|\.+$/g, ''))
    .filter((t) => t.length > 1 && !STOP.has(t))
    .map(stem)
    .filter((t) => !STOP.has(t));

/** A word stands for its synonym group, so "ankara" finds sections that say "invoice". */
const term = (word: string) => (GROUP.has(word) ? `#${GROUP.get(word)}` : word);

interface Indexed {
  section: ManualSection;
  title: Map<string, number>;
  body: Map<string, number>;
  length: number;
}
const count = (words: string[]) => {
  const map = new Map<string, number>();
  for (const w of words.map(term)) map.set(w, (map.get(w) || 0) + 1);
  return map;
};
const INDEX: Indexed[] = MANUAL_SECTIONS.map((section) => {
  const body = tokens(section.text);
  return {
    section,
    title: count(tokens(`${section.title} ${section.chapter}`)),
    body: count(body),
    length: body.length,
  };
});
const AVG = INDEX.reduce((s, i) => s + i.length, 0) / Math.max(1, INDEX.length);
const DOC_FREQ = new Map<string, number>();
for (const item of INDEX)
  for (const key of new Set([...item.title.keys(), ...item.body.keys()]))
    DOC_FREQ.set(key, (DOC_FREQ.get(key) || 0) + 1);

/** "Where do I start?" — the first-day path: setup order (5) and the owner's first day (20.1). */
const START_SECTIONS = ['5', '20.1'];

export interface HelpHit {
  id: string;
  chapter: string;
  title: string;
  text: string;
  score: number;
}

/** BM25 over the manual, title matches weighted ×3; an explicit section number ("12.2") wins. */
export function searchManual(query: string, limit = 4, boostSection?: string): HelpHit[] {
  const explicit = query.match(/\b(\d{1,2}(?:\.\d{1,2})?)\b/)?.[1];
  const words = [...new Set(tokens(query).map(term))];
  const startQuestion = words.includes(term('start'));
  const N = INDEX.length;
  const scored = INDEX.map((item) => {
    let score = 0;
    for (const w of words) {
      const df = DOC_FREQ.get(w);
      if (!df) continue;
      const idf = Math.log(1 + (N - df + 0.5) / (df + 0.5));
      const tf = item.body.get(w) || 0;
      const bm = (tf * 2.2) / (tf + 1.2 * (0.25 + 0.75 * (item.length / AVG)));
      score += idf * (bm + 3 * Math.min(item.title.get(w) || 0, 1));
    }
    if (explicit && item.section.id === explicit) score += 50;
    if (startQuestion && START_SECTIONS.includes(item.section.id)) score += 8;
    if (boostSection && item.section.id === boostSection) score += 2;
    return { item, score };
  })
    .filter((s) => s.score > 1.5)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
  return scored.map(({ item, score }) => ({
    id: item.section.id,
    chapter: item.section.chapter,
    title: item.section.title,
    text: item.section.text.slice(0, 2200),
    score: Math.round(score * 10) / 10,
  }));
}

/** True when the question uses the system's own vocabulary (invoice, stoo, msambazaji, …). */
export function mentionsSystemTopic(query: string): boolean {
  return tokens(query).some((word) => GROUP.has(word));
}

export function manualSection(id: string): ManualSection | undefined {
  return MANUAL_SECTIONS.find((s) => s.id === id);
}
