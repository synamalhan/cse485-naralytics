import dotenv from 'dotenv';

dotenv.config();

export interface AppConfig {
  port: number;
  ollamaBaseUrl: string;
  ollamaModel: string;
  logLevel: 'debug' | 'info' | 'warn' | 'error';
}

export const config: AppConfig = {
  port: Number(process.env.PORT) || 4000,
  ollamaBaseUrl: process.env.OLLAMA_BASE_URL || 'http://localhost:11434',
  ollamaModel: process.env.OLLAMA_MODEL || 'mistral',
  logLevel: (process.env.LOG_LEVEL as AppConfig['logLevel']) || 'debug',
};
