import type {
  SupportedLanguagePreference,
  TaskIntent,
} from '../shared/types';

export interface ContextEvent {
  timestamp: number;
  kind: 'tool' | 'vision' | 'coding' | 'emotion';
  summary: string;
}

export class ConversationManager {
  private languagePreference: SupportedLanguagePreference = 'english';
  private activeIntent: TaskIntent = 'voice_chat';
  private events: ContextEvent[] = [];
  private activeProjectSummary = '';

  public getLanguagePreference(): SupportedLanguagePreference {
    return this.languagePreference;
  }

  public setLanguagePreference(pref: SupportedLanguagePreference): void {
    this.languagePreference = pref;
  }

  public getActiveIntent(): TaskIntent {
    return this.activeIntent;
  }

  public setActiveIntent(intent: TaskIntent): void {
    this.activeIntent = intent;
  }

  public setActiveProjectSummary(summary: string): void {
    this.activeProjectSummary = summary.trim();
  }

  public recordEvent(kind: ContextEvent['kind'], summary: string): void {
    const trimmed = summary.trim();
    if (!trimmed) return;
    this.events.push({
      timestamp: Date.now(),
      kind,
      summary: trimmed,
    });
    if (this.events.length > 20) {
      this.events = this.events.slice(-20);
    }
  }

  public getRecentEvents(): ContextEvent[] {
    return [...this.events];
  }

  public getContextSummary(): string {
    const parts: string[] = [
      `Active intent: ${this.activeIntent}`,
      `Language preference: ${this.languagePreference}`,
    ];
    if (this.activeProjectSummary) {
      parts.push(`Active coding project: ${this.activeProjectSummary}`);
    }
    if (this.events.length > 0) {
      const recent = this.events
        .slice(-5)
        .map((e) => `[${e.kind}] ${e.summary}`)
        .join('; ');
      parts.push(`Recent context: ${recent}`);
    }
    return parts.join(' | ');
  }

  public reset(): void {
    this.languagePreference = 'english';
    this.activeIntent = 'voice_chat';
    this.events = [];
    this.activeProjectSummary = '';
  }
}
