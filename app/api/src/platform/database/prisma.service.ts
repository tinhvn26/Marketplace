import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { Prisma, PrismaClient } from './generated/client.js';
import { retryWriteConflicts } from './write-conflict.js';

const LOCAL_DATABASE_URL =
  'postgresql://postgres:postgres@localhost:5433/marketplace';

function databaseUrl(): string {
  const url = process.env.DATABASE_URL;
  if (url) return url;
  if (process.env.NODE_ENV === 'production') {
    throw new Error('DATABASE_URL is required in production');
  }
  return LOCAL_DATABASE_URL;
}

@Injectable()
export class PrismaService
  extends PrismaClient
  implements OnModuleInit, OnModuleDestroy
{
  constructor() {
    super({
      adapter: new PrismaPg({ connectionString: databaseUrl() }),
      // Serializable keeps the guarantees the code had on SQLite, where one
      // write transaction ran at a time: a transaction that would see another's
      // half-done work is aborted with a write conflict instead.
      transactionOptions: {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        // In a crowd every connection is busy for a while. Prisma gives up
        // after 2 seconds, which reached the user as a 500.
        maxWait: 15_000,
      },
    });
    // Interactive transactions only touch the database, so an aborted one is
    // safe to run again. Batches ([query, ...]) cannot run again, so they are for
    // reading a page and its total: at this level a writer cannot abort a read.
    const transaction = this.$transaction.bind(this);
    this.$transaction = ((arg: unknown, options?: unknown) =>
      typeof arg === 'function'
        ? retryWriteConflicts(() => transaction(arg as never, options as never))
        : transaction(
            arg as never,
            {
              isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
              ...(options as object),
            } as never,
          )) as typeof transaction;
  }

  async onModuleInit(): Promise<void> {
    await this.$connect();
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
