import { ModelOptimizer } from '../optimization/ModelOptimizer';
import { DeviceProfile, InstalledModel, OptimizationTier, StabilityRisk } from '../types';
import { estimateVisionOverheadBytes } from './VisionSupport';

export type ModelCompatibilityStatus = 'COMPATIBLE' | 'TIGHT' | 'INCOMPATIBLE' | 'UNKNOWN';
export type VisionCapabilityStatus = 'none' | 'projector_ready' | 'vision_active';

export interface ModelCapabilitySummary {
  formatLabel: string;
  capabilities: string[];
  estimatedRamBytes: number | null;
  estimatedVisionOverheadBytes: number | null;
  visionStatus: VisionCapabilityStatus;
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
 * Honesty invariant:
 * "Vision" is advertised strictly when a paired mmproj projector is attached AND
 * successfully initialized in the active runtime session. Audio/video remain out of scope
 * for Stage 8B-1.
 */
export function getModelCapabilitySummary(
  model: InstalledModel,
  device: DeviceProfile | null,
  options: { visionInitialized?: boolean } = {},
): ModelCapabilitySummary {
  const version = model.metadata.version || 3;
  const formatLabel = `GGUF v${version}`;
  const hasProjector = Boolean(model.mmproj);
  const visionActive = hasProjector && Boolean(options.visionInitialized);
  const capabilities: string[] = visionActive ? ['Text', 'Vision'] : ['Text'];
  const visionStatus: VisionCapabilityStatus = visionActive
    ? 'vision_active'
    : hasProjector
      ? 'projector_ready'
      : 'none';
  const visionOverhead = model.mmproj
    ? estimateVisionOverheadBytes(model.mmproj.fileSizeBytes)
    : null;

  if (!model.metadata.isSupportedByRuntime) {
    return {
      formatLabel,
      capabilities,
      estimatedRamBytes: null,
      estimatedVisionOverheadBytes: visionOverhead,
      visionStatus,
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
      estimatedVisionOverheadBytes: visionOverhead,
      visionStatus,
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
      estimatedVisionOverheadBytes: visionOverhead,
      visionStatus,
      recommendedTier: plan.recommendedTier,
      compatibilityStatus: 'INCOMPATIBLE',
      compatibilityLabel: 'Exceeds Safe RAM',
      stabilityRisk: 'UNSAFE',
    };
  }

  if (visionOverhead !== null && estimatedRamBytes + visionOverhead > device.runtimeMemoryLimitBytes) {
    return {
      formatLabel,
      capabilities,
      estimatedRamBytes,
      estimatedVisionOverheadBytes: visionOverhead,
      visionStatus,
      recommendedTier: plan.recommendedTier,
      compatibilityStatus: 'TIGHT',
      compatibilityLabel: 'Text OK · Vision Exceeds Safe RAM',
      stabilityRisk: 'HIGH',
    };
  }

  if (recProfile.stabilityRisk === 'HIGH' || recProfile.stabilityRisk === 'MODERATE') {
    return {
      formatLabel,
      capabilities,
      estimatedRamBytes,
      estimatedVisionOverheadBytes: visionOverhead,
      visionStatus,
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
    estimatedVisionOverheadBytes: visionOverhead,
    visionStatus,
    recommendedTier: plan.recommendedTier,
    compatibilityStatus: 'COMPATIBLE',
    compatibilityLabel: `Compatible (${plan.recommendedTier})`,
    stabilityRisk: recProfile.stabilityRisk,
  };
}
