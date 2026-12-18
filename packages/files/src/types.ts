import type { RetrieverDocument } from '@raven/contracts';

export type FileParseStatus =
  | 'ok'
  | 'empty'
  | 'no_text_layer'
  | 'encrypted'
  | 'corrupt'
  | 'too_large'
  | 'unsupported';

export interface ParsedSection {
  label?: string;
  page?: number;
  text: string;
}

export interface ParsedFileResult {
  ok: boolean;
  status: FileParseStatus;
  message?: string;
  fileName: string;
  fileId: string;
  mimeType?: string;
  sizeBytes: number;
  pageCount?: number;
  sections: ParsedSection[];
}

export interface FileIngestOptions {
  maxFileBytes?: number;
  maxPdfPages?: number;
  fileId?: string;
}

export interface ChunkOptions {
  maxTokens?: number;
  overlapTokens?: number;
  fileId?: string;
  chatId?: string;
  fileName?: string;
  createdAt?: number;
}

export interface ChunkResult {
  status: 'ok' | 'empty';
  chunks: RetrieverDocument[];
  totalTokens: number;
}

export interface StoredFileRecord {
  id: string;
  chatId?: string;
  name: string;
  mimeType?: string;
  sizeBytes: number;
  status: FileParseStatus;
  chunkCount: number;
  createdAt: number;
}

export interface StoredFileChunk {
  id: string;
  fileId: string;
  chatId?: string;
  label?: string;
  chunkIndex: number;
  text: string;
  tokenCount: number;
  createdAt: number;
}
