import path from 'node:path';
import { defineConfig } from 'prisma/config';
import { TEST_DATABASE_URL } from '../tests/integration/test-database.js';

const rootDir = path.resolve(import.meta.dirname, '..');

export default defineConfig({
  schema: path.resolve(rootDir, 'prisma/schema.test.prisma'),
  datasource: {
    url: TEST_DATABASE_URL,
  },
});
