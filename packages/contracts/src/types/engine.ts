import type { ProviderId } from './common';
import type { ToolDefinition } from './tools';

export interface EngineCapabilities {
  vision: boolean;
  tools: boolean;
  maxCtx: number;
}

export type ChatRole = 'system' | 'user' | 'assistant' | 'tool';

export interface ImageAttachment {
  uri: string;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  base64?: string;
  width?: number;
  height?: number;
}

export interface ToolCallRequest {
  id: string;
  name: string;
  argumentsJson: string;
}

export interface ChatMessageInput {
  role: ChatRole;
  content: string;
  images?: ImageAttachment[];
  toolCallId?: string;
  toolName?: string;
  toolCalls?: ToolCallRequest[];
}

export interface GenRequest {
  messages: ChatMessageInput[];
  modelId?: string;
  maxTokens?: number;
  temperature?: number;
  topP?: number;
  enableThinking?: boolean;
  thinkingBudgetTokens?: number;
  tools?: ToolDefinition[];
  jsonSchema?: Record<string, unknown>;
}

export interface ChatToken {
  text: string;
  reasoningText?: string;
  done?: boolean;
  toolCalls?: ToolCallRequest[];
  usage?: {
    promptTokens: number;
    completionTokens: number;
  };
  finishReason?: 'stop' | 'length' | 'tool_calls' | 'cancelled' | 'error';
}

export interface ChatEngine {
  readonly kind: 'local' | 'remote';
  readonly provider: ProviderId;
  readonly capabilities: EngineCapabilities;
  tokenize(text: string): Promise<number>;
  generate(req: GenRequest): AsyncIterable<ChatToken>;
  stop(): void;
}

export interface RemoteModelInfo {
  id: string;
  provider: Exclude<ProviderId, 'local'>;
  displayName: string;
  maxCtx: number;
  supportsVision: boolean;
  supportsTools: boolean;
  isFreeTier: boolean;
  rateLimitNote?: string;
  privacyNote?: string;
}

export const GEMINI_FREE_TIER_MODELS: readonly RemoteModelInfo[] = [
  {
    id: 'gemini-4-hydrogen',
    provider: 'gemini',
    displayName: 'Gemini 4 Hydrogen',
    maxCtx: 1_048_576,
    supportsVision: true,
    supportsTools: true,
    isFreeTier: true,
    privacyNote: 'Gemini API Free Tier: prompts may be used by Google to improve products.'
  },
  {
    id: 'gemini-3.8-flash',
    provider: 'gemini',
    displayName: 'Gemini 3.8 Flash',
    maxCtx: 1_048_576,
    supportsVision: true,
    supportsTools: true,
    isFreeTier: true,
    privacyNote: 'Gemini API Free Tier: prompts may be used by Google to improve products.'
  },
  {
    id: 'gemini-3.6-flash',
    provider: 'gemini',
    displayName: 'Gemini 3.6 Flash',
    maxCtx: 1_048_576,
    supportsVision: true,
    supportsTools: true,
    isFreeTier: true,
    privacyNote: 'Gemini API Free Tier: prompts may be used by Google to improve products.'
  },
  {
    id: 'gemini-3.5-flash-lite',
    provider: 'gemini',
    displayName: 'Gemini 3.5 Flash-Lite',
    maxCtx: 1_048_576,
    supportsVision: true,
    supportsTools: true,
    isFreeTier: true,
    privacyNote: 'Gemini API Free Tier: prompts may be used by Google to improve products.'
  }
];

export const GROQ_FREE_TIER_DEFAULT_MODELS: readonly RemoteModelInfo[] = [
  {
    id: 'llama-3.1-8b-instant',
    provider: 'groq',
    displayName: 'Llama 3.1 8B Instant (Groq)',
    maxCtx: 131_072,
    supportsVision: false,
    supportsTools: true,
    isFreeTier: true,
    rateLimitNote: 'Free tier typically capped around 30 RPM / 8,000 TPM.'
  },
  {
    id: 'llama-3.3-70b-versatile',
    provider: 'groq',
    displayName: 'Llama 3.3 70B Versatile (Groq)',
    maxCtx: 131_072,
    supportsVision: false,
    supportsTools: true,
    isFreeTier: true,
    rateLimitNote: 'Free tier typically capped around 30 RPM / 8,000 TPM.'
  },
  {
    id: 'openai/gpt-oss-20b',
    provider: 'groq',
    displayName: 'GPT-OSS 20B (Groq)',
    maxCtx: 131_072,
    supportsVision: false,
    supportsTools: true,
    isFreeTier: true,
    rateLimitNote: 'Free tier typically capped around 30 RPM / 8,000 TPM.'
  },
  {
    id: 'openai/gpt-oss-120b',
    provider: 'groq',
    displayName: 'GPT-OSS 120B (Groq)',
    maxCtx: 131_072,
    supportsVision: false,
    supportsTools: true,
    isFreeTier: true,
    rateLimitNote: 'Free tier typically capped around 30 RPM / 8,000 TPM.'
  },
  {
    id: 'qwen/qwen3.8-27b',
    provider: 'groq',
    displayName: 'Qwen 3.8 27B (Groq)',
    maxCtx: 131_072,
    supportsVision: true,
    supportsTools: true,
    isFreeTier: true,
    rateLimitNote: 'Free tier typically capped around 30 RPM / 8,000 TPM.'
  }
];
