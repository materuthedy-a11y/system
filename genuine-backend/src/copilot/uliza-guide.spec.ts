import { ServiceUnavailableException } from '@nestjs/common';
import { CopilotService, detectLang, splitAnswer } from './copilot.service';
import { CopilotTools, TOOL_PERMISSIONS, TOOLS } from './tools';
import { LlmProvider } from './llm.provider';
import { pageForSection, searchManual, sectionForPage } from './knowledge/help-search';
import { resolvePeriod } from './periods';

const ids = (query: string, n = 3) => searchManual(query, n).map((hit) => hit.id);

describe('Uliza guidance comes from the user manual', () => {
  it('finds the right section for beginner questions in Kiswahili and English', () => {
    expect(ids('nawezaje kuongeza mfanyakazi')).toContain('6.1');
    expect(ids('mteja amerudisha bidhaa zimevunjika')).toContain('12.6');
    expect(ids('kuidhinisha purchase order')).toContain('9.3');
    expect(ids('kuhamisha stock kwenda tawi')).toContain('10.3');
    expect(ids('nimesahau password')).toContain('2.3');
    expect(ids('receive goods GRN')).toContain('9.4');
    expect(ids('create credit invoice')).toContain('12.2');
  });

  it('an explicit section number wins, and unknown topics return nothing', () => {
    expect(ids('12.2')[0]).toBe('12.2');
    expect(searchManual('xyzzy quux')).toEqual([]);
  });

  it('maps sections and pages both ways, most specific first', () => {
    expect(pageForSection('12.2')?.href).toBe('/dashboard/sales/invoices/new');
    expect(pageForSection('12.7')?.href).toBe('/dashboard/sales/invoices');
    expect(sectionForPage('/dashboard/sales/invoices/new')?.id).toBe('12.2');
    expect(sectionForPage('/dashboard/sales/invoices/abc-123')?.id).toBe('12');
  });

  it('every page link uses a permission that exists', () => {
    const known = new Set(Object.values(TOOL_PERMISSIONS).flat());
    const all = [
      'settings.view',
      'settings.edit',
      'users.view',
      'roles.manage',
      'products.create',
      'suppliers.create',
      'purchases.create',
      'inventory.adjust',
      'inventory.transfer',
      'customers.create',
      'sales.create',
      'payments.view',
      'collections.view',
      'expenses.create',
      'audit.view',
      ...known,
    ];
    for (const id of ['2.4', '4', '5.3', '6.6', '7.1', '9.2', '10.2', '12.2', '15.2', '18.2', '19'])
      for (const key of pageForSection(id)!.permissions) expect(all).toContain(key);
  });
});

describe('Periods follow the business calendar (EAT), like the Dashboard', () => {
  // 7 Dec 2026, 01:30 in Dar es Salaam = 6 Dec 22:30 UTC.
  const now = new Date('2026-12-06T22:30:00Z');
  const tz = 'Africa/Dar_es_Salaam';

  it('"this month" is the 1st to today, not the last 30 days', () => {
    const p = resolvePeriod({ period: 'this_month' }, tz, now);
    expect([p.from, p.to]).toEqual(['2026-12-01', '2026-12-07']);
    expect(p.start.toISOString()).toBe('2026-11-30T21:00:00.000Z');
    expect(p.label).toBe('This month (01/12/2026 – 07/12/2026)');
  });

  it('last month, this week (Monday start) and today', () => {
    expect(resolvePeriod({ period: 'last_month' }, tz, now)).toMatchObject({
      from: '2026-11-01',
      to: '2026-11-30',
    });
    expect(resolvePeriod({ period: 'this_week' }, tz, now)).toMatchObject({
      from: '2026-12-07',
      to: '2026-12-07',
    });
    expect(resolvePeriod({ period: 'last_week' }, tz, now)).toMatchObject({
      from: '2026-11-30',
      to: '2026-12-06',
    });
    expect(resolvePeriod({}, tz, now).key).toBe('this_month');
    expect(resolvePeriod({ days: 7 }, tz, now)).toMatchObject({
      key: 'last_n_days',
      from: '2026-12-01',
    });
  });
});

describe('Answers are clean and in the user language', () => {
  it('takes the FOLLOWUPS line off the answer and removes leaked tool names', () => {
    const { answer, followUps } = splitAnswer(
      'Fungua **Sales** (au tumia `getSalesSummary`) kisha uone.\n\nFOLLOWUPS: ["Mauzo ya jana?","Wateja gani wanadaiwa?"]',
    );
    expect(answer).toBe('Fungua **Sales**  kisha uone.');
    expect(followUps).toEqual(['Mauzo ya jana?', 'Wateja gani wanadaiwa?']);
  });

  it('detects Kiswahili for fallback messages', () => {
    expect(detectLang('Mauzo ya mwezi huu ni kiasi gani?')).toBe('sw');
    expect(detectLang('Konyagi imebaki chupa ngapi?')).toBe('sw');
    expect(detectLang('How were sales this month?')).toBe('en');
  });

  it('every tool the AI may call is described to it (insights and forecasts included)', () => {
    const names = TOOLS.map((t) => t.name);
    for (const name of [
      'getCashflowForecast',
      'getBusinessInsights',
      'getSupplierPayables',
      'searchHelp',
      'findProduct',
    ])
      expect(names).toContain(name);
  });
});

