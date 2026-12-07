import { withDb } from './cli.js';
import { runSender } from './sender.js';

// Entry point for the scheduled GitHub Action (.github/workflows/whatsapp-invites.yml).
const keepalive = process.argv.includes('--keepalive') || process.env.KEEPALIVE === 'true';
withDb((db) => runSender(db, { keepalive }));
