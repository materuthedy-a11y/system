import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { accessibleLocationIds } from '../common/utils/location-access.util';
import { PrismaService } from '../database/prisma.service';

describe('Location access policy', () => {
  it('lets a system Owner see all locations in their business', async () => {
    const prisma = {
      user: {
        findFirst: jest.fn().mockResolvedValue({
          userRoles: [{ role: { name: 'Owner', isSystem: true } }],
          locationAccesses: [],
        }),
      },
    };
    await expect(
      accessibleLocationIds(prisma as unknown as PrismaService, 'business-a', 'owner-a'),
    ).resolves.toBeNull();
    expect(prisma.user.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'owner-a', businessId: 'business-a', isActive: true },
      }),
    );
  });

  it('lets a system Admin see all locations in their business', async () => {
    const prisma = {
      user: {
        findFirst: jest.fn().mockResolvedValue({
          userRoles: [{ role: { name: 'Admin', isSystem: true } }],
          locationAccesses: [],
        }),
      },
    };
    await expect(
      accessibleLocationIds(prisma as unknown as PrismaService, 'business-a', 'admin-a'),
    ).resolves.toBeNull();
  });

  it('limits staff to their explicitly assigned active business locations', async () => {
    const prisma = {
      user: {
        findFirst: jest.fn().mockResolvedValue({
          userRoles: [{ role: { name: 'Salesperson', isSystem: true } }],
          locationAccesses: [{ locationId: 'loc-a' }, { locationId: 'loc-b' }],
        }),
      },
    };
    await expect(
      accessibleLocationIds(prisma as unknown as PrismaService, 'business-a', 'staff-a'),
    ).resolves.toEqual(['loc-a', 'loc-b']);
    expect(prisma.user.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'staff-a', businessId: 'business-a', isActive: true },
        select: expect.objectContaining({
          locationAccesses: {
            where: { businessId: 'business-a', location: { isActive: true } },
            select: { locationId: true },
          },
        }),
      }),
    );
  });

  it('denies staff without an assigned location', async () => {
    const prisma = {
      user: { findFirst: jest.fn().mockResolvedValue({ userRoles: [], locationAccesses: [] }) },
    };
    await expect(
      accessibleLocationIds(prisma as unknown as PrismaService, 'business-a', 'staff-a'),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('does not resolve a user outside the requested business', async () => {
    const prisma = { user: { findFirst: jest.fn().mockResolvedValue(null) } };
    await expect(
      accessibleLocationIds(prisma as unknown as PrismaService, 'business-a', 'staff-b'),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.user.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'staff-b', businessId: 'business-a', isActive: true },
      }),
    );
  });

  it('allows different staff members to share the same location', async () => {
    const prisma = {
      user: {
        findFirst: jest
          .fn()
          .mockResolvedValueOnce({
            userRoles: [{ role: { name: 'Staff', isSystem: true } }],
            locationAccesses: [{ locationId: 'shared-location' }],
          })
          .mockResolvedValueOnce({
            userRoles: [{ role: { name: 'Staff', isSystem: true } }],
            locationAccesses: [{ locationId: 'shared-location' }],
          }),
      },
    };

    await expect(
      accessibleLocationIds(prisma as unknown as PrismaService, 'business-a', 'staff-a'),
    ).resolves.toEqual(['shared-location']);
    await expect(
      accessibleLocationIds(prisma as unknown as PrismaService, 'business-a', 'staff-b'),
    ).resolves.toEqual(['shared-location']);
  });
});
