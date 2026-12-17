import { loadConfig } from './config.js';
import { createDb, migrate } from './db.js';

const db = createDb(loadConfig().databaseUrl);
migrate(db)
  .then(a => { console.log(a.length ? `Applied: ${a.join(', ')}` : 'Database is up to date.'); return db.end(); })
  .catch(e => { console.error(e); process.exit(1); });
