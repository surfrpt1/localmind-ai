export interface StandardizedEvalPrompt {
  id: string;
  category: 'reasoning' | 'coding' | 'instruction' | 'summarization';
  title: string;
  prompt: string;
  maxTokens: number;
}

export const STANDARDIZED_EVAL_PROMPTS: StandardizedEvalPrompt[] = [
  {
    id: 'eval-reasoning-1',
    category: 'reasoning',
    title: 'Multi-Step Logic',
    prompt:
      'A train travels 120 km at 60 km/h, stops for 15 minutes, then travels another 90 km at 90 km/h. What is the total elapsed time in hours and minutes? Show each step briefly.',
    maxTokens: 160,
  },
  {
    id: 'eval-coding-1',
    category: 'coding',
    title: 'TypeScript Function',
    prompt:
      'Write a TypeScript function `debounce<T extends (...args: unknown[]) => void>(fn: T, delayMs: number)` with proper cleanup and no external dependencies.',
    maxTokens: 220,
  },
  {
    id: 'eval-instruction-1',
    category: 'instruction',
    title: 'Strict JSON Output',
    prompt:
      'Return ONLY a valid JSON object with keys "status" (string), "items" (array of 3 fruits), and "count" (number matching items length). No markdown fences or extra prose.',
    maxTokens: 96,
  },
  {
    id: 'eval-summary-1',
    category: 'summarization',
    title: 'Concise Technical Summary',
    prompt:
      'Explain in exactly two sentences why KV cache quantization (such as Q8_0 or Q4_0) reduces memory usage during long-context LLM inference.',
    maxTokens: 120,
  },
];
