import { RuntimeBackendDevice } from '../inference/InferenceEngine';
import {
  BackendCapability,
  DeviceProfile,
  InferenceBackendId,
  MeasuredMemorySnapshot,
  MemoryPressureLevel,
  PlatformOS,
} from '../types';
import { DeviceCapabilityDb } from './DeviceCapabilityDb';

export interface RawHardwareFacts {
  platform: PlatformOS;
  osVersion: string;
  manufacturer: string;
  deviceModel: string;
  deviceId: string;
  chipset: string | null;
  cpuArchitecture: string;
  /** Detected logical CPU core count, or null if platform API does not expose it */
  cpuCoreCount: number | null;
  /** Only capabilities explicitly detected from OS/runtime, never fabricated */
  cpuCapabilities: string[];
  gpuName: string | null;
  totalRamBytes: number;
  usedRamBytes: number | null;
  availableStorageBytes: number;
  isTablet: boolean;
}

export interface HardwareProbeProvider {
  collectFacts(): Promise<RawHardwareFacts>;
  queryRuntimeBackends(): Promise<RuntimeBackendDevice[]>;
  captureMemorySnapshot(): Promise<MeasuredMemorySnapshot>;
}

function computeMemoryPressure(
  totalRamBytes: number,
  availableRamBytes: number | null,
): MemoryPressureLevel {
  if (availableRamBytes === null || totalRamBytes <= 0) {
    return 'NORMAL';
  }
  const freeRatio = availableRamBytes / totalRamBytes;
  if (freeRatio < 0.12) return 'CRITICAL';
  if (freeRatio < 0.22) return 'HIGH';
  if (freeRatio < 0.35) return 'MODERATE';
  return 'NORMAL';
}

/**
 * Dynamic Hardware Profiling Engine.
 * Strictly separates detected hardware facts, runtime-verified acceleration
 * (confirmed via llama.rn getBackendDevicesInfo), theoretical capability rules,
 * and experimental backends. Never advertises a backend as verified without runtime evidence.
 */
export class DeviceProfiler {
  constructor(
    private readonly provider: HardwareProbeProvider,
    private readonly capabilityDb: DeviceCapabilityDb = new DeviceCapabilityDb(),
  ) {}

  async profileDevice(): Promise<DeviceProfile> {
    const [facts, runtimeDevices] = await Promise.all([
      this.provider.collectFacts(),
      this.provider.queryRuntimeBackends(),
    ]);

    const fingerprint = [
      facts.manufacturer,
      facts.deviceModel,
      facts.deviceId,
      facts.chipset ?? '',
      facts.gpuName ?? '',
    ].join(' ');
    const rule = this.capabilityDb.matchRule(facts.platform, fingerprint);

    const availableRamBytes =
      facts.usedRamBytes !== null
        ? Math.max(0, facts.totalRamBytes - facts.usedRamBytes)
        : null;

    const runtimeMemoryLimitBytes = Math.floor(
      facts.totalRamBytes * rule.safeProcessMemoryFraction,
    );

    const backends = this.resolveBackends(facts, runtimeDevices, rule.supportsOpenCLInLlamaRn);
    const recommendedBackend = this.selectRecommendedBackend(facts.platform, backends);

    return {
      profileId: `${facts.platform}:${facts.deviceId}:${Math.round(facts.totalRamBytes / 1024 ** 3)}gb`,
      collectedAt: new Date().toISOString(),
      platform: facts.platform,
      osVersion: facts.osVersion,
      manufacturer: facts.manufacturer,
      deviceModel: facts.deviceModel,
      deviceId: facts.deviceId,
      chipset: facts.chipset ?? `Undetected (${rule.chipsetClass})`,
      cpuArchitecture: facts.cpuArchitecture,
      cpuCoreCount: facts.cpuCoreCount !== null && facts.cpuCoreCount > 0 ? facts.cpuCoreCount : null,
      cpuCapabilities: [...facts.cpuCapabilities],
      gpuName: facts.gpuName ?? 'Undetected GPU',
      totalRamBytes: facts.totalRamBytes,
      availableRamBytes,
      runtimeMemoryLimitBytes,
      availableStorageBytes: facts.availableStorageBytes,
      isTablet: facts.isTablet,
      memoryPressure: computeMemoryPressure(facts.totalRamBytes, availableRamBytes),
      backends,
      recommendedBackend,
    };
  }

  async captureMemorySnapshot(): Promise<MeasuredMemorySnapshot> {
    return this.provider.captureMemorySnapshot();
  }

