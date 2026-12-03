import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type UIEvent,
} from 'react';
import {
  AlertTriangle,
  Check,
  Code2,
  Copy,
  Download,
  Eye,
  FileCode2,
  FilePlus2,
  FolderTree,
  Play,
  RefreshCw,
  Sparkles,
  Terminal,
  Trash2,
  X,
} from 'lucide-react';
import {
  buildWebPreviewDocument,
  type CodingEngine,
  type CodingWorkspaceState,
} from '../core/CodingEngine';
import type { ConversationManager } from '../core/ConversationManager';
import {
  IntelligenceEngine,
  tokenizeSyntaxLine,
  type SyntaxToken,
} from '../core/IntelligenceEngine';
import type { WorkspaceTab } from '../core/StateManager';
import type { CodingMode, VisionAttachment } from '../shared/types';

interface CodingWorkspaceProps {
  isOpen: boolean;
  activeTab: WorkspaceTab;
  codingEngine: CodingEngine;
  conversationManager: ConversationManager;
  sharedVision: VisionAttachment | null;
  onSelectTab: (tab: WorkspaceTab) => void;
  onClose: () => void;
}

const TOKEN_CLASSES: Record<SyntaxToken['kind'], string> = {
  plain: 'text-slate-100',
  keyword: 'text-cyan-300',
  string: 'text-emerald-300',
  comment: 'text-slate-500 italic',
  number: 'text-amber-300',
  tag: 'text-fuchsia-300',
};

const STACK_OPTIONS = [
  { value: '', label: 'Auto detect' },
  { value: 'HTML/CSS/JS', label: 'HTML / CSS / JS' },
  { value: 'TypeScript', label: 'TypeScript' },
  { value: 'React', label: 'React' },
  { value: 'Python', label: 'Python' },
  { value: 'Node/Express', label: 'Node / Express' },
  { value: 'SQL', label: 'SQL' },
];

