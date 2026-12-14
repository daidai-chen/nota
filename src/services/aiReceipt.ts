import type { Category } from '../types/ledger';
import {
  buildReceiptPrompt,
  parseReceiptResponse,
  type ParsedReceiptResult,
} from '../core/receiptParser';
import { compressReceiptImage } from './imageCompress';

export const RECEIPT_AI_ENDPOINT =
  'https://jyjrmfcwjsigqvlfhqhh.supabase.co/functions/v1/nota-receipt-ai';

export const RECEIPT_AI_MODEL = 'glm-4.6v-flash';

const RECOGNIZE_TIMEOUT_MS = 25_000;

function extractMessageContent(data: unknown): string {
  if (!data || typeof data !== 'object') return '';
  const choices = (data as { choices?: unknown }).choices;
  if (!Array.isArray(choices) || choices.length === 0) return '';

  const first = choices[0] as {
    message?: { content?: unknown };
  };
  const content = first?.message?.content;

  if (typeof content === 'string') {
    return content;
  }

  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === 'string') return part;
        if (
          part &&
          typeof part === 'object' &&
          typeof (part as { text?: unknown }).text === 'string'
        ) {
          return (part as { text: string }).text;
        }
        return '';
      })
      .join('\n');
  }

  return '';
}

async function extractHttpErrorDetail(res: Response): Promise<string> {
  try {
    const text = await res.text();
    if (!text) return '';
    const parsed = JSON.parse(text) as {
      error?: { message?: unknown };
      message?: unknown;
    };
    const msg =
      typeof parsed?.error?.message === 'string'
        ? parsed.error.message
        : typeof parsed?.message === 'string'
          ? parsed.message
          : '';
    return msg.trim().slice(0, 80);
  } catch {
    return '';
  }
}

function mapHttpStatusToError(status: number, detail: string): Error {
  if (status === 429) {
    return new Error('识别请求过于频繁，请稍后再试');
  }
  if (status === 400) {
    return new Error(
      detail ? `图片解析异常：${detail}` : '无法解析该图片，请更换清晰的账单截图',
    );
  }
  if (status === 401 || status === 403 || status === 404 || status >= 500) {
    return new Error('识图服务暂时繁忙，请稍后再试');
  }
  return new Error(
    detail ? `识别失败（${status}）：${detail}` : `识别失败（HTTP ${status}）`,
  );
}

function isAbortError(err: unknown): boolean {
  return (
    (err instanceof DOMException && err.name === 'AbortError') ||
    (err instanceof Error && err.name === 'AbortError')
  );
}

export interface RecognizeReceiptParams {
  file: File;
  categories: Category[];
  todayStr: string;
  signal?: AbortSignal;
}

/**
 * Compress a receipt screenshot/photo client-side, POST it silently to Nota's
 * Supabase relay function, and return a validated single-transaction draft.
 */
export async function recognizeReceiptImage({
  file,
  categories,
  todayStr,
  signal,
}: RecognizeReceiptParams): Promise<ParsedReceiptResult> {
  const compressed = await compressReceiptImage(file);
  const controller = new AbortController();
  let timedOut = false;

  const onExternalAbort = () => {
    controller.abort();
  };

  if (signal) {
    if (signal.aborted) {
      compressed.revokePreview();
      throw new DOMException('Aborted', 'AbortError');
    }
    signal.addEventListener('abort', onExternalAbort, { once: true });
  }

  const timer = globalThis.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, RECOGNIZE_TIMEOUT_MS);

  try {
    const prompt = buildReceiptPrompt(categories, todayStr);
    const res = await fetch(RECEIPT_AI_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: RECEIPT_AI_MODEL,
        temperature: 0.1,
        max_tokens: 512,
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', text: prompt },
              {
                type: 'image_url',
                image_url: {
                  url: compressed.dataUrl,
                },
              },
            ],
          },
        ],
      }),
      signal: controller.signal,
    });

    if (!res.ok) {
      const detail = await extractHttpErrorDetail(res);
      throw mapHttpStatusToError(res.status, detail);
    }

    const responseData: unknown = await res.json();
    const rawText = extractMessageContent(responseData);
    if (!rawText.trim()) {
      throw new Error('未识别到有效账单内容，请重试');
    }

    return parseReceiptResponse(rawText, categories, todayStr);
  } catch (err) {
    if (signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    if (timedOut || isAbortError(err)) {
      throw new Error('识别超时，请检查网络连接或稍后重试');
    }
    if (err instanceof TypeError) {
      throw new Error('网络连接失败，请检查网络后重试');
    }
    throw err;
  } finally {
    globalThis.clearTimeout(timer);
    if (signal) {
      signal.removeEventListener('abort', onExternalAbort);
    }
    compressed.revokePreview();
  }
}
