import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';

// Load .env so OPENAI_API_KEY (and others) are available
dotenv.config();

export interface AppConfig {
  port: number;
  openaiApiKey: string | null;
  logLevel: 'debug' | 'info' | 'warn' | 'error';
}

function loadConfigFile(): Partial<AppConfig> {
  const configPath = path.join(__dirname, '..', 'config.json');
  if (!fs.existsSync(configPath)) {
    return {};
  }

  try {
    const raw = fs.readFileSync(configPath, 'utf-8');
    const parsed = JSON.parse(raw);
    return {
      port: typeof parsed.port === 'number' ? parsed.port : undefined,
      openaiApiKey:
        typeof parsed.openaiApiKey === 'string' ? parsed.openaiApiKey : undefined,
      logLevel:
        parsed.logLevel === 'debug' ||
        parsed.logLevel === 'info' ||
        parsed.logLevel === 'warn' ||
        parsed.logLevel === 'error'
          ? parsed.logLevel
          : undefined,
    };
  } catch (err) {
    // Fallback to env vars if config.json is invalid
    return {};
  }
}

const fileConfig = loadConfigFile();

export const config: AppConfig = {
  port: Number(process.env.PORT) || fileConfig.port || 4000,
  openaiApiKey:
    (process.env.OPENAI_API_KEY as string | undefined) ??
    fileConfig.openaiApiKey ??
    null,
  logLevel:
    (process.env.LOG_LEVEL as AppConfig['logLevel']) ||
    fileConfig.logLevel ||
    'debug',
};

