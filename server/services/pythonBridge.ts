import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { StructuredDataset } from '../../shared/types.js';

export interface PythonStatus {
  available: boolean;
  pythonVersion?: string;
  libraries: Record<string, string | null>;
  reason?: string;
}

export interface PythonNlpResult {
  ok: boolean;
  engine: string;
  processingMs: number;
  sentiment: {
    label: 'Positive' | 'Neutral' | 'Negative';
    compound: number;
    positivePct: number;
    neutralPct: number;
    negativePct: number;
    highlights: Array<{ text: string; compound: number; tone: string }>;
  };
  keywords: Array<{ term: string; score: number }>;
  entities: {
    emails: string[];
    currencies: string[];
    percentages: string[];
    dates: string[];
    entities: string[];
    categories: string[];
  };
  numericStats: Array<{
    column: string;
    count: number;
    mean: number;
    median: number;
    min: number;
    max: number;
    std: number;
  }>;
  stats: {
    wordCount: number;
    uniqueWords: number;
    lexicalRichnessPct: number;
    segmentCount: number;
    rowCount: number;
  };
  summaryBullets: string[];
}

export interface PythonGeneratedImageResult {
  ok: boolean;
  filename: string;
  mimeType: string;
  width: number;
  height: number;
  byteSize: number;
  dataBase64: string;
  engine: string;
  processingMs: number;
  nlp: PythonNlpResult;
}

function getScriptPath(): string {
  return path.resolve(process.cwd(), 'python', 'pixie_python_studio.py');
}

function runPythonAction<T>(
  action: 'status' | 'nlp' | 'generate-image',
  payload?: Record<string, unknown>,
  timeoutMs = 30_000,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const scriptPath = getScriptPath();
    if (!fs.existsSync(scriptPath)) {
      reject(new Error('Python studio script not found at python/pixie_python_studio.py'));
      return;
    }

    const pythonBin = process.env.PYTHON_BIN || 'python';
    const child = spawn(pythonBin, [scriptPath, action], {
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });

    const stdoutChunks: Buffer[] = [];
    const stderrChunks: Buffer[] = [];
    let settled = false;

    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        child.kill();
        reject(new Error(`Python ${action} timed out after ${timeoutMs}ms`));
      }
    }, timeoutMs);

    child.stdout.on('data', (chunk: Buffer) => stdoutChunks.push(chunk));
    child.stderr.on('data', (chunk: Buffer) => stderrChunks.push(chunk));

    child.on('error', (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(err);
    });

    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);

      const out = Buffer.concat(stdoutChunks).toString('utf8').trim();
      const err = Buffer.concat(stderrChunks).toString('utf8').trim();
      if (code !== 0) {
        reject(new Error(err || out || `Python exited with code ${code}`));
        return;
      }
      try {
        resolve(JSON.parse(out) as T);
      } catch {
        reject(new Error(`Invalid JSON from Python: ${out.slice(0, 240)}`));
      }
    });

    if (payload) {
      child.stdin.write(JSON.stringify(payload));
    }
    child.stdin.end();
  });
}

export async function getPythonStatus(): Promise<PythonStatus> {
  const isNetlify = Boolean(
    process.env.NETLIFY || process.env.AWS_LAMBDA_FUNCTION_NAME || process.env.LAMBDA_TASK_ROOT,
  );
  if (isNetlify) {
    return {
      available: false,
      libraries: {},
      reason: 'Python runtime is unavailable inside standard Netlify Node.js functions. Run Pixie AI locally or on a Python-enabled host (Docker / Render / Railway).',
    };
  }
  try {
    const res = await runPythonAction<{ ok: boolean; pythonVersion: string; libraries: Record<string, string | null> }>('status', undefined, 10_000);
    return {
      available: Boolean(res.ok),
      pythonVersion: res.pythonVersion,
      libraries: res.libraries,
    };
  } catch (err) {
    return {
      available: false,
      libraries: {},
      reason: err instanceof Error ? err.message : 'Python executable not available',
    };
  }
}

export function runPythonNlp(dataset: StructuredDataset): Promise<PythonNlpResult> {
  return runPythonAction<PythonNlpResult>('nlp', { dataset }, 25_000);
}

export function runPythonImageGeneration(
  dataset: StructuredDataset,
  theme: 'midnight' | 'cobalt' | 'emerald' | 'sunset' = 'midnight',
): Promise<PythonGeneratedImageResult> {
  return runPythonAction<PythonGeneratedImageResult>('generate-image', { dataset, theme }, 45_000);
}
