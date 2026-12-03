import type {
  CodeDiagnostic,
  ProjectFile,
  SupportedLanguagePreference,
  TaskIntent,
} from '../shared/types';

export interface SyntaxToken {
  text: string;
  kind: 'plain' | 'keyword' | 'string' | 'comment' | 'number' | 'tag';
}

const BENGALI_SCRIPT_REGEX = /[\u0980-\u09FF]/;
const BANGLISH_HINTS =
  /\b(amar|tumi|tui|amake|korbo|koro|bolo|bujhao|ki|keno|kivabe|bhai|ektu|kotha|baniye|dao|likho|code ta|banglay|bangla)\b/i;

const DEBUG_HINTS =
  /\b(bug|error|fix|broken|crash|exception|undefined|null|syntax|debug|issue|fail|failing|not working|ভুল|এরর|সমস্যা|ঠিক করো)\b/i;
const EXPLAIN_HINTS =
  /\b(explain|why|how does|what is|understand|review|bojhaw|bujhao|বোঝাও|ব্যাখ্যা)\b/i;
const CODING_HINTS =
  /\b(code|build|create|website|app|api|database|schema|html|css|javascript|typescript|react|python|sql|refactor|optimize|component|function|কোড|ওয়েবসাইট|অ্যাপ|বানাও|লিখো)\b/i;
const VISION_HINTS =
  /\b(look|see|camera|screenshot|image|photo|screen|what is this|দেখো|ছবি|স্ক্রিনশট|ক্যামেরা)\b/i;
const BROWSER_ACTION_HINTS =
  /\b(open|website|launch|search|timer|time|clipboard|copy)\b/i;

export function detectLanguagePreference(
  text: string,
): SupportedLanguagePreference {
  const hasBengaliScript = BENGALI_SCRIPT_REGEX.test(text);
  const hasLatinWords = /[a-zA-Z]{2,}/.test(text);

  if (hasBengaliScript && hasLatinWords) {
    return 'mixed';
  }
  if (hasBengaliScript) {
    return 'bengali';
  }
  if (BANGLISH_HINTS.test(text)) {
    return 'mixed';
  }
  return 'english';
}

export function classifyTaskIntent(
  text: string,
  hasVisionInput = false,
): TaskIntent {
  const trimmed = text.trim();
  if (!trimmed) {
    return hasVisionInput ? 'vision_inspect' : 'voice_chat';
  }
  if (DEBUG_HINTS.test(trimmed)) {
    return 'coding_debug';
  }
  if (
    EXPLAIN_HINTS.test(trimmed) &&
    /(code|function|api|bug|class|file|কোড|অ্যাপ)/i.test(trimmed)
  ) {
    return 'coding_explain';
  }
  if (CODING_HINTS.test(trimmed)) {
    return 'coding_build';
  }
  if (VISION_HINTS.test(trimmed) || hasVisionInput) {
    return 'vision_inspect';
  }
  if (BROWSER_ACTION_HINTS.test(trimmed)) {
    return 'browser_action';
  }
  return 'voice_chat';
}

export function analyzeStaticCodeIssues(
  files: ProjectFile[],
): CodeDiagnostic[] {
  const diagnostics: CodeDiagnostic[] = [];

  for (const file of files) {
    if (!file.content.trim()) {
      diagnostics.push({
        id: `empty-${file.path}`,
        severity: 'warning',
        filePath: file.path,
        message: 'File is currently empty.',
        suggestion: 'Add code or ask ULTRON to generate content for this file.',
      });
      continue;
    }

    const lang = file.language.toLowerCase();
    if (
      lang === 'javascript' ||
      lang === 'typescript' ||
      lang === 'tsx' ||
      lang === 'jsx' ||
      lang === 'css' ||
      lang === 'json'
    ) {
      const balance = checkDelimiterBalance(file.content);
      if (balance !== null) {
        diagnostics.push({
          id: `brace-${file.path}-${balance.line}`,
          severity: 'error',
          filePath: file.path,
          line: balance.line,
          message: balance.message,
          suggestion: 'Check opening and closing brackets around this line.',
        });
      }
    }

    if (lang === 'json') {
      try {
        JSON.parse(file.content);
      } catch (err) {
        diagnostics.push({
          id: `json-${file.path}`,
          severity: 'error',
          filePath: file.path,
          message:
            err instanceof Error ? `Invalid JSON: ${err.message}` : 'Invalid JSON syntax.',
        });
      }
    }
  }

  return diagnostics;
}

