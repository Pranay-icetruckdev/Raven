export type UseCaseIntent =
  | 'chatting'
  | 'study'
  | 'coding'
  | 'writing'
  | 'summarise'
  | 'images';

export type ProviderId = 'local' | 'gemini' | 'groq';

export type EngineOrigin = 'on_device' | 'cloud';

export interface MessageBadge {
  origin: EngineOrigin;
  provider: ProviderId;
  modelId: string;
  /** Optional privacy notice for cloud free-tier providers (e.g. Gemini free tier). */
  privacyNote?: string;
}
