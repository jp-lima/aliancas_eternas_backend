import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { TEST_DB_PATH } from './test-database.js';

const rootDir = path.resolve(import.meta.dirname, '../..');
const prismaBin = path.join(rootDir, 'node_modules/.bin/prisma');

function runPrisma(args) {
  execFileSync(prismaBin, args, {
    cwd: rootDir,
    stdio: 'pipe',
  });
}

export default function globalSetup() {
  rmSync(TEST_DB_PATH, { force: true });
  mkdirSync(path.dirname(TEST_DB_PATH), { recursive: true });

  runPrisma(['generate', '--config', 'prisma/config.test.ts']);
  runPrisma(['db', 'push', '--config', 'prisma/config.test.ts']);
}
