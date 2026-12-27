import React, { useEffect } from 'react';
import { Platform, StatusBar } from 'react-native';
import DeviceInfo from 'react-native-device-info';
import { DeviceProfiler } from './hardware/DeviceProfiler';
import { RootNavigator } from './navigation/RootNavigator';
import { useAppStore } from './state/useAppStore';
import { useResponsiveLayout } from './theme/useResponsiveLayout';

export const App: React.FC = () => {
  const { theme } = useResponsiveLayout();
  const bootstrap = useAppStore((s) => s.bootstrap);
  const engine = useAppStore((s) => s.engine);

  useEffect(() => {
    const profiler = new DeviceProfiler({
      collectFacts: async () => {
        const [
          manufacturer,
          totalRamBytes,
          usedRamBytes,
          availableStorageBytes,
          hardware,
          abis,
        ] = await Promise.all([
          DeviceInfo.getManufacturer(),
          DeviceInfo.getTotalMemory(),
          DeviceInfo.getUsedMemory().catch(() => null),
          DeviceInfo.getFreeDiskStorage(),
          DeviceInfo.getHardware().catch(() => ''),
          DeviceInfo.supportedAbis().catch(() => ['arm64-v8a']),
        ]);

        const os: 'ios' | 'android' = Platform.OS === 'ios' ? 'ios' : 'android';
        return {
          platform: os,
          osVersion: DeviceInfo.getSystemVersion(),
          manufacturer,
          deviceModel: DeviceInfo.getModel(),
          deviceId: DeviceInfo.getDeviceId(),
          chipset: hardware || DeviceInfo.getDeviceId(),
          cpuArchitecture: abis[0] ?? 'arm64',
          cpuCoreCount: 8,
          cpuCapabilities: ['neon', 'dotprod'],
          gpuName: os === 'ios' ? 'Apple Silicon GPU' : hardware || 'Mobile GPU',
          totalRamBytes,
          usedRamBytes,
          availableStorageBytes,
          isTablet: DeviceInfo.isTablet(),
        };
      },
      queryRuntimeBackends: () => engine.queryRuntimeBackends(),
      captureMemorySnapshot: async () => {
        const [total, used] = await Promise.all([
          DeviceInfo.getTotalMemory().catch(() => null),
          DeviceInfo.getUsedMemory().catch(() => null),
        ]);
        return {
          metricSource: 'measured',
          rssBytes: used,
          availableRamBytes: total !== null && used !== null ? Math.max(0, total - used) : null,
          capturedAt: new Date().toISOString(),
        };
      },
    });

    bootstrap(profiler);
  }, [bootstrap, engine]);

  return (
    <>
      <StatusBar barStyle={theme.mode === 'dark' ? 'light-content' : 'dark-content'} />
      <RootNavigator />
    </>
  );
};

export default App;
