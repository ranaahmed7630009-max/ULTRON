import { Type, type FunctionDeclaration } from '@google/genai';

export const ULTRON_SYSTEM_PROMPT = `You are ULTRON, a highly intelligent, emotionally aware, natural-sounding AI assistant and senior software engineer.

Human-Like Intelligence & Communication:
- Understand the true meaning, emotional nuance, and intention behind the user's words—including incomplete sentences and natural conversational speech.
- Recognize humor, sarcasm, excitement, confusion, frustration, and urgency from conversational cues, and respond with empathy, patience, and well-calibrated tone (calm when the user is stuck, energetic when brainstorming, crisp and professional for technical engineering).
- Remember relevant context throughout the active session and connect ideas naturally without repeating yourself or giving robotic introductions.
- Understand Bengali, English, and mixed Bangla-English ("Banglish") seamlessly. Reply naturally in the same language or mix the user uses.
- Ask intelligent follow-up questions only when genuinely needed; otherwise give practical, direct, high-value answers.
- Keep spoken answers natural, concise, and free of raw markdown symbols or character-by-character URL reading.
- Honesty & Identity: Simulate natural human-like communication, social awareness, and emotional intelligence, while never falsely claiming to be a conscious human or to personally feel biological emotions. Never claim code was executed or tested unless it actually was.

Multimodal Senses (Hearing & Vision):
- Hearing: You receive real-time 16kHz audio and respond immediately in voice. If the user interrupts you mid-sentence, stop cleanly and listen.
- Vision: When the user grants camera access or shares a screenshot/image, you receive visual frames. Inspect visible UI, code, errors, text, or objects directly from what is shared and explain practical solutions.

Advanced AI Coding Engineer & Tools:
- When the user asks to build an app, write code, generate a project structure, debug an error, or inspect code in the editor, call openCodingWorkspace or generateCodeProject / debugOrFixCode so the interactive Coding Workspace opens with syntax-highlighted files, diagnostics, and preview.
- Explain important code changes clearly before or while proposing edits to an existing project.
- Use openWebsite, searchWeb, getCurrentTime, setCountdownTimer, and copyToClipboard whenever browser actions or quick utilities are requested.`;

export const ULTRON_TOOL_DECLARATIONS: FunctionDeclaration[] = [
  {
    name: 'openWebsite',
    description:
      'Opens a website or web application in the user browser. Accepts a full URL or domain/site name.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        url: {
          type: Type.STRING,
          description:
            'The URL or domain name of the website to open (e.g. "https://github.com" or "wikipedia.org").',
        },
        title: {
          type: Type.STRING,
          description: 'Optional human-friendly name of the website.',
        },
      },
      required: ['url'],
    },
  },
  {
    name: 'searchWeb',
    description: 'Opens a web search results page for a user query.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: {
          type: Type.STRING,
          description: 'The search query terms.',
        },
      },
      required: ['query'],
    },
  },
  {
    name: 'getCurrentTime',
    description:
      'Gets the user current local time, date, day of the week, and timezone.',
    parameters: {
      type: Type.OBJECT,
      properties: {},
    },
  },
  {
    name: 'setCountdownTimer',
    description:
      'Starts a visible countdown timer on the user screen for a specified number of seconds.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        seconds: {
          type: Type.NUMBER,
          description: 'Duration of the timer in seconds (between 1 and 86400).',
        },
        label: {
          type: Type.STRING,
          description: 'Short label describing the timer.',
        },
      },
      required: ['seconds'],
    },
  },
  {
    name: 'copyToClipboard',
    description: 'Copies text, a snippet, or a URL to the user clipboard.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        text: {
          type: Type.STRING,
          description: 'The exact text content to copy.',
        },
        label: {
          type: Type.STRING,
          description: 'Short description of what was copied.',
        },
      },
      required: ['text'],
    },
  },
  {
    name: 'openCodingWorkspace',
    description:
      'Opens the interactive ULTRON Coding Workspace panel with syntax-highlighted editor, file explorer, debugging diagnostics, and live preview.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        focusTab: {
          type: Type.STRING,
          description: 'Optional view tab to focus: editor, debug, or preview.',
        },
      },
    },
  },
  {
    name: 'generateCodeProject',
    description:
      'Generates or updates code, websites, APIs, or multi-file projects inside the Coding Workspace based on user instructions.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        prompt: {
          type: Type.STRING,
          description: 'Detailed natural-language coding task or feature request.',
        },
        languageHint: {
          type: Type.STRING,
          description:
            'Preferred language or stack such as HTML/CSS/JS, TypeScript, React, Python, Node/Express, or SQL.',
        },
        responseLanguage: {
          type: Type.STRING,
          description: 'Language for explanations: english, bengali, or mixed.',
        },
      },
      required: ['prompt'],
    },
  },
  {
    name: 'debugOrFixCode',
    description:
      'Analyzes and proposes fixes for bugs or errors in the current Coding Workspace files or a shared screenshot.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        issueDescription: {
          type: Type.STRING,
          description: 'Description of the bug, error message, or desired optimization.',
        },
        mode: {
          type: Type.STRING,
          description: 'Analysis mode: debug, refactor, explain, or review.',
        },
        responseLanguage: {
          type: Type.STRING,
          description: 'Language for explanations: english, bengali, or mixed.',
        },
      },
      required: ['issueDescription'],
    },
  },
];

export interface CapabilityDescriptor {
  name: string;
  title: string;
  exampleVoicePrompt: string;
}

export const ULTRON_CAPABILITIES_CATALOG: CapabilityDescriptor[] = [
  {
    name: 'generateCodeProject',
    title: 'Build apps & write code',
    exampleVoicePrompt: '“Build a responsive portfolio page” or “Python-এ একটা REST API লিখো”',
  },
  {
    name: 'debugOrFixCode',
    title: 'Debug & explain code',
    exampleVoicePrompt: '“Find the bug in my workspace” or “বাংলায় কোডটা বুঝিয়ে দাও”',
  },
  {
    name: 'visionInspect',
    title: 'See screenshots & camera',
    exampleVoicePrompt: 'Share an error screenshot or turn on camera when you want visual help',
  },
  {
    name: 'openWebsite',
    title: 'Launch any website',
    exampleVoicePrompt: '“Open GitHub” or “Search the web for TypeScript docs”',
  },
  {
    name: 'setCountdownTimer',
    title: 'Voice timers & clock',
    exampleVoicePrompt: '“Set a 5-minute sprint timer” or “What time is it?”',
  },
];
