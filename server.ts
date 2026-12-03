import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocket, WebSocketServer } from 'ws';
import {
  GoogleGenAI,
  Modality,
  Type,
  type LiveServerMessage,
  type Session,
} from '@google/genai';
import {
  ULTRON_SYSTEM_PROMPT,
  ULTRON_TOOL_DECLARATIONS,
} from './src/shared/tools.ts';
import type {
  ClientToServerMessage,
  CodingAssistRequest,
  CodingAssistResponse,
  ServerToClientMessage,
  ToolCallItem,
} from './src/shared/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const LIVE_MODEL = 'gemini-3.1-flash-live-preview';
const CODING_MODEL = 'gemini-4-hydrogen';

function getConfiguredApiKey(): string | null {
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key || key === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return key;
}

function sendJson(ws: WebSocket, payload: ServerToClientMessage): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function extractCleanApiError(error: unknown): string {
  const raw =
    error instanceof Error ? error.message : 'Failed to generate coding response.';
  try {
    const parsed = JSON.parse(raw) as { error?: { message?: string }; message?: string };
    return parsed?.error?.message || parsed?.message || raw;
  } catch {
    return raw;
  }
}

function buildCodingSystemInstruction(req: CodingAssistRequest): string {
  const langRule =
    req.responseLanguage === 'bengali'
      ? 'Write summary, explanation, and setupInstructions in clear, natural Bengali (বাংলা) using standard technical terms in English.'
      : req.responseLanguage === 'mixed'
        ? 'Write explanation in natural mixed Bangla-English (Banglish / Bengali with clear English technical terms) matching a friendly developer conversation.'
        : 'Write summary, explanation, and setupInstructions in clear, concise English.';

  return `You are ULTRON, an expert senior software engineer and AI coding partner.
${langRule}

Capabilities & Engineering Standards:
- Write clean, modular, secure, production-ready code across HTML/CSS/JS, TypeScript, React, Python, Node/Express, SQL, and REST APIs.
- For browser web apps/widgets, include an index.html, styles.css, and app.js (or clean modular files) that work directly in a sandboxed HTML preview iframe without missing external local paths.
- For backend/database/Python/CLI requests, generate clean multi-file project structures and list accurate setupInstructions.
- When mode is "explain" or "review", set hasProjectChanges to false unless the user asks for fixes, and provide deep diagnostics and clear line-by-line reasoning.
- When mode is "debug" or "refactor", fix root causes, check edge cases and security (XSS, SQL injection, missing null guards), set hasProjectChanges to true, and clearly explain what changed and why.
- If an image/screenshot is attached, read visible errors, stack traces, UI layout issues, or code directly from the screenshot.
- Honesty rule: Never claim the code was executed or passed tests unless you are only describing static inspection.`;
}

