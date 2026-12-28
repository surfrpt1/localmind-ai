import { ModelOptimizer } from '../optimization/ModelOptimizer';
import { DeviceProfile, InstalledModel, OptimizationTier, StabilityRisk } from '../types';

export type ModelCompatibilityStatus = 'COMPATIBLE' | 'TIGHT' | 'INCOMPATIBLE' | 'UNKNOWN';

export interface ModelCapabilitySummary {
  formatLabel: string;
  capabilities: string[];
  estimatedRamBytes: number | null;
  recommendedTier: OptimizationTier | null;
  compatibilityStatus: ModelCompatibilityStatus;
  compatibilityLabel: string;
  stabilityRisk: StabilityRisk | null;
}

const sharedOptimizer = new ModelOptimizer();

/**
 * Computes honest, inspectable model capability and memory compatibility metadata
 * for the Model Library and quick-switcher UI.
 *
 * Stage 8A honesty invariant:
 * LocalMind AI currently executes text GGUF inference only; multimodal vision/audio/video
 * capabilities are not advertised until their respective stages (8B–8D) are implemented.
 */
export function getModelCapabilitySummary(
  model: InstalledModel,
  device: DeviceProfile | null,
): ModelCapabilitySummary {
  const version = model.metadata.version || 3;
  const formatLabel = `GGUF v${version}`;
  const capabilities: string[] = ['Text'];

  if (!model.metadata.isSupportedByRuntime) {
    return {
      formatLabel,
      capabilities,
      estimatedRamBytes: null,
      recommendedTier: null,
      compatibilityStatus: 'INCOMPATIBLE',
      compatibilityLabel: 'Unsupported Architecture',
      stabilityRisk: 'UNSAFE',
    };
  }

  if (!device) {
    return {
      formatLabel,
      capabilities,
      estimatedRamBytes: null,
      recommendedTier: null,
      compatibilityStatus: 'UNKNOWN',
      compatibilityLabel: 'Profiling device...',
      stabilityRisk: null,
    };
  }

  const plan = sharedOptimizer.generatePlan(model, device);
  const recProfile = plan.profiles[plan.recommendedTier];
  const estimatedRamBytes = recProfile.memoryEstimate.totalModelFootprintBytes;

  if (!plan.compatible) {
    return {
      formatLabel,
      capabilities,
      estimatedRamBytes,
      recommendedTier: plan.recommendedTier,
      compatibilityStatus: 'INCOMPATIBLE',
      compatibilityLabel: 'Exceeds Safe RAM',
      stabilityRisk: 'UNSAFE',
    };
  }

  if (recProfile.stabilityRisk === 'HIGH' || recProfile.stabilityRisk === 'MODERATE') {
    return {
      formatLabel,
      capabilities,
      estimatedRamBytes,
      recommendedTier: plan.recommendedTier,
      compatibilityStatus: 'TIGHT',
      compatibilityLabel:
        recProfile.stabilityRisk === 'HIGH' ? 'Tight Headroom' : 'Moderate Headroom',
      stabilityRisk: recProfile.stabilityRisk,
    };
  }

  return {
    formatLabel,
    capabilities,
    estimatedRamBytes,
    recommendedTier: plan.recommendedTier,
    compatibilityStatus: 'COMPATIBLE',
    compatibilityLabel: `Compatible (${plan.recommendedTier})`,
    stabilityRisk: recProfile.stabilityRisk,
  };
}
