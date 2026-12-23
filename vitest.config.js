import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const rootDir = path.dirname(fileURLToPath(import.meta.url));
const implementationPrisma = path.resolve(rootDir, 'src/lib/prisma.js');
const testPrisma = path.resolve(rootDir, 'tests/integration/helpers/prisma.js');

// Redireciona o singleton de producao (Postgres/Supabase) para o client SQLite
// de teste, sem alterar o codigo de implementacao.
function replaceImplementationPrisma() {
  return {
    name: 'replace-implementation-prisma',
    enforce: 'pre',
    resolveId(source, importer) {
      if (!importer) return null;

      const resolved = path.resolve(path.dirname(importer), source);
      return resolved === implementationPrisma ? testPrisma : null;
    },
  };
}

export default defineConfig({
  plugins: [replaceImplementationPrisma()],
  test: {
    globals: true,
    environment: 'node',
    projects: [
      {
        test: {
          name: 'unit',
          globals: true,
          environment: 'node',
          include: ['tests/unit/**/*.test.js'],
          setupFiles: ['./tests/unit/setup.js'],
        },
      },
      {
        test: {
          name: 'integration',
          globals: true,
          environment: 'node',
          include: ['tests/integration/**/*.test.js'],
          setupFiles: ['./tests/integration/setup.js'],
          globalSetup: ['./tests/integration/global-setup.js'],
          fileParallelism: false,
        },
      },
    ],
  },
});
