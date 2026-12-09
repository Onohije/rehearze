import type { Config } from '../config.js';
import { FakeProvider } from './fake.js';
import { anthropicProvider } from './llm.js';
import type { AiProvider } from './types.js';

export function createAi(cfg: Config): AiProvider {
  return cfg.AI_PROVIDER === 'anthropic' ? anthropicProvider(cfg.ANTHROPIC_API_KEY!, cfg.ANTHROPIC_MODEL) : new FakeProvider();
}
