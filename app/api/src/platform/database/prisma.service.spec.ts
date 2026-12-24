import 'reflect-metadata';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  createTestDatabase,
  type TestDatabase,
} from '../../../test/support/database.js';
import { PrismaService } from './prisma.service.js';

describe('PrismaService transactions', () => {
  let database: TestDatabase;
  let prisma: PrismaService;

  beforeAll(async () => {
    database = await createTestDatabase();
    vi.stubEnv('DATABASE_URL', database.url);
    prisma = new PrismaService();
  });

  afterAll(async () => {
    await prisma?.$disconnect();
    await database?.drop();
    vi.unstubAllEnvs();
  });

  type Isolation = [{ transaction_isolation: string }];

  it('reads a batch from one snapshot that writers cannot abort', async () => {
    const [[page], [total]] = await prisma.$transaction([
      prisma.$queryRaw<Isolation>`SHOW transaction_isolation`,
      prisma.$queryRaw<Isolation>`SHOW transaction_isolation`,
    ]);
    expect(page.transaction_isolation).toBe('repeatable read');
    expect(total.transaction_isolation).toBe('repeatable read');
  });

  it('keeps interactive transactions serializable', async () => {
    const [row] = await prisma.$transaction(
      (tx) => tx.$queryRaw<Isolation>`SHOW transaction_isolation`,
    );
    expect(row.transaction_isolation).toBe('serializable');
  });

  it('waits for a free connection when a crowd holds all of them', async () => {
    // Prisma sends a query only once something waits for it, hence Promise.all here.
    const crowd = Promise.all(
      Array.from(
        { length: 10 },
        () => prisma.$queryRaw`SELECT 1 FROM pg_sleep(2.5)`,
      ),
    );
    await expect(
      prisma.$transaction((tx) => tx.$queryRaw`SELECT 1 AS ok`),
    ).resolves.toEqual([{ ok: 1 }]);
    await crowd;
  });
});
