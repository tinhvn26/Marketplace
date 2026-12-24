// PostgreSQL aborts one of two transactions that touched the same rows: a
// serialization failure (40001) under Serializable, or a deadlock (40P01).
// Prisma reports it as P2034, or carries the SQLSTATE on the error or its cause.
const CONFLICT_STATES = new Set(['40001', '40P01']);

type ErrorShape = {
  code?: unknown;
  sqlState?: unknown;
  cause?: { sqlState?: unknown; originalCode?: unknown };
  meta?: { driverAdapterError?: { cause?: { originalCode?: unknown } } };
};

export function isWriteConflict(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const e = error as ErrorShape;
  if (e.code === 'P2034') return true;
  return [
    e.sqlState,
    e.cause?.sqlState,
    e.cause?.originalCode,
    e.meta?.driverAdapterError?.cause?.originalCode,
  ].some((state) => typeof state === 'string' && CONFLICT_STATES.has(state));
}

/**
 * Runs `work` again, after a random pause, while it fails with a write conflict.
 * Writers of one hot row get through one per round, so this suits rows with few
 * writers at a time; a crowd needs a row lock (InventoryUnitOfWork.runInTurn).
 */
export async function retryWriteConflicts<T>(
  work: () => Promise<T>,
  attempts = 10,
): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await work();
    } catch (error) {
      if (attempt >= attempts || !isWriteConflict(error)) throw error;
      await new Promise((resolve) =>
        setTimeout(resolve, Math.random() * Math.min(250, 10 * 2 ** attempt)),
      );
    }
  }
}
