import type { ThrottlerStorage } from '@nestjs/throttler';
import { PrismaService } from '../../../../platform/database/prisma.service.js';

export class PrismaRateLimitStore implements ThrottlerStorage {
  private checks = 0;

  constructor(private readonly prisma: PrismaService) {}

  async increment(key: string, ttl: number, limit: number): ReturnType<ThrottlerStorage['increment']> {
    const now = BigInt(Date.now());
    const resetAt = now + BigInt(ttl);
    const [bucket] = await this.prisma.$queryRaw<
      Array<{ count: number; resetAt: bigint }>
    >`
      INSERT INTO "RateLimitBucket" AS b ("key", "count", "resetAt")
      VALUES (${key}, 1, ${resetAt})
      ON CONFLICT ("key") DO UPDATE SET
        "count" = CASE WHEN b."resetAt" <= ${now} THEN 1 ELSE LEAST(b."count" + 1, ${limit + 1}) END,
        "resetAt" = CASE WHEN b."resetAt" <= ${now} THEN ${resetAt} ELSE b."resetAt" END
      RETURNING "count", "resetAt"
    `;

    if (++this.checks % 64 === 0) {
      await this.prisma.rateLimitBucket.deleteMany({
        where: { resetAt: { lte: now } },
      });
    }

    const totalHits = Number(bucket.count);
    const timeToExpire = Math.max(
      1,
      Math.ceil(Number(bucket.resetAt - now) / 1000),
    );
    const isBlocked = totalHits > limit;
    return {
      totalHits,
      timeToExpire,
      isBlocked,
      timeToBlockExpire: isBlocked ? timeToExpire : 0,
    };
  }
}