describe('Fallback when the AI provider is unavailable', () => {
  const prisma: any = {
    copilotConversation: {
      create: jest.fn(async () => ({ id: 'c', title: 't' })),
      update: jest.fn(),
    },
    copilotMessage: { createMany: jest.fn(), findMany: jest.fn(async () => []) },
  };
  function service(configured: boolean) {
    const tools = {
      allowedTools: jest.fn(async () => new Set(Object.keys(TOOL_PERMISSIONS))),
      execute: jest.fn(async (name: string) =>
        name === 'getSalesSummary'
          ? {
              period: 'This month (01/12/2026 – 07/12/2026)',
              currency: 'TZS',
              invoiceCount: 4,
              revenue: 6000,
              collectedOnInvoices: 3,
              cashReceived: 10,
            }
          : name === 'getSupplierPayables'
            ? {
                currency: 'TZS',
                totalOwedToSuppliers: 9572,
                suppliers: [{ supplier: 'Test Supplier Ltd', owed: 4572, overdue: 0 }],
              }
            : {
                found: 1,
                sections: [
                  { section: '6.1', title: 'Kuongeza mfanyakazi', text: 'Bonyeza **Add user**' },
                ],
                links: [{ label: 'Team access', href: '/dashboard/settings/users' }],
              },
      ),
    } as unknown as CopilotTools;
    const llm = {
      configured,
      providerName: 'x',
      chat: jest.fn(async () => null),
      toolSchemas: () => [],
    } as unknown as LlmProvider;
    return { svc: new CopilotService(tools, llm, prisma), tools };
  }

  it('understands Kiswahili data questions, with this month and TZS', async () => {
    const { svc, tools } = service(false);
    const res = await svc.chat('b', 'u', 'Mauzo ya mwezi huu ni kiasi gani?');
    expect(tools.execute).toHaveBeenCalledWith('getSalesSummary', expect.anything(), {
      period: undefined,
    });
    expect(res.answer).toContain('TZS 6,000');
    expect(res.answer).toContain('Mapato');
    expect(res.facts?.[0]).toEqual({ label: 'Revenue', value: 'TZS 6,000' });
  });

  it('answers supplier debt from payables, not from customer debts', async () => {
    const { svc, tools } = service(false);
    const res = await svc.chat('b', 'u', 'Nina deni kiasi gani kwa wasambazaji?');
    expect(tools.execute).toHaveBeenCalledWith('getSupplierPayables', expect.anything(), {});
    expect(res.answer).toContain('TZS 9,572');
  });

  it('how-to questions are answered from the manual with an Open page link', async () => {
    const { svc, tools } = service(false);
    const res = await svc.chat('b', 'u', 'Nawezaje kuongeza mfanyakazi?');
    expect(tools.execute).toHaveBeenCalledWith('searchHelp', expect.anything(), {
      query: 'Nawezaje kuongeza mfanyakazi?',
    });
    expect(res.answer).toContain('Mwongozo 6.1');
    expect(res.links).toEqual([{ label: 'Team access', href: '/dashboard/settings/users' }]);
  });

  it('a product question looks up that product, not the whole stock list', async () => {
    const { svc, tools } = service(false);
    await svc.chat('b', 'u', 'Coca Cola imebaki ngapi?');
    expect(tools.execute).toHaveBeenCalledWith('findProduct', expect.anything(), {
      query: 'Coca Cola',
    });
  });

  it('with the AI busy, a question the manual covers is still answered from the manual', async () => {
    const { svc, tools } = service(true);
    const res = await svc.chat('b', 'u', 'Mteja amerudisha bidhaa zimevunjika');
    expect(tools.execute).toHaveBeenCalledWith('searchHelp', expect.anything(), expect.anything());
    expect(res.provider).toBe('rules-engine');
  });

  it('when the AI is busy and no rule fits, says so in the user language instead of a canned English reply', async () => {
    const { svc } = service(true);
    await expect(svc.chat('b', 'u', 'Habari, unaweza kunisaidia leo?')).rejects.toThrow(
      new ServiceUnavailableException(
        'Uliza ina shughuli nyingi kwa sasa. Jaribu tena baada ya sekunde chache.',
      ),
    );
  });
});
