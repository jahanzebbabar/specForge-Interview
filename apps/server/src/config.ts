// Runtime configuration from the environment.
export interface Config {
  port: number;
  databaseUrl: string;
  /** Model used for decomposition and "Explain this". Server-side only; no key ever reaches the browser. */
  claudeModel: string;
  llmEnabled: boolean;
  llmTimeoutMs: number;
  cookieSecure: boolean;
  sessionDays: number;
  webDist: string | null;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  return {
    port: Number(env.PORT || 8080),
    databaseUrl: env.DATABASE_URL || 'postgres://specforge:specforge@localhost:5432/specforge',
    claudeModel: env.CLAUDE_MODEL || 'claude-opus-5-5',
    llmEnabled: env.LLM_ENABLED !== 'false' && !!(env.ANTHROPIC_API_KEY || env.ANTHROPIC_AUTH_TOKEN || env.ANTHROPIC_PROFILE),
    llmTimeoutMs: Number(env.LLM_TIMEOUT_MS || 30000),
    cookieSecure: env.COOKIE_SECURE ? env.COOKIE_SECURE === 'true' : env.NODE_ENV === 'production',
    sessionDays: Number(env.SESSION_DAYS || 7),
    webDist: env.WEB_DIST || null
  };
}
