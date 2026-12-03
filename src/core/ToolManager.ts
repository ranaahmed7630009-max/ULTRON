import type {
  CodingMode,
  SupportedLanguagePreference,
  ToolCallItem,
  ToolResponseItem,
} from '../shared/types';
import type { CodingEngine } from './CodingEngine';
import type { ConversationManager } from './ConversationManager';
import type { IntelligenceEngine } from './IntelligenceEngine';
import type { PerceptionEngine } from './PerceptionEngine';
import type { StateManager, WorkspaceTab } from './StateManager';

const WELL_KNOWN_DOMAINS: Record<string, string> = {
  youtube: 'https://www.youtube.com',
  github: 'https://github.com',
  google: 'https://www.google.com',
  wikipedia: 'https://www.wikipedia.org',
  spotify: 'https://open.spotify.com',
  reddit: 'https://www.reddit.com',
  netflix: 'https://www.netflix.com',
  linkedin: 'https://www.linkedin.com',
  gmail: 'https://mail.google.com',
  calendar: 'https://calendar.google.com',
  maps: 'https://maps.google.com',
  drive: 'https://drive.google.com',
  notion: 'https://www.notion.so',
  figma: 'https://www.figma.com',
  x: 'https://x.com',
  twitter: 'https://x.com',
};

export function normalizeWebsiteUrl(
  rawInput: string,
): { url: string; domain: string } | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  const lower = trimmed.toLowerCase();
  if (
    lower.startsWith('javascript:') ||
    lower.startsWith('data:') ||
    lower.startsWith('vbscript:') ||
    lower.startsWith('file:')
  ) {
    return null;
  }

  const known = WELL_KNOWN_DOMAINS[lower.replace(/\s+/g, '')];
  const candidate = known
    ? known
    : /^https?:\/\//i.test(trimmed)
      ? trimmed
      : trimmed.includes('.')
        ? `https://${trimmed}`
        : `https://www.${lower.replace(/[^a-z0-9-]/g, '')}.com`;

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return {
      url: parsed.toString(),
      domain: parsed.hostname.replace(/^www\./, ''),
    };
  } catch {
    return null;
  }
}

export type ToolHandler = (
  args: Record<string, unknown>,
) => Promise<Record<string, unknown>> | Record<string, unknown>;

export interface ToolManagerDependencies {
  codingEngine?: CodingEngine;
  perceptionEngine?: PerceptionEngine;
  conversationManager?: ConversationManager;
  intelligenceEngine?: IntelligenceEngine;
}

export class ToolManager {
  private handlers = new Map<string, ToolHandler>();
  private stateManager: StateManager;
  private deps: ToolManagerDependencies;

  constructor(
    stateManager: StateManager,
    deps: ToolManagerDependencies = {},
  ) {
    this.stateManager = stateManager;
    this.deps = deps;
    this.registerDefaultTools();
  }

  public registerTool(name: string, handler: ToolHandler): void {
    this.handlers.set(name, handler);
  }

  public hasTool(name: string): boolean {
    return this.handlers.has(name);
  }

  public listRegisteredTools(): string[] {
    return Array.from(this.handlers.keys());
  }

  public async executeToolCall(call: ToolCallItem): Promise<ToolResponseItem> {
    const handler = this.handlers.get(call.name);
    if (!handler) {
      return {
        id: call.id,
        name: call.name,
        response: {
          success: false,
          error: `Unknown tool: ${call.name}`,
        },
      };
    }

    try {
      const response = await handler(call.args ?? {});
      this.deps.conversationManager?.recordEvent(
        'tool',
        `Executed ${call.name}`,
      );
      return {
        id: call.id,
        name: call.name,
        response,
      };
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Tool execution failed';
      return {
        id: call.id,
        name: call.name,
        response: {
          success: false,
          error: message,
        },
      };
    }
  }

