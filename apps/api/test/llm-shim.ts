import { LlmProvider } from '../src/ai/llm.js';
export const LlmProviderForTest = (complete: ConstructorParameters<typeof LlmProvider>[1]) => new LlmProvider('test', complete);
