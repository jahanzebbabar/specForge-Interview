import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { createDb, migrate } from './db.js';
import { claudeGateway, offlineGateway } from './llm.js';

const cfg = loadConfig();
cfg.webDist ??= path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../web/dist');
const db = createDb(cfg.databaseUrl);
await migrate(db);
const llm = cfg.llmEnabled ? claudeGateway({ model: cfg.claudeModel, timeoutMs: cfg.llmTimeoutMs }) : offlineGateway();
createApp(db, cfg, llm).listen(cfg.port, () => {
  console.log(`SpecForge API on http://localhost:${cfg.port} (Claude: ${llm.available ? cfg.claudeModel : 'off, offline extractor only'})`);
});
