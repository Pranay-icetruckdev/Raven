export interface CachedSessionEntry {
  chatId: string;
  modelId: string;
  prefixSignature: string;
  sessionPath: string;
  tokensSaved: number;
  updatedAt: number;
}

export interface SessionStorageOps {
  saveSession(filepath: string, tokenSize?: number): Promise<number>;
  loadSession(filepath: string): Promise<{ tokensLoaded: number; prompt: string }>;
}

/**
 * Coordinates per-thread KV prefix snapshot reuse across turns and invalidates
 * snapshots whenever model weights or immutable prefix layers change.
 */
export class ThreadSessionCoordinator {
  private readonly entries = new Map<string, CachedSessionEntry>();

  constructor(private readonly buildSessionPath: (chatId: string, signature: string) => string) {}

  getReusableSessionPath(
    chatId: string,
    modelId: string,
    prefixSignature: string
  ): CachedSessionEntry | null {
    const entry = this.entries.get(chatId);
    if (!entry) return null;
    if (entry.modelId !== modelId || entry.prefixSignature !== prefixSignature) {
      return null;
    }
    return entry;
  }

  async restoreIfMatching(
    ops: SessionStorageOps,
    chatId: string,
    modelId: string,
    prefixSignature: string
  ): Promise<boolean> {
    const entry = this.getReusableSessionPath(chatId, modelId, prefixSignature);
    if (!entry) return false;
    try {
      const res = await ops.loadSession(entry.sessionPath);
      return res.tokensLoaded > 0;
    } catch {
      this.entries.delete(chatId);
      return false;
    }
  }

  async snapshotPrefix(
    ops: SessionStorageOps,
    chatId: string,
    modelId: string,
    prefixSignature: string,
    tokenSize?: number
  ): Promise<CachedSessionEntry | null> {
    const sessionPath = this.buildSessionPath(chatId, prefixSignature);
    try {
      const tokensSaved = await ops.saveSession(sessionPath, tokenSize);
      const entry: CachedSessionEntry = {
        chatId,
        modelId,
        prefixSignature,
        sessionPath,
        tokensSaved,
        updatedAt: Date.now(),
      };
      this.entries.set(chatId, entry);
      return entry;
    } catch {
      return null;
    }
  }

  invalidateChat(chatId: string): void {
    this.entries.delete(chatId);
  }

  invalidateAll(): void {
    this.entries.clear();
  }
}