export function CodingWorkspace({
  isOpen,
  activeTab,
  codingEngine,
  conversationManager,
  sharedVision,
  onSelectTab,
  onClose,
}: CodingWorkspaceProps) {
  const [workspace, setWorkspace] = useState<CodingWorkspaceState>(() =>
    codingEngine.getState(),
  );
  const [prompt, setPrompt] = useState('');
  const [mode, setMode] = useState<CodingMode>('generate');
  const [languageHint, setLanguageHint] = useState('');
  const [newFilePath, setNewFilePath] = useState('');
  const [copiedFlag, setCopiedFlag] = useState(false);
  const [previewNonce, setPreviewNonce] = useState(0);

  const intelligence = useMemo(() => new IntelligenceEngine(), []);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const highlightRef = useRef<HTMLPreElement | null>(null);
  const gutterRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    return codingEngine.subscribe(setWorkspace);
  }, [codingEngine]);

  useEffect(() => {
    if (!isOpen) return;
    const onMessage = (event: MessageEvent) => {
      const data = event.data as
        | { type?: string; message?: string }
        | undefined;
      if (data?.type === 'ultron-preview-log' && data.message) {
        codingEngine.addRuntimeLog(data.message);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('message', onMessage);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('message', onMessage);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen, codingEngine, onClose]);

  const activeFile = useMemo(
    () =>
      workspace.files.find((f) => f.path === workspace.activeFilePath) ??
      workspace.files[0],
    [workspace.files, workspace.activeFilePath],
  );

  const lines = useMemo(
    () => (activeFile?.content ?? '').split('\n'),
    [activeFile?.content],
  );

  const tokenizedLines = useMemo(
    () =>
      lines.map((line) =>
        tokenizeSyntaxLine(line, activeFile?.language ?? 'plaintext'),
      ),
    [lines, activeFile?.language],
  );

  const previewDoc = useMemo(
    () => buildWebPreviewDocument(workspace.files),
    [workspace.files],
  );

  if (!isOpen) return null;

  const handleEditorScroll = (event: UIEvent<HTMLTextAreaElement>) => {
    const target = event.currentTarget;
    if (highlightRef.current) {
      highlightRef.current.scrollTop = target.scrollTop;
      highlightRef.current.scrollLeft = target.scrollLeft;
    }
    if (gutterRef.current) {
      gutterRef.current.scrollTop = target.scrollTop;
    }
  };

  const handleAssistSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const trimmed = prompt.trim();
    if (!trimmed || workspace.isGenerating) return;

    const analysis = intelligence.analyzeUserText(trimmed, Boolean(sharedVision));
    conversationManager.setLanguagePreference(analysis.languagePreference);
    conversationManager.setActiveIntent(analysis.intent);

    try {
      await codingEngine.runAssist({
        prompt: trimmed,
        mode,
        languageHint: languageHint || undefined,
        responseLanguage: analysis.languagePreference,
        imageBase64: sharedVision?.base64Jpeg,
        conversationSummary: conversationManager.getContextSummary(),
      });
      setPrompt('');
      setPreviewNonce((n) => n + 1);
    } catch {
      // Error state is stored and displayed in workspace.error
    }
  };

  const handleAddFile = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = newFilePath.trim();
    if (!trimmed) return;
    codingEngine.addFile(trimmed);
    setNewFilePath('');
    onSelectTab('editor');
  };

  const handleCopyActiveFile = async () => {
    if (!activeFile) return;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(activeFile.content);
        setCopiedFlag(true);
        setTimeout(() => setCopiedFlag(false), 1600);
      }
    } catch {
      // Clipboard may be restricted in non-HTTPS contexts
    }
  };

  const handleDownloadActiveFile = () => {
    if (!activeFile) return;
    const blob = new Blob([activeFile.content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = activeFile.path.split('/').pop() || 'code.txt';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleExportBundle = () => {
    const json = codingEngine.exportBundleJson();
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'ultron-project.json';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const errorCount = workspace.diagnostics.filter(
    (d) => d.severity === 'error',
  ).length;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="ULTRON Coding Workspace"
      className="fixed inset-0 z-40 flex flex-col bg-[#050811]/95 text-slate-100 backdrop-blur-2xl"
    >
      {/* Top IDE Header */}
      <header className="flex items-center justify-between gap-2 border-b border-white/10 bg-[#0a0f1c]/90 px-4 py-2.5 sm:px-6">
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-cyan-400/30 bg-cyan-500/10 text-cyan-300">
            <Code2 className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <h2 className="font-display truncate text-sm font-semibold tracking-wide text-slate-100 sm:text-base">
              ULTRON Coding Workspace
            </h2>
            <p className="truncate text-xs text-slate-400">{workspace.summary}</p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={() => void handleCopyActiveFile()}
            disabled={!activeFile}
            aria-label="Copy current file"
            className="flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3 text-xs font-medium text-slate-200 transition-colors hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {copiedFlag ? (
              <Check className="h-3.5 w-3.5 text-emerald-300" />
            ) : (
              <Copy className="h-3.5 w-3.5 text-slate-300" />
            )}
            <span className="hidden sm:inline">
              {copiedFlag ? 'Copied' : 'Copy'}
            </span>
          </button>

          <button
            type="button"
            onClick={handleDownloadActiveFile}
            disabled={!activeFile}
            aria-label="Download current file"
            className="flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3 text-xs font-medium text-slate-200 transition-colors hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5 text-slate-300" />
            <span className="hidden sm:inline">Save file</span>
          </button>

          <button
            type="button"
            onClick={handleExportBundle}
            aria-label="Export project JSON bundle"
            className="flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3 text-xs font-medium text-slate-200 transition-colors hover:bg-white/10"
          >
            <FolderTree className="h-3.5 w-3.5 text-cyan-300" />
            <span className="hidden md:inline">Export JSON</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close coding workspace"
            className="flex min-h-[38px] min-w-[38px] cursor-pointer items-center justify-center rounded-xl border border-white/10 bg-white/5 text-slate-300 transition-colors hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </header>

      {/* Pending Change Confirmation Banner (protects existing user edits) */}
      {workspace.pendingProposal && (
        <div
          role="region"
          aria-label="Proposed project changes"
          className="flex flex-col gap-3 border-b border-amber-400/25 bg-amber-950/35 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-6"
        >
          <div className="min-w-0 flex-1 space-y-1">
            <p className="text-xs font-semibold uppercase tracking-wider text-amber-200">
              Review proposed changes before applying
            </p>
            <p className="text-xs leading-relaxed text-amber-100/90">
              {workspace.pendingProposal.explanation ||
                workspace.pendingProposal.summary}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => {
                codingEngine.applyPendingProposal();
                setPreviewNonce((n) => n + 1);
              }}
              className="min-h-[36px] cursor-pointer rounded-xl border border-emerald-400/40 bg-emerald-500/20 px-3.5 text-xs font-medium text-emerald-100 transition-colors hover:bg-emerald-500/30"
            >
              Apply changes
            </button>
            <button
              type="button"
              onClick={() => codingEngine.discardPendingProposal()}
              className="min-h-[36px] cursor-pointer rounded-xl border border-white/15 bg-white/5 px-3 text-xs font-medium text-slate-300 transition-colors hover:bg-white/10"
            >
              Discard
            </button>
          </div>
        </div>
      )}

      {/* AI Coding Command Bar */}
      <form
        onSubmit={(e) => void handleAssistSubmit(e)}
        className="flex flex-col gap-2 border-b border-white/10 bg-[#080d19]/90 px-4 py-3 sm:flex-row sm:items-center sm:px-6"
      >
        <div className="flex items-center gap-2">
          <select
            value={mode}
            onChange={(e) => setMode(e.target.value as CodingMode)}
            aria-label="Coding mode"
            className="min-h-[38px] rounded-xl border border-white/10 bg-[#0d1424] px-2.5 text-xs font-medium text-slate-200 outline-none focus:border-cyan-400"
          >
            <option value="generate">Build / Generate</option>
            <option value="debug">Debug / Fix</option>
            <option value="refactor">Refactor</option>
            <option value="explain">Explain</option>
            <option value="review">Review</option>
          </select>

          <select
            value={languageHint}
            onChange={(e) => setLanguageHint(e.target.value)}
            aria-label="Target language or stack"
            className="min-h-[38px] rounded-xl border border-white/10 bg-[#0d1424] px-2.5 text-xs font-medium text-slate-200 outline-none focus:border-cyan-400"
          >
            {STACK_OPTIONS.map((opt) => (
              <option key={opt.label} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <div className="flex min-w-0 flex-1 items-center gap-2">
          <input
            type="text"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Describe what to build, debug, or explain (English or বাংলা)..."
            aria-label="Coding instruction"
            className="min-h-[38px] min-w-0 flex-1 rounded-xl border border-white/10 bg-[#0d1424] px-3 text-xs text-slate-100 placeholder:text-slate-500 outline-none focus:border-cyan-400"
          />

          {sharedVision && (
            <span
              title={`Image attached: ${sharedVision.label}`}
              aria-label={`Image attached: ${sharedVision.label}`}
              className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-cyan-400/30 bg-cyan-500/10 px-2 py-1 text-[11px] text-cyan-200"
            >
              <Eye className="h-3 w-3" />
              <span className="hidden md:inline">Image attached</span>
            </span>
          )}

          <button
            type="submit"
            disabled={workspace.isGenerating || !prompt.trim()}
            className="flex min-h-[38px] shrink-0 cursor-pointer items-center gap-1.5 rounded-xl border border-cyan-400/40 bg-cyan-500/20 px-4 text-xs font-semibold text-cyan-100 transition-colors hover:bg-cyan-500/30 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>{workspace.isGenerating ? 'Thinking...' : 'Run'}</span>
          </button>
        </div>
      </form>

      {/* Mobile View Switcher */}
      <nav
        aria-label="Workspace panels"
        className="flex border-b border-white/10 bg-[#070b15] px-4 lg:hidden"
      >
        {(
          [
            { id: 'editor', label: 'Editor', icon: FileCode2 },
            {
              id: 'debug',
              label:
                errorCount > 0 ? `Debug (${errorCount})` : 'Debug',
              icon: Terminal,
            },
            { id: 'preview', label: 'Preview', icon: Play },
          ] as const
        ).map(({ id, label, icon: Icon }) => {
          const selected = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => onSelectTab(id)}
              aria-current={selected ? 'page' : undefined}
              className={`flex min-h-[42px] flex-1 cursor-pointer items-center justify-center gap-1.5 border-b-2 text-xs font-medium transition-colors ${
                selected
                  ? 'border-cyan-400 text-cyan-200'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{label}</span>
            </button>
          );
        })}
      </nav>

      {/* Main Responsive Workspace Grid */}
      <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[220px_1fr_440px]">
        {/* File Explorer */}
        <aside
          className={`${
            activeTab === 'editor' ? 'flex' : 'hidden'
          } max-h-44 flex-col border-b border-white/10 bg-[#080c17] lg:flex lg:max-h-none lg:border-r lg:border-b-0`}
        >
          <div className="flex items-center justify-between border-b border-white/8 px-3 py-2.5">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Project files ({workspace.files.length})
            </span>
          </div>

          <ul className="min-h-0 flex-1 overflow-y-auto p-2 space-y-1">
            {workspace.files.map((file) => {
              const isSelected = file.path === activeFile?.path;
              return (
                <li key={file.path} className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => codingEngine.selectFile(file.path)}
                    aria-current={isSelected ? 'true' : undefined}
                    className={`flex min-h-[34px] min-w-0 flex-1 cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 text-left text-xs transition-colors ${
                      isSelected
                        ? 'bg-cyan-500/15 text-cyan-200 border border-cyan-400/30'
                        : 'text-slate-300 hover:bg-white/5 border border-transparent'
                    }`}
                  >
                    <span className="truncate font-mono-tabular">{file.path}</span>
                    <span className="shrink-0 text-[10px] uppercase text-slate-500">
                      {file.language}
                    </span>
                  </button>
                  {workspace.files.length > 1 && (
                    <button
                      type="button"
                      onClick={() => codingEngine.deleteFile(file.path)}
                      aria-label={`Delete ${file.path}`}
                      className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-rose-500/15 hover:text-rose-300"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </li>
              );
            })}
          </ul>

          <form
            onSubmit={handleAddFile}
            className="flex items-center gap-1.5 border-t border-white/8 p-2"
          >
            <input
              type="text"
              value={newFilePath}
              onChange={(e) => setNewFilePath(e.target.value)}
              placeholder="new-file.ts"
              aria-label="New file path"
              className="min-h-[34px] min-w-0 flex-1 rounded-lg border border-white/10 bg-[#0d1424] px-2.5 text-xs text-slate-100 placeholder:text-slate-500 outline-none focus:border-cyan-400"
            />
            <button
              type="submit"
              aria-label="Add file"
              className="flex h-[34px] w-[34px] shrink-0 cursor-pointer items-center justify-center rounded-lg border border-white/10 bg-white/5 text-slate-200 hover:bg-white/10"
            >
              <FilePlus2 className="h-3.5 w-3.5" />
            </button>
          </form>
        </aside>

        {/* Syntax-Highlighted Code Editor */}
        <section
          aria-label="Code editor"
          className={`${
            activeTab === 'editor' ? 'flex' : 'hidden'
          } min-h-0 flex-col bg-[#060913] lg:flex lg:border-r lg:border-white/10`}
        >
          <div className="flex items-center justify-between border-b border-white/8 px-4 py-2 text-xs text-slate-400">
            <span className="font-mono-tabular font-medium text-slate-200">
              {activeFile?.path ?? 'No file'}
            </span>
            <span className="font-mono-tabular text-[11px] text-slate-500">
              {lines.length} lines · {activeFile?.language ?? 'text'}
            </span>
          </div>

          <div className="relative flex min-h-0 flex-1 overflow-hidden">
            {/* Line Numbers */}
            <div
              ref={gutterRef}
              aria-hidden="true"
              className="w-11 shrink-0 overflow-hidden border-r border-white/8 bg-[#070b16] py-4 pr-2.5 text-right font-mono-tabular text-[12px] leading-6 text-slate-600 select-none"
            >
              {lines.map((_, idx) => (
                <div key={idx}>{idx + 1}</div>
              ))}
            </div>

            {/* Syntax Highlight Overlay + Transparent Editable Textarea */}
            <div className="relative min-w-0 flex-1 overflow-hidden">
              <pre
                ref={highlightRef}
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 overflow-hidden p-4 font-mono-tabular text-[13px] leading-6 whitespace-pre"
              >
                {tokenizedLines.map((tokens, lineIndex) => (
                  <div key={lineIndex}>
                    {tokens.map((tok, tokIndex) => (
                      <span key={tokIndex} className={TOKEN_CLASSES[tok.kind]}>
                        {tok.text}
                      </span>
                    ))}
                  </div>
                ))}
              </pre>

              <textarea
                ref={textareaRef}
                value={activeFile?.content ?? ''}
                onChange={(e) => {
                  if (activeFile) {
                    codingEngine.updateFileContent(activeFile.path, e.target.value);
                  }
                }}
                onScroll={handleEditorScroll}
                spellCheck={false}
                autoCapitalize="off"
                autoComplete="off"
                wrap="off"
                aria-label={`Code editor for ${activeFile?.path ?? 'file'}`}
                className="relative z-10 h-full w-full resize-none overflow-auto bg-transparent p-4 font-mono-tabular text-[13px] leading-6 text-transparent caret-cyan-300 outline-none selection:bg-cyan-500/30"
              />
            </div>
          </div>
        </section>

        {/* Right Side: Preview + Debug & Explanation */}
        <section
          className={`${
            activeTab === 'debug' || activeTab === 'preview' ? 'flex' : 'hidden'
          } min-h-0 flex-col bg-[#070b15] lg:flex`}
        >
          {/* Live Preview */}
          <div
            className={`${
              activeTab === 'preview' ? 'flex flex-1' : 'hidden'
            } min-h-0 flex-col border-b border-white/10 lg:flex lg:h-[48%]`}
          >
            <div className="flex items-center justify-between border-b border-white/8 px-4 py-2">
              <span className="text-xs font-medium text-slate-300">
                Live Sandbox Preview
              </span>
              {previewDoc && (
                <button
                  type="button"
                  onClick={() => setPreviewNonce((n) => n + 1)}
                  aria-label="Reload preview"
                  className="flex h-7 cursor-pointer items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2 text-[11px] text-slate-300 hover:bg-white/10"
                >
                  <RefreshCw className="h-3 w-3" />
                  <span>Reload</span>
                </button>
              )}
            </div>

            {previewDoc ? (
              <iframe
                key={previewNonce}
                title="Live web project preview"
                sandbox="allow-scripts"
                srcDoc={previewDoc}
                className="min-h-0 w-full flex-1 bg-[#05070c]"
              />
            ) : (
              <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center">
                <Terminal className="h-6 w-6 text-slate-500" />
                <p className="text-xs font-medium text-slate-300">
                  No HTML entry file in this project
                </p>
                <p className="max-w-xs text-xs text-slate-500">
                  Backend, Python, and SQL files can be copied or exported below
                  and run using the setup steps in the Debug & Notes panel.
                </p>
              </div>
            )}
          </div>

          {/* Debug, Diagnostics & AI Explanation */}
          <div
            className={`${
              activeTab === 'debug' ? 'flex flex-1' : 'hidden'
            } min-h-0 flex-col overflow-y-auto p-4 space-y-4 lg:flex lg:h-[52%]`}
          >
            {workspace.error && (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-xl border border-rose-400/30 bg-rose-950/50 p-3 text-xs text-rose-100"
              >
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" />
                <span>{workspace.error}</span>
              </div>
            )}

            <div className="space-y-1.5 rounded-xl border border-white/8 bg-white/[0.03] p-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-slate-200">
                  ULTRON Engineering Notes
                </h3>
                <span className="text-[10px] text-slate-500">
                  Static & sandbox checks
                </span>
              </div>
              <p className="text-xs leading-relaxed text-slate-300 whitespace-pre-wrap">
                {workspace.explanation}
              </p>
              {workspace.setupInstructions.length > 0 && (
                <ul className="mt-2 space-y-1 border-t border-white/8 pt-2 text-[11px] text-slate-400">
                  {workspace.setupInstructions.map((step, i) => (
                    <li key={i}>• {step}</li>
                  ))}
                </ul>
              )}
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-slate-200">
                  Diagnostics ({workspace.diagnostics.length})
                </h3>
              </div>
              {workspace.diagnostics.length === 0 ? (
                <p className="rounded-xl border border-white/8 bg-white/[0.02] px-3 py-2.5 text-xs text-emerald-300/90">
                  No static syntax issues detected across workspace files.
                </p>
              ) : (
                <ul className="space-y-2">
                  {workspace.diagnostics.map((diag) => (
                    <li
                      key={diag.id}
                      className={`rounded-xl border p-2.5 text-xs ${
                        diag.severity === 'error'
                          ? 'border-rose-400/30 bg-rose-950/35 text-rose-100'
                          : 'border-amber-400/25 bg-amber-950/25 text-amber-100'
                      }`}
                    >
                      <p className="font-mono-tabular font-semibold">
                        {diag.filePath}
                        {diag.line ? `:${diag.line}` : ''} — {diag.message}
                      </p>
                      {diag.suggestion && (
                        <p className="mt-1 text-[11px] opacity-85">
                          {diag.suggestion}
                        </p>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {workspace.runtimeLogs.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold text-rose-200">
                    Sandbox Runtime Logs ({workspace.runtimeLogs.length})
                  </h3>
                  <button
                    type="button"
                    onClick={() => codingEngine.clearRuntimeLogs()}
                    className="cursor-pointer text-[11px] text-slate-400 hover:text-slate-200"
                  >
                    Clear
                  </button>
                </div>
                <ul className="space-y-1 rounded-xl border border-rose-400/20 bg-rose-950/25 p-2.5 font-mono-tabular text-[11px] text-rose-200">
                  {workspace.runtimeLogs.map((log, i) => (
                    <li key={i}>{log}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
