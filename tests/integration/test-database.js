import path from 'node:path';

const rootDir = path.resolve(import.meta.dirname, '../..');

export const TEST_DB_PATH = path.join(rootDir, 'tests/integration/.tmp/test.db');
export const TEST_DATABASE_URL = `file:${TEST_DB_PATH}`;