  private registerDefaultTools(): void {
    this.registerTool('openWebsite', (args) => {
      const rawUrl = typeof args.url === 'string' ? args.url : '';
      const normalized = normalizeWebsiteUrl(rawUrl);
      if (!normalized) {
        return {
          success: false,
          error: 'Could not resolve a valid http or https website address.',
        };
      }

      const label =
        typeof args.title === 'string' && args.title.trim()
          ? args.title.trim()
          : normalized.domain;

      this.stateManager.setActiveIntent('browser_action');
      this.triggerSafeLinkNavigation(normalized.url);
      this.stateManager.setRecentAction({
        id: `action-${Date.now()}`,
        toolName: 'openWebsite',
        title: `Open ${label}`,
        subtitle: normalized.domain,
        url: normalized.url,
        timestamp: Date.now(),
      });

      return {
        success: true,
        url: normalized.url,
        domain: normalized.domain,
        note: 'Website portal launched in the user interface.',
      };
    });

    this.registerTool('searchWeb', (args) => {
      const query = typeof args.query === 'string' ? args.query.trim() : '';
      if (!query) {
        return { success: false, error: 'Search query was empty.' };
      }

      const searchUrl = `https://www.google.com/search?q=${encodeURIComponent(query)}`;
      this.stateManager.setActiveIntent('browser_action');
      this.triggerSafeLinkNavigation(searchUrl);
      this.stateManager.setRecentAction({
        id: `action-${Date.now()}`,
        toolName: 'searchWeb',
        title: `Search: ${query}`,
        subtitle: 'google.com',
        url: searchUrl,
        timestamp: Date.now(),
      });

      return {
        success: true,
        query,
        url: searchUrl,
      };
    });

    this.registerTool('getCurrentTime', () => {
      const now = new Date();
      const timeZone =
        Intl.DateTimeFormat().resolvedOptions().timeZone || 'Local';
      return {
        success: true,
        localTime: now.toLocaleTimeString([], {
          hour: 'numeric',
          minute: '2-digit',
        }),
        localDate: now.toLocaleDateString([], {
          weekday: 'long',
          month: 'long',
          day: 'numeric',
          year: 'numeric',
        }),
        timeZone,
      };
    });

    this.registerTool('setCountdownTimer', (args) => {
      const rawSeconds =
        typeof args.seconds === 'number'
          ? args.seconds
          : Number(args.seconds ?? 0);
      if (!Number.isFinite(rawSeconds) || rawSeconds <= 0) {
        return {
          success: false,
          error: 'Timer duration must be a positive number of seconds.',
        };
      }

      const label =
        typeof args.label === 'string' && args.label.trim()
          ? args.label.trim()
          : 'Timer';
      const timer = this.stateManager.startCountdownTimer(label, rawSeconds);
      return {
        success: true,
        label: timer.label,
        totalSeconds: timer.totalSeconds,
      };
    });

    this.registerTool('copyToClipboard', async (args) => {
      const text = typeof args.text === 'string' ? args.text : '';
      if (!text) {
        return { success: false, error: 'Nothing provided to copy.' };
      }
      const label =
        typeof args.label === 'string' && args.label.trim()
          ? args.label.trim()
          : 'Copied snippet';

      let copied = false;
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        try {
          await navigator.clipboard.writeText(text);
          copied = true;
        } catch {
          copied = false;
        }
      }

      this.stateManager.setRecentAction({
        id: `action-${Date.now()}`,
        toolName: 'copyToClipboard',
        title: label,
        subtitle: copied ? 'Saved to clipboard' : 'Ready to copy',
        copiedText: text,
        timestamp: Date.now(),
      });

      return {
        success: true,
        copiedToSystemClipboard: copied,
        label,
      };
    });

    this.registerTool('openCodingWorkspace', (args) => {
      const rawTab = typeof args.focusTab === 'string' ? args.focusTab : '';
      const tab: WorkspaceTab =
        rawTab === 'debug' || rawTab === 'preview' ? rawTab : 'editor';
      this.stateManager.setActiveIntent('coding_build');
      this.stateManager.setWorkspaceOpen(true, tab);
      return {
        success: true,
        openedTab: tab,
        files: this.deps.codingEngine?.getState().files.map((f) => f.path) ?? [],
      };
    });

