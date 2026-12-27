import { QuantizationType } from '../types';

export interface QuantizationSpec {
  type: QuantizationType;
  bitsPerWeight: number;
  qualityRank: number; // 1 (lowest) to 10 (highest)
  recommendedForMobile: boolean;
  summary: string;
}

export const QUANTIZATION_CATALOG: Record<QuantizationType, QuantizationSpec> = {
  Q2_K: {
    type: 'Q2_K',
    bitsPerWeight: 2.63,
    qualityRank: 2,
    recommendedForMobile: false,
    summary: 'Ultra-compact 2-bit quantization; significant perplexity degradation, emergency fallback only.',
  },
  Q3_K_S: {
    type: 'Q3_K_S',
    bitsPerWeight: 3.5,
    qualityRank: 3,
    recommendedForMobile: false,
    summary: 'Small 3-bit K-quant; noticeable reasoning loss on models under 7B.',
  },
  Q3_K_M: {
    type: 'Q3_K_M',
    bitsPerWeight: 3.91,
    qualityRank: 4,
    recommendedForMobile: true,
    summary: 'Medium 3-bit K-quant; practical for fitting 7B–8B models on 6 GB devices.',
  },
  Q3_K_L: {
    type: 'Q3_K_L',
    bitsPerWeight: 4.27,
    qualityRank: 5,
    recommendedForMobile: true,
    summary: 'Large 3-bit K-quant; close to Q4_0 size with stronger attention precision.',
  },
  Q4_0: {
    type: 'Q4_0',
    bitsPerWeight: 4.5,
    qualityRank: 6,
    recommendedForMobile: true,
    summary: 'Legacy 4-bit block quantization; fast ARM NEON & OpenCL kernels, slightly lower quality than Q4_K_M.',
  },
  Q4_K_S: {
    type: 'Q4_K_S',
    bitsPerWeight: 4.58,
    qualityRank: 6,
    recommendedForMobile: true,
    summary: 'Small 4-bit K-quant; strong memory efficiency with minor quality trade-off vs Q4_K_M.',
  },
  Q4_K_M: {
    type: 'Q4_K_M',
    bitsPerWeight: 4.85,
    qualityRank: 8,
    recommendedForMobile: true,
    summary: 'Balanced 4-bit K-quant; best default trade-off between intelligence, memory, and speed.',
  },
  Q5_0: {
    type: 'Q5_0',
    bitsPerWeight: 5.5,
    qualityRank: 8,
    recommendedForMobile: true,
    summary: 'Legacy 5-bit quantization; higher precision than Q4_K_M with modest RAM increase.',
  },
  Q5_K_S: {
    type: 'Q5_K_S',
    bitsPerWeight: 5.54,
    qualityRank: 8,
    recommendedForMobile: true,
    summary: 'Small 5-bit K-quant; near-lossless quality on 3B–8B models.',
  },
  Q5_K_M: {
    type: 'Q5_K_M',
    bitsPerWeight: 5.69,
    qualityRank: 9,
    recommendedForMobile: true,
    summary: 'Medium 5-bit K-quant; excellent coding and instruction fidelity when RAM allows.',
  },
  Q6_K: {
    type: 'Q6_K',
    bitsPerWeight: 6.56,
    qualityRank: 9,
    recommendedForMobile: false,
    summary: 'High-precision 6-bit K-quant; near FP16 quality, best suited for <=4B models on 8 GB+ devices.',
  },
  Q8_0: {
    type: 'Q8_0',
    bitsPerWeight: 8.5,
    qualityRank: 10,
    recommendedForMobile: false,
    summary: '8-bit reference quantization; minimal quality loss, heavy memory bandwidth demand.',
  },
  F16: {
    type: 'F16',
    bitsPerWeight: 16.0,
    qualityRank: 10,
    recommendedForMobile: false,
    summary: 'Unquantized half-precision weights; generally impractical on mobile except sub-1B models.',
  },
  UNKNOWN: {
    type: 'UNKNOWN',
    bitsPerWeight: 4.85,
    qualityRank: 5,
    recommendedForMobile: false,
    summary: 'Unrecognized quantization; inspect GGUF metadata before loading.',
  },
};

export const SUPPORTED_MODEL_FAMILIES = [
  'Qwen',
  'Llama',
  'Gemma',
  'Mistral',
  'Phi',
  'DeepSeek',
  'SmolLM',
] as const;

export function suggestSmallerQuantization(current: QuantizationType): QuantizationType | undefined {
  const ladder: QuantizationType[] = [
    'F16',
    'Q8_0',
    'Q6_K',
    'Q5_K_M',
    'Q5_K_S',
    'Q5_0',
    'Q4_K_M',
    'Q4_K_S',
    'Q4_0',
    'Q3_K_M',
    'Q2_K',
  ];
  const idx = ladder.indexOf(current);
  if (idx === -1 || idx >= ladder.length - 1) {
    return undefined;
  }
  return ladder[idx + 1];
}
