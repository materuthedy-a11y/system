import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { CopilotService, MANUAL_MISS } from './copilot.service';
import { CopilotTools } from './tools';
import { LlmProvider } from './llm.provider';

function setup(keys: string[] = ['settings.edit']) {
  const prisma: any = {
    copilotMessage: {
      findFirst: jest.fn(),
      findMany: jest.fn(async () => []),
    },
    copilotFeedback: {
      upsert: jest.fn(async ({ create }: any) => ({
        rating: create.rating,
        reason: create.reason,
        comment: create.comment,
      })),
      findMany: jest.fn(async () => []),
    },
    user: { findMany: jest.fn(async () => [{ id: 'u1', firstName: 'Asha', lastName: 'Mushi' }]) },
  };
  const tools = {
    permissionKeys: jest.fn(async () => new Set(keys)),
  } as unknown as CopilotTools;
  const llm = { configured: false, providerName: 'rules-engine' } as unknown as LlmProvider;
  return { prisma, service: new CopilotService(tools, llm, prisma) };
}

describe('👍/👎 on Ask answers', () => {
  it('only your own answers can be rated', async () => {
    const { prisma, service } = setup();
    prisma.copilotMessage.findFirst.mockResolvedValueOnce(null);
    await expect(
      service.giveFeedback('b', 'u1', 'm-other', { rating: 'UP' }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.copilotMessage.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: 'm-other',
          role: 'assistant',
          conversation: { businessId: 'b', userId: 'u1' },
        },
      }),
    );
    expect(prisma.copilotFeedback.upsert).not.toHaveBeenCalled();
  });

  it('👎 keeps the reason, comment, question and answer; changing to 👍 clears the reason', async () => {
    const { prisma, service } = setup();
    const answer = {
      id: 'm1',
      content: 'Fungua Sales…',
      createdAt: new Date(),
      conversationId: 'c1',
    };
    prisma.copilotMessage.findFirst
      .mockResolvedValueOnce(answer)
      .mockResolvedValueOnce({ content: 'Nitatengenezaje invoice?' })
      .mockResolvedValueOnce(answer)
      .mockResolvedValueOnce({ content: 'Nitatengenezaje invoice?' });

    await service.giveFeedback('b', 'u1', 'm1', {
      rating: 'DOWN',
      reason: 'UNCLEAR',
      comment: '  hatua 3 haieleweki ',
    });
    expect(prisma.copilotFeedback.upsert).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: { messageId: 'm1' },
        create: expect.objectContaining({
          businessId: 'b',
          userId: 'u1',
          rating: 'DOWN',
          reason: 'UNCLEAR',
          comment: 'hatua 3 haieleweki',
          question: 'Nitatengenezaje invoice?',
          answer: 'Fungua Sales…',
        }),
      }),
    );

    await service.giveFeedback('b', 'u1', 'm1', { rating: 'UP', reason: 'UNCLEAR', comment: 'x' });
    expect(prisma.copilotFeedback.upsert).toHaveBeenLastCalledWith(
      expect.objectContaining({
        update: expect.objectContaining({ rating: 'UP', reason: null, comment: null }),
      }),
    );
  });

  it('the quality report is for Help desk agents only', async () => {
    const { service } = setup(['sales.view']);
    await expect(service.feedbackSummary('b', 'u2')).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('reports the helpful rate, reasons, recent 👎 and the questions the guide could not answer', async () => {
    const { prisma, service } = setup();
    const at = new Date('2026-12-07T10:00:00Z');
    prisma.copilotFeedback.findMany.mockResolvedValueOnce([
      {
        rating: 'UP',
        reason: null,
        comment: null,
        question: 'q1',
        answer: 'a1',
        createdAt: at,
        userId: 'u1',
      },
      {
        rating: 'UP',
        reason: null,
        comment: null,
        question: 'q2',
        answer: 'a2',
        createdAt: at,
        userId: 'u1',
      },
      {
        rating: 'UP',
        reason: null,
        comment: null,
        question: 'q3',
        answer: 'a3',
        createdAt: at,
        userId: 'u1',
      },
      {
        rating: 'DOWN',
        reason: 'WRONG_NUMBERS',
        comment: 'si 9,572',
        question: 'Deni?',
        answer: 'TZS 5',
        createdAt: at,
        userId: 'u1',
      },
    ]);
    prisma.copilotMessage.findMany.mockResolvedValueOnce([{ conversationId: 'c9', createdAt: at }]);
    prisma.copilotMessage.findFirst.mockResolvedValueOnce({ content: 'Nitaunganishaje M-Pesa?' });

    const report = await service.feedbackSummary('b', 'u1', 7);
    expect(prisma.copilotMessage.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          toolCalls: { has: MANUAL_MISS },
          conversation: { businessId: 'b' },
        }),
      }),
    );
    expect(report).toMatchObject({
      days: 7,
      total: 4,
      helpful: 3,
      notHelpful: 1,
      helpfulRate: 75,
      reasons: { WRONG: 0, UNCLEAR: 0, WRONG_NUMBERS: 1, OTHER: 0 },
      recentNotHelpful: [
        { question: 'Deni?', reason: 'WRONG_NUMBERS', comment: 'si 9,572', by: 'Asha Mushi' },
      ],
      manualGaps: [{ question: 'Nitaunganishaje M-Pesa?' }],
    });
  });
});