    this.registerTool('generateCodeProject', async (args) => {
      if (!this.deps.codingEngine) {
        return { success: false, error: 'Coding engine unavailable.' };
      }
      const prompt = typeof args.prompt === 'string' ? args.prompt.trim() : '';
      if (!prompt) {
        return { success: false, error: 'Coding prompt was empty.' };
      }
      const languageHint =
        typeof args.languageHint === 'string' ? args.languageHint : undefined;
      const detectedLang = this.deps.intelligenceEngine?.analyzeUserText(prompt)
        .languagePreference;
      const responseLanguage = parseResponseLanguage(
        args.responseLanguage,
        detectedLang,
      );

      this.stateManager.setActiveIntent('coding_build');
      this.stateManager.setWorkspaceOpen(true, 'editor');

      const result = await this.deps.codingEngine.runAssist({
        prompt,
        mode: 'generate',
        languageHint,
        responseLanguage,
        imageBase64: this.deps.perceptionEngine?.getSharedVision()?.base64Jpeg,
        conversationSummary: this.deps.conversationManager?.getContextSummary(),
      });

      this.deps.conversationManager?.setActiveProjectSummary(result.summary);
      this.deps.conversationManager?.recordEvent('coding', result.summary);

      const hasHtmlPreview = result.files.some((f) =>
        f.path.toLowerCase().endsWith('.html'),
      );
      if (hasHtmlPreview) {
        this.stateManager.setWorkspaceTab('preview');
      }

      return {
        success: true,
        summary: result.summary,
        explanation: result.explanation,
        fileCount: result.files.length,
        files: result.files.map((f) => f.path),
        awaitingConfirmation: Boolean(
          this.deps.codingEngine.getState().pendingProposal,
        ),
      };
    });

    this.registerTool('debugOrFixCode', async (args) => {
      if (!this.deps.codingEngine) {
        return { success: false, error: 'Coding engine unavailable.' };
      }
      const issue =
        typeof args.issueDescription === 'string'
          ? args.issueDescription.trim()
          : '';
      if (!issue) {
        return { success: false, error: 'Issue description was empty.' };
      }

      const rawMode = typeof args.mode === 'string' ? args.mode : 'debug';
      const mode: CodingMode =
        rawMode === 'refactor' || rawMode === 'explain' || rawMode === 'review'
          ? rawMode
          : 'debug';
      const detectedLang = this.deps.intelligenceEngine?.analyzeUserText(issue)
        .languagePreference;
      const responseLanguage = parseResponseLanguage(
        args.responseLanguage,
        detectedLang,
      );

      this.stateManager.setActiveIntent(
        mode === 'explain' ? 'coding_explain' : 'coding_debug',
      );
      this.stateManager.setWorkspaceOpen(true, 'debug');

      const result = await this.deps.codingEngine.runAssist({
        prompt: issue,
        mode,
        responseLanguage,
        imageBase64: this.deps.perceptionEngine?.getSharedVision()?.base64Jpeg,
        conversationSummary: this.deps.conversationManager?.getContextSummary(),
      });

      this.deps.conversationManager?.recordEvent(
        'coding',
        `${mode}: ${result.summary}`,
      );

      return {
        success: true,
        summary: result.summary,
        explanation: result.explanation,
        diagnosticsCount: result.diagnostics.length,
        awaitingConfirmation: Boolean(
          this.deps.codingEngine.getState().pendingProposal,
        ),
      };
    });
  }

  private triggerSafeLinkNavigation(url: string): void {
    if (typeof document === 'undefined') return;
    try {
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.target = '_blank';
      anchor.rel = 'noopener noreferrer';
      anchor.style.display = 'none';
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
    } catch {
      // If iframe policy prevents automatic tab open, the HUD Action Portal link provides instant manual launch.
    }
  }
}

function parseResponseLanguage(
  raw: unknown,
  fallback: SupportedLanguagePreference = 'english',
): SupportedLanguagePreference {
  if (raw === 'bengali' || raw === 'mixed' || raw === 'english') {
    return raw;
  }
  return fallback;
}