async function startServer(): Promise<void> {
  const app = express();
  app.use(express.json({ limit: '10mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      model: LIVE_MODEL,
      codingModel: CODING_MODEL,
      configured: Boolean(getConfiguredApiKey()),
    });
  });

  app.post('/api/coding/assist', async (req, res) => {
    const apiKey = getConfiguredApiKey();
    if (!apiKey) {
      res.status(503).json({
        error:
          'Gemini API key is missing. Add GEMINI_API_KEY in Settings > Secrets to use the Coding Engine.',
      });
      return;
    }

    const body = req.body as Partial<CodingAssistRequest> | undefined;
    const prompt = typeof body?.prompt === 'string' ? body.prompt.trim() : '';
    if (!prompt) {
      res.status(400).json({ error: 'Coding prompt is required.' });
      return;
    }

    const safeReq: CodingAssistRequest = {
      prompt,
      mode: body?.mode ?? 'generate',
      languageHint: body?.languageHint,
      responseLanguage: body?.responseLanguage ?? 'english',
      files: Array.isArray(body?.files) ? body.files : [],
      activeFilePath: body?.activeFilePath,
      imageBase64:
        typeof body?.imageBase64 === 'string' ? body.imageBase64 : undefined,
      conversationSummary: body?.conversationSummary,
    };

    const workspaceContext = safeReq.files
      .slice(0, 12)
      .map(
        (f) =>
          `--- FILE: ${f.path} (${f.language}) ---\n${f.content.slice(0, 12000)}`,
      )
      .join('\n\n');

    const textPrompt = [
      `Mode: ${safeReq.mode}`,
      safeReq.languageHint ? `Language/Stack hint: ${safeReq.languageHint}` : '',
      safeReq.activeFilePath ? `Active file: ${safeReq.activeFilePath}` : '',
      safeReq.conversationSummary
        ? `Session context: ${safeReq.conversationSummary}`
        : '',
      `User request: ${safeReq.prompt}`,
      workspaceContext ? `\nCurrent workspace files:\n${workspaceContext}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    const parts: Array<
      | { text: string }
      | { inlineData: { mimeType: string; data: string } }
    > = [];

    if (safeReq.imageBase64) {
      parts.push({
        inlineData: {
          mimeType: 'image/jpeg',
          data: safeReq.imageBase64,
        },
      });
    }
    parts.push({ text: textPrompt });

    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });

      const requestConfig = {
        systemInstruction: buildCodingSystemInstruction(safeReq),
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            summary: {
              type: Type.STRING,
              description: 'Short 3-8 word summary of the solution or analysis.',
            },
            explanation: {
              type: Type.STRING,
              description:
                'Clear explanation of what was built, root cause, or code walkthrough.',
            },
            hasProjectChanges: {
              type: Type.BOOLEAN,
              description:
                'True when returning updated/generated project files, false for pure explanation/review.',
            },
            files: {
              type: Type.ARRAY,
              description:
                'Complete updated project files when hasProjectChanges is true.',
              items: {
                type: Type.OBJECT,
                properties: {
                  path: { type: Type.STRING },
                  language: { type: Type.STRING },
                  content: { type: Type.STRING },
                },
                required: ['path', 'language', 'content'],
              },
            },
            diagnostics: {
              type: Type.ARRAY,
              description: 'Detected bugs, warnings, or review notes.',
              items: {
                type: Type.OBJECT,
                properties: {
                  id: { type: Type.STRING },
                  severity: { type: Type.STRING },
                  filePath: { type: Type.STRING },
                  line: { type: Type.INTEGER },
                  message: { type: Type.STRING },
                  suggestion: { type: Type.STRING },
                },
                required: ['id', 'severity', 'filePath', 'message'],
              },
            },
            setupInstructions: {
              type: Type.ARRAY,
              description: 'Short practical steps to run or verify the code.',
              items: { type: Type.STRING },
            },
          },
          required: [
            'summary',
            'explanation',
            'hasProjectChanges',
            'files',
            'diagnostics',
            'setupInstructions',
          ],
        },
      };

      let response;
      let lastError: unknown;
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          response = await ai.models.generateContent({
            model: CODING_MODEL,
            contents: { parts },
            config: requestConfig,
          });
          break;
        } catch (err) {
          lastError = err;
          const text = err instanceof Error ? err.message : String(err);
          const transient =
            text.includes('503') ||
            text.includes('UNAVAILABLE') ||
            text.includes('429');
          if (!transient) {
            throw err;
          }
          if (attempt === 0) {
            await new Promise((r) => setTimeout(r, 400));
          }
        }
      }
      if (!response) {
        const lastText =
          lastError instanceof Error ? lastError.message : String(lastError);
        if (lastText.includes('503') || lastText.includes('UNAVAILABLE')) {
          response = await ai.models.generateContent({
            model: 'gemini-3.1-flash-lite',
            contents: { parts },
            config: requestConfig,
          });
        } else {
          throw lastError ?? new Error('No response from Gemini coding model.');
        }
      }

      const rawText = (response.text ?? '{}').trim();
      const parsed = JSON.parse(rawText) as CodingAssistResponse;
      res.json({
        summary: parsed.summary || 'Coding assistance complete',
        explanation: parsed.explanation || '',
        hasProjectChanges: Boolean(parsed.hasProjectChanges),
        files: Array.isArray(parsed.files) ? parsed.files : [],
        diagnostics: Array.isArray(parsed.diagnostics) ? parsed.diagnostics : [],
        setupInstructions: Array.isArray(parsed.setupInstructions)
          ? parsed.setupInstructions
          : [],
      } satisfies CodingAssistResponse);
    } catch (error) {
      const msg = extractCleanApiError(error);
      res.status(502).json({ error: msg });
    }
  });

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/live' });

  wss.on('connection', async (clientWs) => {
    const apiKey = getConfiguredApiKey();
    if (!apiKey) {
      sendJson(clientWs, {
        type: 'error',
        message:
          'Gemini API key is missing. Add GEMINI_API_KEY in Settings > Secrets to connect ULTRON.',
      });
      clientWs.close(1008, 'Missing API key');
      return;
    }

    const ai = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });

    let liveSession: Session | null = null;
    let isClosing = false;

    const closeAll = () => {
      if (isClosing) return;
      isClosing = true;
      if (liveSession) {
        try {
          liveSession.close();
        } catch {
          // Ignore close errors
        }
        liveSession = null;
      }
      if (
        clientWs.readyState === WebSocket.OPEN ||
        clientWs.readyState === WebSocket.CONNECTING
      ) {
        clientWs.close();
      }
    };

    try {
      liveSession = await ai.live.connect({
        model: LIVE_MODEL,
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: 'Zephyr' },
            },
          },
          systemInstruction: ULTRON_SYSTEM_PROMPT,
          tools: [{ functionDeclarations: ULTRON_TOOL_DECLARATIONS }],
        },
        callbacks: {
          onmessage: (message: LiveServerMessage) => {
            const parts = message.serverContent?.modelTurn?.parts ?? [];
            for (const part of parts) {
              if (part.inlineData?.data) {
                sendJson(clientWs, {
                  type: 'audio',
                  data: part.inlineData.data,
                });
              }
            }

            if (message.serverContent?.interrupted) {
              sendJson(clientWs, { type: 'interrupted' });
            }

            if (message.serverContent?.turnComplete) {
              sendJson(clientWs, { type: 'turnComplete' });
            }

            const rawCalls = message.toolCall?.functionCalls ?? [];
            if (rawCalls.length > 0) {
              const functionCalls: ToolCallItem[] = rawCalls.map((call, i) => ({
                id: call.id || `call-${Date.now()}-${i}`,
                name: call.name || '',
                args: (call.args as Record<string, unknown>) ?? {},
              }));
              sendJson(clientWs, { type: 'toolCall', functionCalls });
            }
          },
          onerror: (err: ErrorEvent) => {
            sendJson(clientWs, {
              type: 'error',
              message: err?.message || 'Gemini Live connection error.',
            });
            closeAll();
          },
          onclose: (event: CloseEvent) => {
            if (!isClosing && event?.reason) {
              sendJson(clientWs, {
                type: 'error',
                message: `Live session ended: ${event.reason}`,
              });
            }
            closeAll();
          },
        },
      });

      if (clientWs.readyState === WebSocket.OPEN) {
        sendJson(clientWs, { type: 'ready' });
      } else {
        closeAll();
        return;
      }
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : 'Failed to connect to Gemini Live API.';
      sendJson(clientWs, { type: 'error', message });
      closeAll();
      return;
    }

    clientWs.on('message', (rawData) => {
      if (!liveSession || isClosing) return;
      try {
        const msg = JSON.parse(rawData.toString()) as ClientToServerMessage;
        if (msg.type === 'audio' && msg.data) {
          liveSession.sendRealtimeInput({
            audio: {
              data: msg.data,
              mimeType: 'audio/pcm;rate=16000',
            },
          });
        } else if (msg.type === 'video' && msg.data) {
          liveSession.sendRealtimeInput({
            video: {
              data: msg.data,
              mimeType: msg.mimeType || 'image/jpeg',
            },
          });
        } else if (msg.type === 'contextNote' && msg.text) {
          liveSession.sendRealtimeInput({
            text: msg.text,
          });
        } else if (
          msg.type === 'toolResponse' &&
          Array.isArray(msg.functionResponses)
        ) {
          liveSession.sendToolResponse({
            functionResponses: msg.functionResponses.map((r) => ({
              id: r.id,
              name: r.name,
              response: r.response,
            })),
          });
        }
      } catch {
        // Ignore malformed client messages
      }
    });

    clientWs.on('close', () => {
      closeAll();
    });

    clientWs.on('error', () => {
      closeAll();
    });
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`ULTRON server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start ULTRON server:', err);
  process.exit(1);
});
