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

  export type RNLlamaMessagePart = {
    type: string;
    text?: string;
    image_url?: { url?: string };
  };

  export type RNLlamaOAICompatibleMessage = {
    role: string;
    content?: string | RNLlamaMessagePart[];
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
    media_paths?: string | string[];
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
    initMultimodal(options: {
      path: string;
      use_gpu?: boolean;
      image_min_tokens?: number;
      image_max_tokens?: number;
    }): Promise<boolean>;
    isMultimodalEnabled(): Promise<boolean>;
    getMultimodalSupport(): Promise<{ vision: boolean; audio: boolean }>;
    releaseMultimodal(): Promise<void>;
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

declare module '@op-engineering/op-sqlite' {
  export type Scalar = string | number | boolean | null | undefined | ArrayBuffer;
  export type QueryResult = {
    insertId?: number;
    rowsAffected: number;
    rows: Array<Record<string, unknown>>;
  };
  export type DB = {
    execute(query: string, params?: Scalar[]): Promise<QueryResult>;
    executeSync(query: string, params?: Scalar[]): QueryResult;
    close(): void;
  };
  export function open(params: { name: string; location?: string }): DB;
}

declare module '@react-native-documents/picker' {
  export type DocumentPickerResponse = {
    uri: string;
    name: string | null;
    type: string | null;
    size: number | null;
  };
  export type LocalCopyResponse =
    | { status: 'success'; sourceUri: string; localUri: string }
    | { status: 'error'; sourceUri: string; copyError: string };
  export const types: { allFiles: string; images: string };
  export function pick(options?: {
    mode?: 'import' | 'open';
    type?: string | string[];
    allowMultiSelection?: boolean;
  }): Promise<DocumentPickerResponse[]>;
  export function keepLocalCopy(options: {
    files: Array<{ uri: string; fileName: string }>;
    destination: 'cachesDirectory' | 'documentDirectory';
  }): Promise<LocalCopyResponse[]>;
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
  export const Modal: any;
  export const Image: any;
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
  export function downloadFile(options: {
    fromUrl: string;
    toFile: string;
    headers?: Record<string, string>;
    background?: boolean;
    discretionary?: boolean;
    progressInterval?: number;
    progressDivider?: number;
    begin?: (res: { jobId: number; statusCode: number; contentLength: number }) => void;
    progress?: (res: { jobId: number; contentLength: number; bytesWritten: number }) => void;
  }): { jobId: number; promise: Promise<{ jobId: number; statusCode: number; bytesWritten: number }> };
  export function stopDownload(jobId: number): void;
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

declare module 'react-native-image-picker' {
  export type Asset = {
    base64?: string;
    uri?: string;
    width?: number;
    height?: number;
    originalPath?: string;
    fileSize?: number;
    type?: string;
    fileName?: string;
  };
  export type ImagePickerResponse = {
    didCancel?: boolean;
    errorCode?: 'camera_unavailable' | 'permission' | 'others';
    errorMessage?: string;
    assets?: Asset[];
  };
  export type ImageLibraryOptions = {
    mediaType: 'photo' | 'video' | 'mixed';
    selectionLimit?: number;
    includeBase64?: boolean;
    assetRepresentationMode?: 'auto' | 'current' | 'compatible';
    restrictMimeTypes?: string[];
  };
  export function launchImageLibrary(options: ImageLibraryOptions): Promise<ImagePickerResponse>;
}
