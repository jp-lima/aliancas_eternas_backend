import { PrismaBetterSqlite3 } from '@prisma/adapter-better-sqlite3';
import { PrismaClient } from '../../generated/prisma/client.ts';
import { TEST_DATABASE_URL } from '../test-database.js';

const adapter = new PrismaBetterSqlite3({ url: TEST_DATABASE_URL });

export const prisma = new PrismaClient({ adapter });
