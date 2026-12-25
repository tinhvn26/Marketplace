import { Prisma } from '../../../../platform/database/generated/client.js';

export async function revokeUserCredentials(
  tx: Prisma.TransactionClient,
  userId: string,
  now: Date,
  preserveSessionId?: string,
): Promise<void> {
  await tx.authSession.updateMany({
    where: {
      userId,
      revokedAt: null,
      ...(preserveSessionId ? { id: { not: preserveSessionId } } : {}),
    },
    data: { revokedAt: now },
  });
  await retireActionMail(tx, Prisma.sql`a."userId" = ${userId}`, now);
  await tx.accountAction.updateMany({
    where: { userId, consumedAt: null },
    data: { consumedAt: now },
  });
}

/**
 * Erases unsent mails that carry the code or link of an action. Those go to the
 * action's own address; a warning to the old address must still be delivered.
 */
export async function retireActionMail(
  tx: Prisma.TransactionClient,
  action: Prisma.Sql,
  now: Date,
): Promise<void> {
  await tx.$executeRaw`
    UPDATE "IdentityMail" AS m
    SET "text" = '', "expiresAt" = ${now.toISOString()}::timestamp, "lockedUntil" = NULL,
        "lastError" = 'ACCOUNT_ACTION_UNAVAILABLE'
    FROM "AccountAction" AS a
    WHERE a."id" = m."actionId" AND m."to" = a."emailNormalized" AND m."sentAt" IS NULL AND ${action}
  `;
}
