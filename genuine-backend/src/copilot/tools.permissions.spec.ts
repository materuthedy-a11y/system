import { ForbiddenException } from '@nestjs/common';
import { CopilotTools, TOOL_PERMISSIONS } from './tools';

/** A user holding exactly these permission keys. */
function toolsFor(keys: string[]) {
  const prisma: any = {
    user: {
      findFirst: jest.fn(async () => ({
        userRoles: [{ role: { permissions: keys.map((key) => ({ key })) } }],
        permissions: [],
      })),
    },
    expense: { aggregate: jest.fn() },
  };
  return { prisma, tools: new CopilotTools(prisma, {} as any, {} as any, {} as any, {} as any) };
}
// A fresh context per call: tools cache the user's permissions on it.
const ctx = () => ({ businessId: 'b', userId: 'u' });

describe('Assistant tools follow the same permissions as the API', () => {
  it('every tool declares the permissions that protect its data', () => {
    // searchHelp reads the user manual only (no business data), so everyone may use it.
    for (const [name, keys] of Object.entries(TOOL_PERMISSIONS))
      expect({ name, hasPermissions: keys.length > 0 }).toEqual({
        name,
        hasPermissions: name !== 'searchHelp',
      });
    expect(TOOL_PERMISSIONS.getExpenseSummary).toEqual(['expenses.view']);
    expect(TOOL_PERMISSIONS.getCashflowForecast).toEqual(['insights.view']);
  });

  it('a Salesperson cannot read expense totals through the assistant', async () => {
    const { prisma, tools } = toolsFor(['sales.view', 'sales.create', 'customers.view']);
    await expect(tools.execute('getExpenseSummary', ctx(), {})).rejects.toThrow(
      new ForbiddenException(
        'Your account is not allowed to view expenses. Ask your administrator for access.',
      ),
    );
    expect(prisma.expense.aggregate).not.toHaveBeenCalled();
    await expect(tools.execute('getCashflowForecast', ctx(), {})).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('lists exactly the tools a custom role allows', async () => {
    const { tools } = toolsFor(['expenses.view']);
    expect([...(await tools.allowedTools(ctx()))].sort()).toEqual([
      'getExpenseSummary',
      'searchHelp',
    ]);
  });
});
