import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../../platform/database/prisma.service.js';
import type { LoginAttemptLimiter } from '../../application/ports/login-attempt-limiter.js';
import { PrismaRateLimitStore } from './prisma-rate-limit.store.js';

@Injectable()
export class PrismaLoginAttemptLimiter implements LoginAttemptLimiter {
  private readonly counters: PrismaRateLimitStore;

  constructor(private readonly prisma: PrismaService) {
    this.counters = new PrismaRateLimitStore(prisma);
  }

  async hit(emailNormalized: string, limit: number, windowMs: number): Promise<number> {
    const { timeToBlockExpire } = await this.counters.increment(
      this.key(emailNormalized),
      windowMs,
      limit,
    );
    return timeToBlockExpire;
  }

  async clear(emailNormalized: string): Promise<void> {
    await this.prisma.rateLimitBucket.deleteMany({
      where: { key: this.key(emailNormalized) },
    });
  }

  private key(emailNormalized: string): string {
    return `login:${createHash('sha256').update(emailNormalized).digest('hex')}`;
  }
}
