import { describe, expect, it } from 'vitest';
import { isWriteConflict, retryWriteConflicts } from './write-conflict.js';

describe('write conflicts', () => {
  it('recognises serialization failures and deadlocks only', () => {
    expect(isWriteConflict({ code: 'P2034' })).toBe(true);
    expect(isWriteConflict({ cause: { sqlState: '40001' } })).toBe(true);
    expect(
      isWriteConflict({
        meta: { driverAdapterError: { cause: { originalCode: '40P01' } } },
      }),
    ).toBe(true);
    expect(isWriteConflict({ code: 'P2002' })).toBe(false);
    expect(isWriteConflict(new Error('boom'))).toBe(false);
    expect(isWriteConflict(null)).toBe(false);
  });

  it('runs the work again after a conflict, and gives up after the budget', async () => {
    let calls = 0;
    await expect(
      retryWriteConflicts(async () => {
        if (++calls < 3) throw { code: 'P2034' };
        return 'done';
      }),
    ).resolves.toBe('done');
    expect(calls).toBe(3);

    calls = 0;
    await expect(
      retryWriteConflicts(async () => {
        calls++;
        throw { code: 'P2034' };
      }, 2),
    ).rejects.toEqual({ code: 'P2034' });
    expect(calls).toBe(2);
  });

  it('does not repeat work that failed for another reason', async () => {
    let calls = 0;
    await expect(
      retryWriteConflicts(async () => {
        calls++;
        throw new Error('validation');
      }),
    ).rejects.toThrow('validation');
    expect(calls).toBe(1);
  });
});