function checkDelimiterBalance(
  source: string,
): { line: number; message: string } | null {
  const pairs: Record<string, string> = { '(': ')', '{': '}', '[': ']' };
  const closing = new Set([')', '}', ']']);
  const stack: Array<{ char: string; line: number }> = [];

  const lines = source.split('\n');
  let inSingle = false;
  let inDouble = false;
  let inBacktick = false;

  for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
    const line = lines[lineIdx] ?? '';
    for (let i = 0; i < line.length; i++) {
      const ch = line[i] ?? '';
      const prev = i > 0 ? line[i - 1] : '';
      const next = i + 1 < line.length ? line[i + 1] : '';

      if (!inSingle && !inDouble && !inBacktick && ch === '/' && next === '/') {
        break;
      }

      if (ch === "'" && !inDouble && !inBacktick && prev !== '\\') {
        inSingle = !inSingle;
        continue;
      }
      if (ch === '"' && !inSingle && !inBacktick && prev !== '\\') {
        inDouble = !inDouble;
        continue;
      }
      if (ch === '`' && !inSingle && !inDouble && prev !== '\\') {
        inBacktick = !inBacktick;
        continue;
      }

      if (inSingle || inDouble || inBacktick) continue;

      if (pairs[ch]) {
        stack.push({ char: ch, line: lineIdx + 1 });
      } else if (closing.has(ch)) {
        const top = stack.pop();
        if (!top || pairs[top.char] !== ch) {
          return {
            line: lineIdx + 1,
            message: `Unexpected closing "${ch}"`,
          };
        }
      }
    }
  }

  if (stack.length > 0) {
    const unclosed = stack[stack.length - 1]!;
    return {
      line: unclosed.line,
      message: `Unclosed "${unclosed.char}" opened on line ${unclosed.line}`,
    };
  }

  return null;
}

const KEYWORD_PATTERN =
  /\b(import|export|from|const|let|var|function|return|async|await|if|else|for|while|switch|case|break|default|class|interface|type|extends|implements|new|try|catch|finally|throw|def|elif|pass|True|False|None|SELECT|FROM|WHERE|INSERT|UPDATE|CREATE|TABLE)\b/;

export function tokenizeSyntaxLine(
  line: string,
  language: string,
): SyntaxToken[] {
  if (!line) return [{ text: ' ', kind: 'plain' }];

  const trimmed = line.trim();
  const lang = language.toLowerCase();

  if (
    trimmed.startsWith('//') ||
    trimmed.startsWith('#') ||
    trimmed.startsWith('/*') ||
    trimmed.startsWith('<!--')
  ) {
    return [{ text: line, kind: 'comment' }];
  }

  const tokens: SyntaxToken[] = [];
  const regex =
    lang === 'html'
      ? /(<\/?[a-zA-Z0-9-]+|\/?>|"[^"]*"|'[^']*')/g
      : /("[^"\\]*(?:\\.[^"\\]*)*"|'[^'\\]*(?:\\.[^'\\]*)*'|`[^`\\]*(?:\\.[^`\\]*)*`|\b\d+(?:\.\d+)?\b|\b(?:import|export|from|const|let|var|function|return|async|await|if|else|for|while|switch|case|break|default|class|interface|type|extends|implements|new|try|catch|finally|throw|def|elif|pass|True|False|None|SELECT|FROM|WHERE|INSERT|UPDATE|CREATE|TABLE)\b)/g;

  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(line)) !== null) {
    if (match.index > lastIndex) {
      tokens.push({
        text: line.slice(lastIndex, match.index),
        kind: 'plain',
      });
    }
    const val = match[0];
    let kind: SyntaxToken['kind'] = 'plain';
    if (val.startsWith('<') || val === '>' || val === '/>') {
      kind = 'tag';
    } else if (
      val.startsWith('"') ||
      val.startsWith("'") ||
      val.startsWith('`')
    ) {
      kind = 'string';
    } else if (/^\d/.test(val)) {
      kind = 'number';
    } else if (KEYWORD_PATTERN.test(val)) {
      kind = 'keyword';
    }
    tokens.push({ text: val, kind });
    lastIndex = regex.lastIndex;
  }

  if (lastIndex < line.length) {
    tokens.push({ text: line.slice(lastIndex), kind: 'plain' });
  }

  return tokens;
}

export class IntelligenceEngine {
  public analyzeUserText(text: string, hasVisionInput = false) {
    return {
      intent: classifyTaskIntent(text, hasVisionInput),
      languagePreference: detectLanguagePreference(text),
    };
  }

  public inspectProject(files: ProjectFile[]): CodeDiagnostic[] {
    return analyzeStaticCodeIssues(files);
  }
}
