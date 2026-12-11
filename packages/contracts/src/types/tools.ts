export type ToolExecutionRisk = 'read' | 'write';

export interface ToolDefinition {
  name: string;
  description: string;
  parametersSchema: Record<string, unknown>;
}

export interface ToolDescriptor extends ToolDefinition {
  providerId: string;
  serverId?: string;
  risk: ToolExecutionRisk;
}

export interface ToolCallInput {
  name: string;
  arguments: Record<string, unknown>;
}

export interface ToolCallResult {
  name: string;
  ok: boolean;
  /** Always treated as untrusted data by callers and prompts. */
  outputText: string;
  isUntrusted: true;
  errorMessage?: string;
}

export interface ToolProvider {
  readonly providerId: string;
  list(): Promise<ToolDescriptor[]>;
  call(input: ToolCallInput): Promise<ToolCallResult>;
}
