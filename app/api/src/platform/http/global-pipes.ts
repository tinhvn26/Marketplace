import { BadRequestException, ValidationPipe } from '@nestjs/common';
import type { ArgumentMetadata, PipeTransform } from '@nestjs/common';

/** PostgreSQL cannot store U+0000: refuse it here, or every query that gets one fails with a 500. */
const refuseNul: PipeTransform = {
  transform(value: unknown, { type }: ArgumentMetadata) {
    // Uploaded files are 'custom' arguments, and their bytes may hold anything.
    if (type === 'custom') return value;
    // A list instead of recursion: a deeply nested body must not overflow the stack.
    const pending = [value];
    while (pending.length > 0) {
      const item = pending.pop();
      if (typeof item === 'string' && item.includes('\0'))
        throw new BadRequestException(['Dữ liệu không được chứa ký tự NUL']);
      if (typeof item === 'object' && item !== null)
        for (const [key, child] of Object.entries(item))
          pending.push(key, child);
    }
    return value;
  },
};

/** The checks every request passes. The e2e tests use the same list as main.ts. */
export const globalPipes = (): PipeTransform[] => [
  refuseNul,
  new ValidationPipe({
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
  }),
];
