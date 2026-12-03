import type {
  CodeDiagnostic,
  CodingAssistRequest,
  CodingAssistResponse,
  CodingMode,
  PendingCodeProposal,
  ProjectFile,
  SupportedLanguagePreference,
} from '../shared/types';
import { analyzeStaticCodeIssues } from './IntelligenceEngine';

export interface CodingWorkspaceState {
  files: ProjectFile[];
  activeFilePath: string;
  explanation: string;
  summary: string;
  diagnostics: CodeDiagnostic[];
  runtimeLogs: string[];
  setupInstructions: string[];
  pendingProposal: PendingCodeProposal | null;
  isGenerating: boolean;
  error: string | null;
}

export type CodingListener = (state: CodingWorkspaceState) => void;

export const DEFAULT_STARTER_FILES: ProjectFile[] = [
  {
    path: 'index.html',
    language: 'html',
    content: `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>ULTRON Sandbox</title>
  <link rel="stylesheet" href="styles.css" />
</head>
<body>
  <main class="card">
    <h1>ULTRON Workspace</h1>
    <p id="status">Ready to build and preview your web project.</p>
    <button id="actionBtn" type="button">Test interaction</button>
  </main>
  <script src="app.js"></script>
</body>
</html>`,
  },
  {
    path: 'styles.css',
    language: 'css',
    content: `body {
  margin: 0;
  min-height: 100vh;
  display: grid;
  place-items: center;
  background: radial-gradient(circle at top, #0f172a, #05070c);
  color: #f1f5f9;
  font-family: system-ui, sans-serif;
}

.card {
  max-width: 420px;
  padding: 28px;
  border-radius: 20px;
  background: rgba(15, 23, 42, 0.78);
  border: 1px solid rgba(56, 189, 248, 0.25);
  text-align: center;
}

button {
  margin-top: 12px;
  padding: 10px 18px;
  border-radius: 999px;
  border: 1px solid rgba(34, 211, 238, 0.6);
  background: rgba(14, 165, 233, 0.2);
  color: #f8fafc;
  font-weight: 600;
  cursor: pointer;
}`,
  },
  {
    path: 'app.js',
    language: 'javascript',
    content: `const btn = document.getElementById('actionBtn');
const status = document.getElementById('status');
let taps = 0;

if (btn && status) {
  btn.addEventListener('click', () => {
    taps += 1;
    status.textContent = \`Interactive preview verified (\${taps} click\${taps === 1 ? '' : 's'}).\`;
  });
}`,
  },
];

