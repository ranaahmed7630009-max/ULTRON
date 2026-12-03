import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeRmsLevel,
  detectSpeechActivity,
  downsampleFloat32,
  float32ToInt16Pcm,
  int16ToBase64,
} from './AudioStreamer';
import { base64ToInt16Array, int16ToFloat32 } from './AudioPlayer';
import {
  buildWebPreviewDocument,
  CodingEngine,
  inferLanguageFromPath,
  sanitizeProjectPath,
} from './CodingEngine';
import { ConversationManager } from './ConversationManager';
import {
  analyzeStaticCodeIssues,
  classifyTaskIntent,
  detectLanguagePreference,
  tokenizeSyntaxLine,
} from './IntelligenceEngine';
import { canEmitVideoFrame, computeScaledDimensions } from './PerceptionEngine';
import { canTransitionState, StateManager } from './StateManager';
import { normalizeWebsiteUrl, ToolManager } from './ToolManager';

test('StateManager enforces valid transitions and handles interruptions', () => {
  assert.equal(canTransitionState('disconnected', 'connecting'), true);
  assert.equal(canTransitionState('disconnected', 'speaking'), false);

  const sm = new StateManager();
  assert.equal(sm.getSnapshot().assistantState, 'disconnected');

  assert.equal(sm.setAssistantState('speaking'), false);
  assert.equal(sm.setAssistantState('connecting'), true);
  assert.equal(sm.setAssistantState('listening'), true);
  assert.equal(sm.setAssistantState('speaking'), true);

  sm.setLevels({ outputLevel: 0.8 });
  sm.handleInterruption();
  assert.equal(sm.getSnapshot().assistantState, 'listening');
  assert.equal(sm.getSnapshot().outputLevel, 0);

  sm.setMuted(true);
  assert.equal(sm.getSnapshot().isMuted, true);

  sm.setWorkspaceOpen(true, 'preview');
  assert.equal(sm.getSnapshot().isWorkspaceOpen, true);
  assert.equal(sm.getSnapshot().activeWorkspaceTab, 'preview');

  assert.equal(sm.setAssistantState('disconnected'), true);
  assert.equal(sm.getSnapshot().isMuted, false);
  sm.reset();
});

test('PCM16 audio encoding, base64 transport, VAD, and decoding round-trip cleanly', () => {
  const input = new Float32Array([0, 0.5, -0.5, 1, -1]);
  const pcm = float32ToInt16Pcm(input);
  assert.equal(pcm[0], 0);
  assert.equal(pcm[3], 32767);
  assert.equal(pcm[4], -32768);

  const b64 = int16ToBase64(pcm);
  const decodedPcm = base64ToInt16Array(b64);
  assert.deepEqual(Array.from(decodedPcm), Array.from(pcm));

  const floatBack = int16ToFloat32(decodedPcm);
  assert.ok(Math.abs(floatBack[1] - 0.5) < 0.001);
  assert.ok(Math.abs(floatBack[2] + 0.5) < 0.001);

  assert.equal(detectSpeechActivity(0.05), false);
  assert.equal(detectSpeechActivity(0.24), true);
});

test('downsampleFloat32 converts 48kHz to 16kHz at 1/3 length', () => {
  const input = new Float32Array(480);
  for (let i = 0; i < input.length; i++) {
    input[i] = Math.sin(i * 0.1);
  }
  const downsampled = downsampleFloat32(input, 48000, 16000);
  assert.equal(downsampled.length, 160);
  assert.ok(computeRmsLevel(downsampled) > 0);
});

test('ToolManager sanitizes URLs, executes openWebsite & workspace tools, and supports expansion', async () => {
  assert.deepEqual(normalizeWebsiteUrl('github'), {
    url: 'https://github.com/',
    domain: 'github.com',
  });
  assert.deepEqual(normalizeWebsiteUrl('wikipedia.org'), {
    url: 'https://wikipedia.org/',
    domain: 'wikipedia.org',
  });
  assert.equal(normalizeWebsiteUrl('javascript:alert(1)'), null);
  assert.equal(normalizeWebsiteUrl('data:text/html,hi'), null);

  const sm = new StateManager();
  const codingEngine = new CodingEngine();
  const tm = new ToolManager(sm, { codingEngine });

  const openRes = await tm.executeToolCall({
    id: 'call-1',
    name: 'openWebsite',
    args: { url: 'github.com', title: 'GitHub' },
  });
  assert.equal(openRes.response.success, true);
  assert.equal(sm.getSnapshot().recentAction?.url, 'https://github.com/');

  const timeRes = await tm.executeToolCall({
    id: 'call-2',
    name: 'getCurrentTime',
    args: {},
  });
  assert.equal(timeRes.response.success, true);
  assert.equal(typeof timeRes.response.localTime, 'string');

  const timerRes = await tm.executeToolCall({
    id: 'call-3',
    name: 'setCountdownTimer',
    args: { seconds: 120, label: 'Tea' },
  });
  assert.equal(timerRes.response.success, true);
  assert.equal(sm.getSnapshot().activeTimer?.label, 'Tea');
  assert.equal(sm.getSnapshot().activeTimer?.totalSeconds, 120);

  const wsRes = await tm.executeToolCall({
    id: 'call-ws',
    name: 'openCodingWorkspace',
    args: { focusTab: 'debug' },
  });
  assert.equal(wsRes.response.success, true);
  assert.equal(sm.getSnapshot().isWorkspaceOpen, true);
  assert.equal(sm.getSnapshot().activeWorkspaceTab, 'debug');

  tm.registerTool('customPing', (args) => ({ pong: args.value }));
  const customRes = await tm.executeToolCall({
    id: 'call-4',
    name: 'customPing',
    args: { value: 42 },
  });
  assert.deepEqual(customRes.response, { pong: 42 });

  sm.reset();
});

