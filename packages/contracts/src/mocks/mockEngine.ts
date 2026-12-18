import type {
  ChatEngine,
  ChatToken,
  EngineCapabilities,
  GenRequest,
  ProviderId
} from '../index';

export interface MockChatEngineOptions {
  kind?: 'local' | 'remote';
  provider?: ProviderId;
  capabilities?: EngineCapabilities;
  delayMsPerToken?: number;
  cannedReply?: string;
}

export class MockChatEngine implements ChatEngine {
  readonly kind: 'local' | 'remote';
  readonly provider: ProviderId;
  readonly capabilities: EngineCapabilities;
  private readonly delayMsPerToken: number;
  private readonly cannedReply?: string;
  private aborted = false;

  constructor(options: MockChatEngineOptions = {}) {
    this.kind = options.kind ?? 'local';
    this.provider = options.provider ?? (this.kind === 'local' ? 'local' : 'gemini');
    this.capabilities = options.capabilities ?? {
      vision: this.kind === 'remote',
      tools: this.kind === 'remote',
      maxCtx: this.kind === 'local' ? 2048 : 131_072
    };
    this.delayMsPerToken = options.delayMsPerToken ?? 15;
    this.cannedReply = options.cannedReply;
  }

  async tokenize(text: string): Promise<number> {
    const trimmed = text.trim();
    if (!trimmed) return 0;
    return Math.max(1, Math.ceil(trimmed.length / 4));
  }

  stop(): void {
    this.aborted = true;
  }

  async *generate(req: GenRequest): AsyncIterable<ChatToken> {
    this.aborted = false;
    const lastUser = [...req.messages].reverse().find((m) => m.role === 'user');
    const promptPreview = lastUser?.content.trim() || 'Hello';
    const responseText =
      this.cannedReply ??
      `[${this.kind === 'local' ? 'On-device mock' : `Cloud mock (${this.provider})`}] ` +
        `Received: "${promptPreview.slice(0, 80)}". Streaming response from Raven M0 contract mock.`;

    if (req.enableThinking) {
      const thought = `Breaking down "${promptPreview.slice(0, 48)}" and checking constraints before replying. `;
      const thoughtChunks = thought.split(/(?<=\s)/);
      for (const tc of thoughtChunks) {
        if (this.aborted) {
          yield { text: '', done: true, finishReason: 'cancelled' };
          return;
        }
        if (this.delayMsPerToken > 0) {
          await new Promise((resolve) => setTimeout(resolve, this.delayMsPerToken));
        }
        yield { text: '', reasoningText: tc, done: false };
      }
    }

    const chunks = responseText.split(/(?<=\s)/);
    let completionTokens = 0;

    for (const chunk of chunks) {
      if (this.aborted) {
        yield {
          text: '',
          done: true,
          finishReason: 'cancelled'
        };
        return;
      }
      if (this.delayMsPerToken > 0) {
        await new Promise((resolve) => setTimeout(resolve, this.delayMsPerToken));
      }
      completionTokens += 1;
      yield { text: chunk, done: false };
    }

    const promptText = req.messages.map((m) => m.content).join('\n');
    const promptTokens = await this.tokenize(promptText);

    yield {
      text: '',
      done: true,
      finishReason: 'stop',
      usage: {
        promptTokens,
        completionTokens
      }
    };
  }
}
