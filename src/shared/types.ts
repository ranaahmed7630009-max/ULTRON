export type AssistantState =
  | 'disconnected'
  | 'connecting'
  | 'listening'
  | 'speaking';

export type TaskIntent =
  | 'voice_chat'
  | 'coding_build'
  | 'coding_debug'
  | 'coding_explain'
  | 'vision_inspect'
  | 'browser_action';

export type SupportedLanguagePreference = 'english' | 'bengali' | 'mixed';

export type CodingMode = 'generate' | 'debug' | 'refactor' | 'explain' | 'review';

export interface ProjectFile {
  path: string;
  language: string;
  content: string;
}

export interface CodeDiagnostic {
  id: string;
  severity: 'error' | 'warning' | 'info';
  filePath: string;
  line?: number;
  message: string;
  suggestion?: string;
}

export interface PendingCodeProposal {
  id: string;
  summary: string;
  explanation: string;
  files: ProjectFile[];
  diagnostics: CodeDiagnostic[];
  setupInstructions: string[];
}

export interface CodingAssistRequest {
  prompt: string;
  mode: CodingMode;
  languageHint?: string;
  responseLanguage?: SupportedLanguagePreference;
  files: ProjectFile[];
  activeFilePath?: string;
  imageBase64?: string;
  conversationSummary?: string;
}

export interface CodingAssistResponse {
  summary: string;
  explanation: string;
  files: ProjectFile[];
  diagnostics: CodeDiagnostic[];
  setupInstructions: string[];
  hasProjectChanges: boolean;
}

export interface ToolCallItem {
  id: string;
  name: string;
  args: Record<string, unknown>;
}

export interface ToolResponseItem {
  id: string;
  name: string;
  response: Record<string, unknown>;
}

export interface ActionPortalItem {
  id: string;
  toolName: string;
  title: string;
  subtitle: string;
  url?: string;
  copiedText?: string;
  timestamp: number;
}

export interface ActiveTimerState {
  id: string;
  label: string;
  totalSeconds: number;
  remainingSeconds: number;
  isCompleted: boolean;
}

export interface VisionAttachment {
  id: string;
  dataUrl: string;
  base64Jpeg: string;
  label: string;
  source: 'upload' | 'camera';
  timestamp: number;
}

export type ClientToServerMessage =
  | { type: 'audio'; data: string }
  | { type: 'video'; data: string; mimeType: 'image/jpeg' }
  | { type: 'contextNote'; text: string }
  | { type: 'toolResponse'; functionResponses: ToolResponseItem[] };

export type ServerToClientMessage =
  | { type: 'ready' }
  | { type: 'audio'; data: string }
  | { type: 'interrupted' }
  | { type: 'turnComplete' }
  | { type: 'toolCall'; functionCalls: ToolCallItem[] }
  | { type: 'error'; message: string };