export function sanitizeProjectPath(rawPath: string): string {
  const cleaned = rawPath
    .trim()
    .replace(/\\/g, '/')
    .replace(/^\/+/, '')
    .replace(/\.\.\//g, '')
    .replace(/\.\./g, '');
  return cleaned || 'untitled.txt';
}

export function inferLanguageFromPath(filePath: string): string {
  const ext = filePath.split('.').pop()?.toLowerCase() ?? '';
  switch (ext) {
    case 'html':
    case 'htm':
      return 'html';
    case 'css':
      return 'css';
    case 'js':
    case 'mjs':
      return 'javascript';
    case 'ts':
      return 'typescript';
    case 'tsx':
      return 'tsx';
    case 'jsx':
      return 'jsx';
    case 'py':
      return 'python';
    case 'json':
      return 'json';
    case 'sql':
      return 'sql';
    case 'md':
      return 'markdown';
    default:
      return 'plaintext';
  }
}

export function buildWebPreviewDocument(files: ProjectFile[]): string | null {
  const htmlFile =
    files.find((f) => f.path.toLowerCase() === 'index.html') ??
    files.find((f) => f.language === 'html' || f.path.endsWith('.html'));

  if (!htmlFile) {
    return null;
  }

  const cssBlocks = files
    .filter((f) => f.language === 'css' || f.path.endsWith('.css'))
    .map((f) => f.content)
    .join('\n');

  const jsBlocks = files
    .filter((f) => f.language === 'javascript' || f.path.endsWith('.js'))
    .map((f) => f.content)
    .join('\n');

  const errorCaptureScript = `<script>
window.addEventListener('error', function(e) {
  parent.postMessage({ type: 'ultron-preview-log', level: 'error', message: e.message || 'Runtime error' }, '*');
});
window.addEventListener('unhandledrejection', function(e) {
  parent.postMessage({ type: 'ultron-preview-log', level: 'error', message: String(e.reason || 'Unhandled rejection') }, '*');
});
</script>`;

  let doc = htmlFile.content;
  // Strip local stylesheet/script tags that reference bundled workspace files to avoid 404s in srcDoc
  doc = doc.replace(/<link[^>]+href=["'](?!https?:)[^"']+["'][^>]*>/gi, '');
  doc = doc.replace(/<script[^>]+src=["'](?!https?:)[^"']+["'][^>]*><\/script>/gi, '');

  const headInject = `${errorCaptureScript}${cssBlocks ? `<style>${cssBlocks}</style>` : ''}`;
  if (/<\/head>/i.test(doc)) {
    doc = doc.replace(/<\/head>/i, `${headInject}</head>`);
  } else {
    doc = `${headInject}${doc}`;
  }

  if (jsBlocks) {
    const safeJsLiteral = JSON.stringify(jsBlocks).replace(/<\//g, '<\\/');
    const scriptTag = `<script>
try {
  (new Function(${safeJsLiteral}))();
} catch (err) {
  parent.postMessage({ type: 'ultron-preview-log', level: 'error', message: (err && err.name ? err.name + ': ' : '') + (err && err.message ? err.message : String(err)) }, '*');
}
</script>`;
    if (/<\/body>/i.test(doc)) {
      doc = doc.replace(/<\/body>/i, `${scriptTag}</body>`);
    } else {
      doc = `${doc}${scriptTag}`;
    }
  }

  return doc;
}

export class CodingEngine {
  private state: CodingWorkspaceState = {
    files: DEFAULT_STARTER_FILES.map((f) => ({ ...f })),
    activeFilePath: 'index.html',
    explanation:
      'Starter web project ready. Ask ULTRON by voice or describe any app, API, or bug fix below.',
    summary: 'Starter Web Sandbox',
    diagnostics: [],
    runtimeLogs: [],
    setupInstructions: ['Preview runs directly inside the sandboxed browser frame.'],
    pendingProposal: null,
    isGenerating: false,
    error: null,
  };

  private listeners = new Set<CodingListener>();
  private hasUserModifiedStarter = false;

  public getState(): CodingWorkspaceState {
    return {
      ...this.state,
      files: this.state.files.map((f) => ({ ...f })),
      diagnostics: [...this.state.diagnostics],
      runtimeLogs: [...this.state.runtimeLogs],
      setupInstructions: [...this.state.setupInstructions],
    };
  }

  public subscribe(listener: CodingListener): () => void {
    this.listeners.add(listener);
    listener(this.getState());
    return () => {
      this.listeners.delete(listener);
    };
  }

  public selectFile(path: string): void {
    if (!this.state.files.some((f) => f.path === path)) return;
    this.state = { ...this.state, activeFilePath: path };
    this.emit();
  }

  public updateFileContent(path: string, content: string): void {
    this.hasUserModifiedStarter = true;
    const files = this.state.files.map((f) =>
      f.path === path ? { ...f, content } : f,
    );
    const diagnostics = analyzeStaticCodeIssues(files);
    this.state = { ...this.state, files, diagnostics };
    this.emit();
  }

  public addFile(rawPath: string): ProjectFile {
    this.hasUserModifiedStarter = true;
    const path = sanitizeProjectPath(rawPath);
    const existing = this.state.files.find((f) => f.path === path);
    if (existing) {
      this.selectFile(existing.path);
      return existing;
    }
    const created: ProjectFile = {
      path,
      language: inferLanguageFromPath(path),
      content: '',
    };
    const files = [...this.state.files, created];
    this.state = {
      ...this.state,
      files,
      activeFilePath: created.path,
      diagnostics: analyzeStaticCodeIssues(files),
    };
    this.emit();
    return created;
  }

  public deleteFile(path: string): void {
    if (this.state.files.length <= 1) return;
    this.hasUserModifiedStarter = true;
    const files = this.state.files.filter((f) => f.path !== path);
    const activeFilePath =
      this.state.activeFilePath === path
        ? files[0]!.path
        : this.state.activeFilePath;
    this.state = {
      ...this.state,
      files,
      activeFilePath,
      diagnostics: analyzeStaticCodeIssues(files),
    };
    this.emit();
  }

  public addRuntimeLog(message: string): void {
    const logs = [...this.state.runtimeLogs, message].slice(-25);
    this.state = { ...this.state, runtimeLogs: logs };
    this.emit();
  }

  public clearRuntimeLogs(): void {
    if (this.state.runtimeLogs.length === 0) return;
    this.state = { ...this.state, runtimeLogs: [] };
    this.emit();
  }

  public applyPendingProposal(): void {
    const proposal = this.state.pendingProposal;
    if (!proposal) return;
    this.hasUserModifiedStarter = true;
    const files = proposal.files.map((f) => ({
      path: sanitizeProjectPath(f.path),
      language: f.language || inferLanguageFromPath(f.path),
      content: f.content,
    }));
    const activeFilePath = files.some((f) => f.path === this.state.activeFilePath)
      ? this.state.activeFilePath
      : (files[0]?.path ?? 'index.html');

    this.state = {
      ...this.state,
      files,
      activeFilePath,
      summary: proposal.summary,
      explanation: proposal.explanation,
      diagnostics: [
        ...proposal.diagnostics,
        ...analyzeStaticCodeIssues(files),
      ],
      setupInstructions: proposal.setupInstructions,
      pendingProposal: null,
      error: null,
    };
    this.emit();
  }

  public discardPendingProposal(): void {
    if (!this.state.pendingProposal) return;
    this.state = { ...this.state, pendingProposal: null };
    this.emit();
  }

  public async runAssist(params: {
    prompt: string;
    mode: CodingMode;
    languageHint?: string;
    responseLanguage?: SupportedLanguagePreference;
    imageBase64?: string;
    conversationSummary?: string;
    requireConfirmationIfExisting?: boolean;
  }): Promise<CodingAssistResponse> {
    this.state = { ...this.state, isGenerating: true, error: null };
    this.emit();

    const payload: CodingAssistRequest = {
      prompt: params.prompt,
      mode: params.mode,
      languageHint: params.languageHint,
      responseLanguage: params.responseLanguage,
      files: this.state.files,
      activeFilePath: this.state.activeFilePath,
      imageBase64: params.imageBase64,
      conversationSummary: params.conversationSummary,
    };

    try {
      const response = await fetch('/api/coding/assist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = (await response.json()) as CodingAssistResponse & {
        error?: string;
      };
      if (!response.ok) {
        throw new Error(data.error || 'Coding assistant request failed.');
      }

      const normalizedFiles = (data.files ?? []).map((f) => ({
        path: sanitizeProjectPath(f.path),
        language: f.language || inferLanguageFromPath(f.path),
        content: f.content,
      }));

      const shouldHoldForConfirmation =
        Boolean(params.requireConfirmationIfExisting ?? true) &&
        this.hasUserModifiedStarter &&
        data.hasProjectChanges &&
        normalizedFiles.length > 0 &&
        params.mode !== 'explain';

      if (shouldHoldForConfirmation) {
        this.state = {
          ...this.state,
          isGenerating: false,
          explanation: data.explanation,
          summary: data.summary,
          diagnostics: [
            ...(data.diagnostics ?? []),
            ...analyzeStaticCodeIssues(this.state.files),
          ],
          setupInstructions: data.setupInstructions ?? [],
          pendingProposal: {
            id: `proposal-${Date.now()}`,
            summary: data.summary,
            explanation: data.explanation,
            files: normalizedFiles,
            diagnostics: data.diagnostics ?? [],
            setupInstructions: data.setupInstructions ?? [],
          },
        };
      } else if (data.hasProjectChanges && normalizedFiles.length > 0) {
        this.hasUserModifiedStarter = params.mode !== 'generate' ? true : false;
        const nextActive = normalizedFiles.some(
          (f) => f.path === this.state.activeFilePath,
        )
          ? this.state.activeFilePath
          : (normalizedFiles[0]?.path ?? 'index.html');

        this.state = {
          ...this.state,
          files: normalizedFiles,
          activeFilePath: nextActive,
          summary: data.summary,
          explanation: data.explanation,
          diagnostics: [
            ...(data.diagnostics ?? []),
            ...analyzeStaticCodeIssues(normalizedFiles),
          ],
          setupInstructions: data.setupInstructions ?? [],
          pendingProposal: null,
          isGenerating: false,
        };
      } else {
        this.state = {
          ...this.state,
          summary: data.summary,
          explanation: data.explanation,
          diagnostics: [
            ...(data.diagnostics ?? []),
            ...analyzeStaticCodeIssues(this.state.files),
          ],
          setupInstructions: data.setupInstructions ?? [],
          isGenerating: false,
        };
      }

      this.emit();
      return data;
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to reach Coding Engine.';
      this.state = {
        ...this.state,
        isGenerating: false,
        error: msg,
      };
      this.emit();
      throw err;
    }
  }

  public exportBundleJson(): string {
    return JSON.stringify(
      {
        summary: this.state.summary,
        setupInstructions: this.state.setupInstructions,
        files: this.state.files,
      },
      null,
      2,
    );
  }

  private emit(): void {
    const snapshot = this.getState();
    for (const listener of this.listeners) {
      listener(snapshot);
    }
  }
}
