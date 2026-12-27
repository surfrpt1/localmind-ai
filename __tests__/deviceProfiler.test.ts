import { DeviceProfiler, HardwareProbeProvider } from '../src/hardware/DeviceProfiler';

const GIB = 1024 * 1024 * 1024;

describe('DeviceProfiler', () => {
  test('profiles iPad Air 5 (Apple M1, 8 GB unified memory) with verified Metal backend', async () => {
    const provider: HardwareProbeProvider = {
      collectFacts: async () => ({
        platform: 'ios',
        osVersion: '18.2',
        manufacturer: 'Apple',
        deviceModel: 'iPad Air (5th generation)',
        deviceId: 'iPad13,16',
        chipset: 'Apple M1',
        cpuArchitecture: 'arm64',
        cpuCoreCount: 8,
        cpuCapabilities: ['neon', 'fp16', 'dotprod', 'i8mm'],
        gpuName: 'Apple M1 8-core GPU',
        totalRamBytes: 8 * GIB,
        usedRamBytes: 2.2 * GIB,
        availableStorageBytes: 120 * GIB,
        isTablet: true,
      }),
      queryRuntimeBackends: async () => [
        { backend: 'Metal', type: 'gpu', deviceName: 'Apple M1', maxMemoryBytes: 5.5 * GIB },
      ],
      captureMemorySnapshot: async () => ({
        metricSource: 'measured',
        rssBytes: 2.2 * GIB,
        availableRamBytes: 5.8 * GIB,
        capturedAt: new Date().toISOString(),
      }),
    };

    const profiler = new DeviceProfiler(provider);
    const profile = await profiler.profileDevice();

    expect(profile.platform).toBe('ios');
    expect(profile.isTablet).toBe(true);
    expect(profile.recommendedBackend).toBe('metal');
    expect(profile.memoryPressure).toBe('NORMAL');
    expect(profile.backends.find((b) => b.id === 'metal')?.verifiedByRuntime).toBe(true);
    expect(profile.runtimeMemoryLimitBytes).toBeGreaterThan(5 * GIB);
  });

  test('falls back to ARM64 NEON CPU on generic Android device without verified OpenCL runtime', async () => {
    const provider: HardwareProbeProvider = {
      collectFacts: async () => ({
        platform: 'android',
        osVersion: '15',
        manufacturer: 'GenericOEM',
        deviceModel: 'ARM64 Phone',
        deviceId: 'arm64_generic',
        chipset: 'Dimensity 8300',
        cpuArchitecture: 'arm64-v8a',
        cpuCoreCount: 8,
        cpuCapabilities: ['neon', 'dotprod'],
        gpuName: 'Mali-G615',
        totalRamBytes: 8 * GIB,
        usedRamBytes: 5.6 * GIB,
        availableStorageBytes: 40 * GIB,
        isTablet: false,
      }),
      queryRuntimeBackends: async () => [],
      captureMemorySnapshot: async () => ({
        metricSource: 'measured',
        rssBytes: 5.6 * GIB,
        availableRamBytes: 2.4 * GIB,
        capturedAt: new Date().toISOString(),
      }),
    };

    const profiler = new DeviceProfiler(provider);
    const profile = await profiler.profileDevice();

    expect(profile.recommendedBackend).toBe('cpu_arm64_neon');
    expect(profile.backends.find((b) => b.id === 'opencl')?.available).toBe(false);
    expect(profile.memoryPressure).toBe('MODERATE');
  });

  test('enables OpenCL on Android only when runtime confirms Adreno 700+ OpenCL device', async () => {
    const provider: HardwareProbeProvider = {
      collectFacts: async () => ({
        platform: 'android',
        osVersion: '15',
        manufacturer: 'AndroidFlagship',
        deviceModel: 'Flagship Phone',
        deviceId: 'sm8650',
        chipset: 'Snapdragon 8 Gen 3',
        cpuArchitecture: 'arm64-v8a',
        cpuCoreCount: 8,
        cpuCapabilities: ['neon', 'dotprod', 'i8mm'],
        gpuName: 'Adreno 750',
        totalRamBytes: 12 * GIB,
        usedRamBytes: 3.5 * GIB,
        availableStorageBytes: 180 * GIB,
        isTablet: false,
      }),
      queryRuntimeBackends: async () => [
        { backend: 'OpenCL', type: 'gpu', deviceName: 'Qualcomm Adreno 750', maxMemoryBytes: 6 * GIB },
        { backend: 'HTP', type: 'npu', deviceName: 'HTP0', maxMemoryBytes: 4 * GIB },
      ],
      captureMemorySnapshot: async () => ({
        metricSource: 'measured',
        rssBytes: 3.5 * GIB,
        availableRamBytes: 8.5 * GIB,
        capturedAt: new Date().toISOString(),
      }),
    };

    const profiler = new DeviceProfiler(provider);
    const profile = await profiler.profileDevice();

    expect(profile.recommendedBackend).toBe('opencl');
    expect(profile.backends.find((b) => b.id === 'opencl')?.available).toBe(true);
    // Experimental Hexagon is detected but NOT auto-selected
    expect(profile.backends.find((b) => b.id === 'hexagon_experimental')?.experimental).toBe(true);
    expect(profile.recommendedBackend).not.toBe('hexagon_experimental');
  });
});