test('IntelligenceEngine detects English, Bengali, Banglish, intent, static issues, and tokens', () => {
  assert.equal(detectLanguagePreference('Build a REST API in Python'), 'english');
  assert.equal(detectLanguagePreference('আমাকে একটা সুন্দর অ্যাপ বানিয়ে দাও'), 'bengali');
  assert.equal(detectLanguagePreference('Amar React code ta ektu fix koro'), 'mixed');
  assert.equal(detectLanguagePreference('এই TypeScript error টা ঠিক করো'), 'mixed');

  assert.equal(classifyTaskIntent('Fix this undefined error in app.js'), 'coding_debug');
  assert.equal(classifyTaskIntent('Create a todo app with HTML and CSS'), 'coding_build');
  assert.equal(classifyTaskIntent('Explain how this API function works'), 'coding_explain');
  assert.equal(classifyTaskIntent('Look at this screenshot', true), 'vision_inspect');

  const issues = analyzeStaticCodeIssues([
    { path: 'bad.js', language: 'javascript', content: 'function test() {\n  return 1;' },
    { path: 'data.json', language: 'json', content: '{ invalid' },
  ]);
  assert.ok(issues.some((d) => d.filePath === 'bad.js' && d.severity === 'error'));
  assert.ok(issues.some((d) => d.filePath === 'data.json' && d.severity === 'error'));

  const tokens = tokenizeSyntaxLine('const x = "hi";', 'javascript');
  assert.ok(tokens.some((t) => t.kind === 'keyword' && t.text === 'const'));
  assert.ok(tokens.some((t) => t.kind === 'string' && t.text === '"hi"'));
});

test('ConversationManager and PerceptionEngine maintain context and frame guards', () => {
  const cm = new ConversationManager();
  cm.setLanguagePreference('mixed');
  cm.setActiveIntent('coding_build');
  cm.setActiveProjectSummary('Weather Widget');
  cm.recordEvent('coding', 'Generated 3 files');
  const summary = cm.getContextSummary();
  assert.match(summary, /coding_build/);
  assert.match(summary, /mixed/);
  assert.match(summary, /Weather Widget/);

  assert.deepEqual(computeScaledDimensions(1600, 800, 800), {
    width: 800,
    height: 400,
  });
  assert.deepEqual(computeScaledDimensions(400, 300, 800), {
    width: 400,
    height: 300,
  });

  assert.equal(canEmitVideoFrame(1000, 1500, 1000), false);
  assert.equal(canEmitVideoFrame(1000, 2000, 1000), true);
});

test('CodingEngine manages project files, path sanitization, and web sandbox bundling', () => {
  assert.equal(sanitizeProjectPath('../../etc/passwd'), 'etc/passwd');
  assert.equal(inferLanguageFromPath('server/routes.py'), 'python');
  assert.equal(inferLanguageFromPath('schema.sql'), 'sql');

  const ce = new CodingEngine();
  assert.equal(ce.getState().files.length, 3);

  ce.addFile('utils.js');
  assert.equal(ce.getState().activeFilePath, 'utils.js');
  ce.updateFileContent('utils.js', 'console.log("ok");');
  assert.equal(ce.getState().diagnostics.length, 0);

  const doc = buildWebPreviewDocument(ce.getState().files);
  assert.ok(
    doc &&
      doc.includes('<style>') &&
      doc.includes('new Function') &&
      doc.includes('console.log'),
  );

  ce.deleteFile('utils.js');
  assert.equal(ce.getState().files.some((f) => f.path === 'utils.js'), false);
});

