import fs from 'node:fs';
import { MongoClient } from 'mongodb';

/**
 * Shared CLI plumbing: env from the site's ../.env when run locally (GitHub
 * Actions passes secrets as env instead), one Mongo connection, and an exit
 * code. Errors print their code only, never values.
 */
export async function withDb(fn) {
  if ((!process.env.MONGODB_URI || !process.env.WA_AUTH_KEY) && fs.existsSync('../.env')) {
    process.loadEnvFile('../.env');
  }
  let code = 1;
  try {
    if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI is not set (env or ../.env)');
    const client = new MongoClient(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 15_000 });
    await client.connect();
    try {
      code = (await fn(client.db())) ?? 0;
    } finally {
      await client.close();
    }
  } catch (error) {
    const hint = error.code === 'logged-out'
      ? ' WhatsApp unlinked this device; run `npm run pair -- --force`.'
      : '';
    console.error(`failed: ${error.code || error.message}.${hint}`);
    code = 1;
  }
  process.exit(code);
}
