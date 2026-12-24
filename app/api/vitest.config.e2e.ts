import { defineConfig } from 'vitest/config';
import tsconfigPaths from 'vite-tsconfig-paths';
import ts from 'typescript';

export default defineConfig({
  plugins: [
    tsconfigPaths(),
    {
      name: 'nest-decorator-metadata',
      enforce: 'pre',
      transform(source, id) {
        if (!id.endsWith('.ts') || id.includes('/node_modules/')) {
          return null;
        }

        const result = ts.transpileModule(source, {
          fileName: id,
          compilerOptions: {
            target: ts.ScriptTarget.ES2023,
            module: ts.ModuleKind.ESNext,
            experimentalDecorators: true,
            emitDecoratorMetadata: true,
            sourceMap: true,
            inlineSources: true,
          },
        });
        return { code: result.outputText, map: result.sourceMapText };
      },
    },
  ],
  test: {
    globals: true,
    root: './',
    // Dropping a test database waits for a disk checkpoint, slow when files run in parallel.
    hookTimeout: 60_000,
    // Sign-in tests hash many passwords: over the default 5s when the CPU is busy.
    testTimeout: 30_000,
    include: ['**/*.e2e-spec.ts'],
  },
});
