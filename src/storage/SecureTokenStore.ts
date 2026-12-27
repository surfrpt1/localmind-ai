const HF_TOKEN_SERVICE = 'ai.localmind.huggingface.token';
const HF_TOKEN_USER = 'hf_access_token';

export interface KeychainAdapter {
  setGenericPassword(username: string, password: string, options?: { service?: string }): Promise<boolean>;
  getGenericPassword(options?: { service?: string }): Promise<false | { username: string; password: string }>;
  resetGenericPassword(options?: { service?: string }): Promise<boolean>;
}

/**
 * Stores optional Hugging Face access tokens in OS Keychain / Keystore.
 * Tokens are used solely for downloading gated GGUF repositories when enabled.
 */
export class SecureTokenStore {
  constructor(private readonly keychain?: KeychainAdapter) {}

  private getAdapter(): KeychainAdapter {
    if (this.keychain) {
      return this.keychain;
    }
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    return require('react-native-keychain') as KeychainAdapter;
  }

  async saveHuggingFaceToken(token: string): Promise<void> {
    const trimmed = token.trim();
    if (!trimmed) {
      await this.clearHuggingFaceToken();
      return;
    }
    await this.getAdapter().setGenericPassword(HF_TOKEN_USER, trimmed, {
      service: HF_TOKEN_SERVICE,
    });
  }

  async getHuggingFaceToken(): Promise<string | null> {
    try {
      const creds = await this.getAdapter().getGenericPassword({ service: HF_TOKEN_SERVICE });
      return creds && creds.password ? creds.password : null;
    } catch {
      return null;
    }
  }

  async clearHuggingFaceToken(): Promise<void> {
    await this.getAdapter().resetGenericPassword({ service: HF_TOKEN_SERVICE });
  }
}
