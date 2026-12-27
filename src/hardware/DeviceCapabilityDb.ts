import { InferenceBackendId, PlatformOS } from '../types';

export interface HardwareCapabilityRule {
  id: string;
  platform: PlatformOS;
  matchPattern: string; // RegExp source matched against chipset/GPU/device string
  chipsetClass: string;
  preferredBackend: InferenceBackendId;
  supportsMetal: boolean;
  supportsOpenCLInLlamaRn: boolean;
  supportsHexagonExperimental: boolean;
  /** Fraction of total RAM safely usable by the app process (respecting OS Jetsam/LMK) */
  safeProcessMemoryFraction: number;
  notes: string;
}

/**
 * Updatable hardware capability database.
 * Rules describe architectural backend compatibility verified for llama.rn@0.13.1.
 * Note: Vulkan is intentionally omitted because mybigday/llama.rn does not compile
 * llama.cpp's Vulkan backend in its prebuilt Android libraries.
 */
export const DEFAULT_CAPABILITY_RULES: HardwareCapabilityRule[] = [
  {
    id: 'ios-apple-m-series',
    platform: 'ios',
    matchPattern: '(apple\\s*m[1-9]|ipad13,1[67]|ipad14,|ipad16,)',
    chipsetClass: 'Apple Silicon M-Series (Unified Memory)',
    preferredBackend: 'metal',
    supportsMetal: true,
    supportsOpenCLInLlamaRn: false,
    supportsHexagonExperimental: false,
    safeProcessMemoryFraction: 0.72, // With com.apple.developer.kernel.increased-memory-limit
    notes: 'High-bandwidth unified memory with Metal GPU offload; reserve ~28% for iPadOS and system services.',
  },
  {
    id: 'ios-apple-a-series',
    platform: 'ios',
    matchPattern: '(apple\\s*a1[4-9]|iphone1[3-9],|ipad)',
    chipsetClass: 'Apple Silicon A-Series (Unified Memory)',
    preferredBackend: 'metal',
    supportsMetal: true,
    supportsOpenCLInLlamaRn: false,
    supportsHexagonExperimental: false,
    safeProcessMemoryFraction: 0.62,
    notes: 'iOS Jetsam enforces stricter ceilings on phones; Metal acceleration recommended with conservative KV cache.',
  },
  {
    id: 'android-adreno-7xx-8xx',
    platform: 'android',
    matchPattern: '(adreno\\s*(tm\\s*)?[78]\\d\\d|sm8[4-8]\\d\\d|snapdragon\\s*8\\s*(gen|elite))',
    chipsetClass: 'ARM64 + Adreno 700/800 Series GPU',
    preferredBackend: 'opencl',
    supportsMetal: false,
    supportsOpenCLInLlamaRn: true,
    supportsHexagonExperimental: true,
    safeProcessMemoryFraction: 0.65,
    notes: 'Supports llama.rn OpenCL backend on verified Adreno 700+ drivers and opt-in experimental Hexagon HTP; falls back to ARM64 NEON CPU automatically if runtime probe fails.',
  },
  {
    id: 'android-generic-arm64',
    platform: 'android',
    matchPattern: '.*',
    chipsetClass: 'Generic ARM64 Android Device',
    preferredBackend: 'cpu_arm64_neon',
    supportsMetal: false,
    supportsOpenCLInLlamaRn: false,
    supportsHexagonExperimental: false,
    safeProcessMemoryFraction: 0.60,
    notes: 'Uses llama.rn runtime-selected ARM64 NEON (dotprod/i8mm) CPU kernels. GPU offload enabled only if runtime backend probe confirms a supported device.',
  },
];

export class DeviceCapabilityDb {
  private rules: HardwareCapabilityRule[];

  constructor(initialRules: HardwareCapabilityRule[] = DEFAULT_CAPABILITY_RULES) {
    this.rules = [...initialRules];
  }

  getRules(): HardwareCapabilityRule[] {
    return [...this.rules];
  }

  /**
   * Allows updating capability rules dynamically (e.g., from a newer local JSON bundle)
   * without requiring architectural or code changes.
   */
  updateRules(newRules: HardwareCapabilityRule[]): void {
    if (newRules.length > 0) {
      this.rules = [...newRules];
    }
  }

  matchRule(platform: PlatformOS, fingerprint: string): HardwareCapabilityRule {
    const normalized = fingerprint.toLowerCase();
    for (const rule of this.rules) {
      if (rule.platform !== platform) continue;
      if (new RegExp(rule.matchPattern, 'i').test(normalized)) {
        return rule;
      }
    }
    return this.rules[this.rules.length - 1];
  }
}
