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
  chipset: string;
  cpuArchitecture: string;
  cpuCoreCount: number;
  cpuCapabilities: string[];
  gpuName: string;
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
 * Collects live OS/hardware telemetry + llama.rn runtime backend probes
 * to construct a DeviceProfile without hardcoded vendor recommendations.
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

    const fingerprint = `${facts.manufacturer} ${facts.deviceModel} ${facts.deviceId} ${facts.chipset} ${facts.gpuName}`;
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
      profileId: `${facts.platform}:${facts.deviceId}:${Math.round(facts.totalRamBytes / (1024 ** 3))}gb`,
      collectedAt: new Date().toISOString(),
      platform: facts.platform,
      osVersion: facts.osVersion,
      manufacturer: facts.manufacturer,
      deviceModel: facts.deviceModel,
      deviceId: facts.deviceId,
      chipset: facts.chipset || rule.chipsetClass,
      cpuArchitecture: facts.cpuArchitecture,
      cpuCoreCount: Math.max(1, facts.cpuCoreCount),
      cpuCapabilities: facts.cpuCapabilities,
      gpuName: facts.gpuName,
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
    const isArm64 = facts.cpuArchitecture.toLowerCase().includes('arm64') ||
      facts.cpuArchitecture.toLowerCase().includes('aarch64');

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
      list.push({
        id: 'metal',
        displayName: 'Apple Metal GPU',
        available: Boolean(metalDev) || !facts.deviceModel.toLowerCase().includes('simulator'),
        verifiedByRuntime: Boolean(metalDev),
        experimental: false,
        deviceName: metalDev?.deviceName ?? facts.gpuName,
        maxMemoryBytes: metalDev?.maxMemoryBytes,
        reasonUnavailable: facts.deviceModel.toLowerCase().includes('simulator')
          ? 'iOS Simulator runs on CPU fallback; Metal requires physical Apple Silicon hardware.'
          : undefined,
      });
    } else {
      const openClAvailable = Boolean(openclDev) && ruleAllowsOpenCL;
      list.push({
        id: 'opencl',
        displayName: 'Android OpenCL GPU (Adreno 700+)',
        available: openClAvailable,
        verifiedByRuntime: Boolean(openclDev),
        experimental: false,
        deviceName: openclDev?.deviceName,
        maxMemoryBytes: openclDev?.maxMemoryBytes,
        reasonUnavailable: openClAvailable
          ? undefined
          : 'OpenCL GPU backend was not reported by llama.rn on this device; CPU fallback will be used.',
      });

      list.push({
        id: 'hexagon_experimental',
        displayName: 'Qualcomm Hexagon NPU (Experimental)',
        available: Boolean(htpDev),
        verifiedByRuntime: Boolean(htpDev),
        experimental: true,
        deviceName: htpDev?.deviceName,
        maxMemoryBytes: htpDev?.maxMemoryBytes,
        reasonUnavailable: htpDev
          ? undefined
          : 'No Hexagon HTP runtime device detected by llama.rn.',
      });
    }

    list.push({
      id: isArm64 ? 'cpu_arm64_neon' : 'cpu_generic',
      displayName: isArm64 ? 'ARM64 CPU (NEON / dotprod / i8mm)' : 'Generic CPU',
      available: true,
      verifiedByRuntime: true,
      experimental: false,
      deviceName: facts.chipset || facts.cpuArchitecture,
    });

    return list;
  }

  private selectRecommendedBackend(
    platform: PlatformOS,
    backends: BackendCapability[],
  ): InferenceBackendId {
    if (platform === 'ios') {
      const metal = backends.find((b) => b.id === 'metal' && b.available);
      if (metal) return 'metal';
    } else {
      // Never auto-select experimental Hexagon NPU; prefer verified OpenCL or ARM64 CPU
      const opencl = backends.find((b) => b.id === 'opencl' && b.available && b.verifiedByRuntime);
      if (opencl) return 'opencl';
    }
    const armCpu = backends.find((b) => b.id === 'cpu_arm64_neon' && b.available);
    return armCpu ? 'cpu_arm64_neon' : 'cpu_generic';
  }
}
