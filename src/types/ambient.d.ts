// Ambient type definitions aligned with verified package APIs
// Allows strict TypeScript verification across mobile & headless CI environments.

declare module 'llama.rn' {
  export type NativeBackendDeviceInfo = {
    backend: string;
    type: string;
    deviceName: string;
    maxMemorySize: number;
    metadata?: Record<string, unknown>;
  };

  export type ContextParams = {
    model: string;
    chat_template?: string;
    is_model_asset?: boolean;
    use_progress_callback?: boolean;
    n_ctx?: number;
    n_batch?: number;
    n_ubatch?: number;
    n_parallel?: number;
    n_threads?: number;
    n_gpu_layers?: number;
    devices?: string[];
    no_gpu_devices?: boolean;
    flash_attn_type?: 'auto' | 'on' | 'off';
    cache_type_k?: 'f16' | 'f32' | 'q8_0' | 'q4_0' | 'q4_1' | 'iq4_nl' | 'q5_0' | 'q5_1';
    cache_type_v?: 'f16' | 'f32' | 'q8_0' | 'q4_0' | 'q4_1' | 'iq4_nl' | 'q5_0' | 'q5_1';
    use_mlock?: boolean;
    use_mmap?: boolean;
    ctx_shift?: boolean;
    kv_unified?: boolean;
    embedding?: boolean;
  };

  export type RNLlamaOAICompatibleMessage = {
    role: string;
    content?: string;
    reasoning_content?: string;
  };

  export type TokenData = {
    token: string;
    content?: string;
    reasoning_content?: string;
    accumulated_text?: string;
  };

  export type NativeCompletionResultTimings = {
    cache_n: number;
    prompt_n: number;
    prompt_ms: number;
    prompt_per_token_ms: number;
    prompt_per_second: number;
    predicted_n: number;
    predicted_ms: number;
    predicted_per_token_ms: number;
    predicted_per_second: number;
  };

  export type NativeCompletionResult = {
    text: string;
    content: string;
    reasoning_content: string;
    tokens_predicted: number;
    tokens_evaluated: number;
    truncated: boolean;
    stopped_eos: boolean;
    stopped_word: string;
    stopped_limit: number;
    context_full: boolean;
    interrupted: boolean;
    tokens_cached: number;
    timings: NativeCompletionResultTimings;
  };

  export type CompletionParams = {
    prompt?: string;
    messages?: RNLlamaOAICompatibleMessage[];
    chat_template?: string;
    jinja?: boolean;
    n_predict?: number;
    temperature?: number;
    top_k?: number;
    top_p?: number;
    min_p?: number;
    penalty_repeat?: number;
    stop?: string[];
    n_threads?: number;
    grammar?: string;
    json_schema?: string;
  };

  export type BenchResult = {
    nKvMax: number;
    nBatch: number;
    nUBatch: number;
    flashAttn: number;
    isPpShared: number;
    nGpuLayers: number;
    nThreads: number;
    nThreadsBatch: number;
    pp: number;
    tg: number;
    pl: number;
    nKv: number;
    tPp: number;
    speedPp: number;
    tTg: number;
    speedTg: number;
    t: number;
    speed: number;
  };

  export class LlamaContext {
    id: number;
    gpu: boolean;
    reasonNoGPU: string;
    devices: string[];
    model: Record<string, unknown>;
    androidLib?: string;
    systemInfo: string;

    completion(
      params: CompletionParams,
      callback?: (data: TokenData) => void,
    ): Promise<NativeCompletionResult>;
    stopCompletion(): Promise<void>;
    bench(pp: number, tg: number, pl: number, nr: number): Promise<BenchResult>;
    clearCache(clearData?: boolean): Promise<void>;
    release(): Promise<void>;
  }

  export function initLlama(
    params: ContextParams,
    onProgress?: (progress: number) => void,
  ): Promise<LlamaContext>;
  export function loadLlamaModelInfo(model: string): Promise<Record<string, unknown>>;
  export function getBackendDevicesInfo(): Promise<NativeBackendDeviceInfo[]>;
  export function releaseAllLlama(): Promise<void>;
  export function setContextLimit(limit: number): Promise<void>;
}

declare module 'react-native' {
  export const Platform: {
    OS: 'ios' | 'android' | 'windows' | 'macos' | 'web';
    Version: string | number;
    select<T>(specifics: { ios?: T; android?: T; default?: T }): T;
  };
  export function useWindowDimensions(): { width: number; height: number; scale: number; fontScale: number };
  export function useColorScheme(): 'light' | 'dark' | null | undefined;
  export const StyleSheet: {
    create<T extends Record<string, unknown>>(styles: T): T;
  };
  export const Alert: {
    alert(title: string, message?: string, buttons?: Array<{ text?: string; onPress?: () => void; style?: string }>): void;
  };
  export const Clipboard: {
    setString(content: string): void;
  };
  export const View: any;
  export const Text: any;
  export const TextInput: any;
  export const ScrollView: any;
  export const FlatList: any;
  export const TouchableOpacity: any;
  export const Pressable: any;
  export const Switch: any;
  export const ActivityIndicator: any;
  export const SafeAreaView: any;
  export const KeyboardAvoidingView: any;
  export const StatusBar: any;
}

declare module 'react-native-device-info' {
  const DeviceInfo: {
    getManufacturer(): Promise<string>;
    getModel(): string;
    getDeviceId(): string;
    getSystemVersion(): string;
    getTotalMemory(): Promise<number>;
    getUsedMemory(): Promise<number>;
    getMaxMemory(): Promise<number>;
    getFreeDiskStorage(): Promise<number>;
    getHardware(): Promise<string>;
    supportedAbis(): Promise<string[]>;
    isTablet(): boolean;
  };
  export default DeviceInfo;
}

declare module 'react-native-fs' {
  export const DocumentDirectoryPath: string;
  export function exists(path: string): Promise<boolean>;
  export function mkdir(path: string): Promise<void>;
  export function unlink(path: string): Promise<void>;
  export function stat(path: string): Promise<{ size: number; path: string; isFile(): boolean }>;
  export function read(path: string, length: number, position: number, encoding: 'base64' | 'utf8'): Promise<string>;
  export function writeFile(path: string, contents: string, encoding?: 'utf8' | 'base64'): Promise<void>;
  export function readFile(path: string, encoding?: 'utf8' | 'base64'): Promise<string>;
  export function hash(path: string, algorithm: 'sha256' | 'md5'): Promise<string>;
  export function copyFile(src: string, dest: string): Promise<void>;
}

declare module 'react-native-keychain' {
  export function setGenericPassword(username: string, password: string, options?: { service?: string }): Promise<boolean>;
  export function getGenericPassword(options?: { service?: string }): Promise<false | { username: string; password: string }>;
  export function resetGenericPassword(options?: { service?: string }): Promise<boolean>;
}

declare module '@react-navigation/native' {
  export const NavigationContainer: any;
}
declare module '@react-navigation/bottom-tabs' {
  export function createBottomTabNavigator(): any;
}
