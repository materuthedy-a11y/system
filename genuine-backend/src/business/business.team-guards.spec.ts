import { ConflictException, ForbiddenException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import 'reflect-metadata';
import { LoggerService } from '../common/logger/logger.service';
import { PrismaService } from '../database/prisma.service';
import { BusinessService } from './business.service';

/** A team member with the given permission keys, shaped like the Prisma include the service uses. */
const member = (id: string, keys: string[]) => ({
  id,
  userRoles: [{ role: { permissions: keys.map((key) => ({ key })) } }],
  permissions: [],
});

function setup(owners: string[], members: Record<string, string[]>) {
  const prisma: any = {
    userRole: {
      findFirst: jest.fn(({ where }) =>
        Promise.resolve(owners.includes(where.userId) ? { userId: where.userId } : null),
      ),
    },
    user: {
      findFirst: jest.fn(({ where }) =>
        Promise.resolve(members[where.id] ? member(where.id, members[where.id]) : null),
      ),
    },
    stockBalance: { aggregate: jest.fn() },
    stockTransfer: { count: jest.fn().mockResolvedValue(0) },
    stockAdjustment: { count: jest.fn().mockResolvedValue(0) },
    physicalCount: { count: jest.fn().mockResolvedValue(0) },
  };
  const service = new BusinessService(
    prisma as PrismaService,
    {} as ConfigService,
    {} as LoggerService,
  ) as any;
  return { prisma, service };
}

describe('Team management cannot be used to take over a stronger account', () => {
  const members = {
    hr: ['users.view', 'users.edit'],
    senior: ['users.view', 'users.edit', 'settings.edit', 'payments.create'],
    peer: ['users.view'],
    owner: [],
  };

  it('refuses a user-manager acting on someone with more access, with a readable message', async () => {
    const { service } = setup(['owner'], members);
    await expect(service.assertCanManageUser('b', 'hr', 'senior')).rejects.toThrow(
      new ForbiddenException(
        'You can only manage team members whose access is not greater than yours. Ask an Owner to make this change.',
      ),
    );
  });

  it('refuses a non-Owner acting on the Owner account', async () => {
    const { service } = setup(['owner'], members);
    await expect(service.assertCanManageUser('b', 'senior', 'owner')).rejects.toThrow(
      'Only an Owner can manage the Owner account',
    );
  });

  it('allows managing a peer with equal or less access, oneself, and anything for the Owner', async () => {
    const { service } = setup(['owner'], members);
    await expect(service.assertCanManageUser('b', 'hr', 'peer')).resolves.toBeUndefined();
    await expect(service.assertCanManageUser('b', 'hr', 'hr')).resolves.toBeUndefined();
    await expect(service.assertCanManageUser('b', 'owner', 'senior')).resolves.toBeUndefined();
  });

  it('still protects an inactive stronger account (it could be reactivated and taken over)', async () => {
    const { prisma, service } = setup(['owner'], members);
    await expect(service.assertCanManageUser('b', 'hr', 'senior')).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    const targetLookup = prisma.user.findFirst.mock.calls.find(
      ([args]: any[]) => args.where.id === 'senior',
    )[0];
    expect(targetLookup.where).not.toHaveProperty('isActive');
  });
});

describe('A location that still holds stock or open documents cannot be deactivated', () => {
  it('lists every reason in one conflict message', async () => {
    const { prisma, service } = setup([], {});
    prisma.stockBalance.aggregate.mockResolvedValue({ _count: 2, _sum: { quantity: 15 } });
    prisma.stockTransfer.count.mockResolvedValue(1);
    prisma.physicalCount.count.mockResolvedValue(1);
    await expect(service.assertLocationCanClose('b', 'loc')).rejects.toThrow(
      new ConflictException(
        'This location cannot be deactivated yet: 2 product(s) still have stock here (15 units) — transfer or adjust them to zero; 1 unfinished transfer(s); 1 open stock count(s).',
      ),
    );
  });

  it('allows an empty location with nothing open', async () => {
    const { prisma, service } = setup([], {});
    prisma.stockBalance.aggregate.mockResolvedValue({ _count: 0, _sum: { quantity: null } });
    await expect(service.assertLocationCanClose('b', 'loc')).resolves.toBeUndefined();
  });
});