  private resolveBackends(
    facts: RawHardwareFacts,
    runtimeDevices: RuntimeBackendDevice[],
    ruleAllowsOpenCL: boolean,
  ): BackendCapability[] {
    const archLower = facts.cpuArchitecture.toLowerCase();
    const isArm64 = archLower.includes('arm64') || archLower.includes('aarch64');

    const findRuntime = (match: (d: RuntimeBackendDevice) => boolean) =>
      runtimeDevices.find(match);

    const metalDev = findRuntime((d) => d.backend.toLowerCase().includes('metal'));
    const openclDev = findRuntime((d) => d.backend.toLowerCase().includes('opencl'));
    const htpDev = findRuntime(
      (d) =>
        d.backend.toLowerCase().includes('htp') ||
        d.backend.toLowerCase().includes('hexagon') ||
        d.deviceName.toUpperCase().startsWith('HTP'),
    );

    const list: BackendCapability[] = [];

    if (facts.platform === 'ios') {
      const isSimulator = facts.deviceModel.toLowerCase().includes('simulator');
      if (metalDev && !isSimulator) {
        list.push({
          id: 'metal',
          displayName: 'Apple Metal GPU',
          available: true,
          verifiedByRuntime: true,
          verificationStatus: 'runtime_verified',
          experimental: false,
          deviceName: metalDev.deviceName,
          maxMemoryBytes: metalDev.maxMemoryBytes,
        });
      } else if (!isSimulator) {
        // Hardware is physical iOS/iPadOS, but runtime did not return a Metal device yet
        list.push({
          id: 'metal',
          displayName: 'Apple Metal GPU',
          available: false,
          verifiedByRuntime: false,
          verificationStatus: 'theoretical_only',
          experimental: false,
          deviceName: facts.gpuName ?? undefined,
          reasonUnavailable:
            'Metal was not reported by llama.rn runtime probe; falling back to CPU until runtime verifies Metal.',
        });
      } else {
        list.push({
          id: 'metal',
          displayName: 'Apple Metal GPU',
          available: false,
          verifiedByRuntime: false,
          verificationStatus: 'unavailable',
          experimental: false,
          reasonUnavailable: 'iOS Simulator does not expose Metal acceleration for llama.rn; CPU fallback active.',
        });
      }
    } else {
      // Android: NEVER claim GPU acceleration without runtime verification
      const openClVerified = Boolean(openclDev);
      if (openClVerified && ruleAllowsOpenCL) {
        list.push({
          id: 'opencl',
          displayName: 'Android OpenCL GPU',
          available: true,
          verifiedByRuntime: true,
          verificationStatus: 'runtime_verified',
          experimental: false,
          deviceName: openclDev!.deviceName,
          maxMemoryBytes: openclDev!.maxMemoryBytes,
        });
      } else if (openClVerified && !ruleAllowsOpenCL) {
        list.push({
          id: 'opencl',
          displayName: 'Android OpenCL GPU',
          available: false,
          verifiedByRuntime: true,
          verificationStatus: 'experimental_unverified',
          experimental: true,
          deviceName: openclDev!.deviceName,
          reasonUnavailable:
            'OpenCL device detected on non-Adreno 700+ GPU; not auto-selected due to driver stability variance.',
        });
      } else {
        list.push({
          id: 'opencl',
          displayName: 'Android OpenCL GPU',
          available: false,
          verifiedByRuntime: false,
          verificationStatus: ruleAllowsOpenCL ? 'theoretical_only' : 'unavailable',
          experimental: false,
          reasonUnavailable:
            'OpenCL backend was not verified by llama.rn on this device; ARM64 CPU baseline will be used.',
        });
      }

      list.push({
        id: 'hexagon_experimental',
        displayName: 'Qualcomm Hexagon NPU (Experimental)',
        available: Boolean(htpDev),
        verifiedByRuntime: Boolean(htpDev),
        verificationStatus: htpDev ? 'experimental_unverified' : 'unavailable',
        experimental: true,
        deviceName: htpDev?.deviceName,
        maxMemoryBytes: htpDev?.maxMemoryBytes,
        reasonUnavailable: htpDev
          ? 'Experimental opt-in backend; never auto-selected.'
          : 'No Hexagon HTP runtime device detected by llama.rn.',
      });
    }

    list.push({
      id: isArm64 ? 'cpu_arm64_neon' : 'cpu_generic',
      displayName: isArm64 ? 'ARM64 CPU (NEON baseline)' : 'Generic CPU',
      available: true,
      verifiedByRuntime: true,
      verificationStatus: 'runtime_verified',
      experimental: false,
      deviceName: facts.chipset ?? facts.cpuArchitecture,
    });

    return list;
  }

  private selectRecommendedBackend(
    platform: PlatformOS,
    backends: BackendCapability[],
  ): InferenceBackendId {
    if (platform === 'ios') {
      const metal = backends.find(
        (b) => b.id === 'metal' && b.available && b.verifiedByRuntime,
      );
      if (metal) return 'metal';
    } else {
      const opencl = backends.find(
        (b) =>
          b.id === 'opencl' &&
          b.available &&
          b.verifiedByRuntime &&
          !b.experimental,
      );
      if (opencl) return 'opencl';
    }
    const armCpu = backends.find((b) => b.id === 'cpu_arm64_neon' && b.available);
    return armCpu ? 'cpu_arm64_neon' : 'cpu_generic';
  }
}
