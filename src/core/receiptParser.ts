import type { Category, TransactionType } from '../types/ledger';
import { isValidDateString, roundMoney } from './budget';

export interface ParsedReceiptResult {
  type: TransactionType;
  amount: number;
  date: string;
  categoryId: string;
  categoryName: string;
  note: string;
}

const MAX_NOTE_CHARS = 24;

/**
 * Build a concise, structured Chinese receipt recognition prompt dynamically
 * injected with the user's current local expense and income categories.
 */
export function buildReceiptPrompt(
  categories: Category[],
  todayStr: string,
): string {
  const expenseNames = categories
    .filter((c) => c.type === 'expense')
    .map((c) => c.name.trim())
    .filter(Boolean);
  const incomeNames = categories
    .filter((c) => c.type === 'income')
    .map((c) => c.name.trim())
    .filter(Boolean);

  const expenseList = expenseNames.length > 0 ? expenseNames.join('、') : '其他';
  const incomeList = incomeNames.length > 0 ? incomeNames.join('、') : '其他收入';

  return [
    '你是一个精准的中文消费账单与小票识别助手。请从图片中提取单笔账单信息，且仅返回单个纯 JSON 对象，不要包含 Markdown 代码块、注释或任何额外说明文字。',
    '',
    'JSON 字段结构（必须严格遵守）：',
    '{ "type": "expense" | "income", "amount": number, "date": "YYYY-MM-DD", "categoryName": string, "note": string }',
    '',
    `当前日期参考：${todayStr}`,
    `可选支出分类：[${expenseList}]`,
    `可选收入分类：[${incomeList}]`,
    '',
    '识别规则：',
    '1. 兼容微信支付、支付宝付款成功页/账单详情页、美团/饿了么等外卖订单截图及纸质购物小票。',
    '2. type：常规消费、付款、扣款填 "expense"；仅在明确为收款、退款到账、工资发放、转入或收到红包时填 "income"。',
    '3. amount：必须提取最终实付金额（忽略商品原价、优惠前总额、满减金额、配送费分项或账户余额），返回正数数字（最多两位小数）。若图片中确实找不到有效金额，请填 0。',
    '4. date：按 "YYYY-MM-DD" 提取交易日期；若图中无法确认完整日期，则填入当前日期参考。',
    '5. categoryName：必须从对应收支类型的可选分类列表中选择最贴切的一项，原样输出分类名。',
    '6. note：提取精炼的商户名或核心商品简称，去掉订单号、交易单号、支付方式等冗余信息，控制在 16 字以内。',
  ].join('\n');
}

/**
 * Strip optional Markdown code fences and extract the first complete top-level
 * JSON object substring while respecting JSON string literals and escapes.
 */
function extractFirstJsonObject(rawText: string): string | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;

  // Prefer fenced ```json ... ``` or ``` ... ``` block content when present
  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenceMatch ? fenceMatch[1].trim() : trimmed;

  const start = candidate.indexOf('{');
  if (start === -1) return null;

  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = start; i < candidate.length; i++) {
    const ch = candidate[i];

    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      depth += 1;
    } else if (ch === '}') {
      depth -= 1;
      if (depth === 0) {
        return candidate.slice(start, i + 1);
      }
    }
  }

  return null;
}

/**
 * Normalize numeric or currency-formatted string amounts (e.g. "¥28.50", "-28.50",
 * "RMB 1,280.5元") into a positive 2-decimal number via roundMoney.
 */
function parseNormalizedAmount(raw: unknown): number | null {
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) return null;
    const positive = roundMoney(Math.abs(raw));
    return positive > 0 ? positive : null;
  }

  if (typeof raw === 'string') {
    const cleaned = raw
      .trim()
      .replace(/,/g, '')
      .replace(/^(?:rmb|cny|usd|hkd|¥|￥|\$)\s*/i, '')
      .replace(/(?:元|块|rmb|cny)$/i, '')
      .trim();

    if (!cleaned) return null;

    // Allow optional leading +/- sign, then digits with optional decimal part
    const directMatch = cleaned.match(/^[+-]?(\d+(?:\.\d+)?)$/);
    const fallbackMatch =
      directMatch ?? cleaned.match(/[+-]?(\d+(?:\.\d+)?)/);
    if (!fallbackMatch) return null;

    const num = Number(fallbackMatch[1]);
    if (!Number.isFinite(num)) return null;

    const positive = roundMoney(Math.abs(num));
    return positive > 0 ? positive : null;
  }

  return null;
}

/**
 * Validate YYYY-MM-DD date string (also accepting leading YYYY-MM-DD in timestamps);
 * falls back safely to todayStr when missing or invalid.
 */
function normalizeDate(raw: unknown, todayStr: string): string {
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    const match = trimmed.match(/^(\d{4}-\d{2}-\d{2})(?:$|[T\s])/);
    if (match && isValidDateString(match[1])) {
      return match[1];
    }
  }
  return todayStr;
}

/**
 * Match a recognized category name against local categories of the given type:
 * 1. Exact match (trimmed, case-insensitive)
 * 2. Fuzzy containment match (either direction, preferring longest category name)
 * 3. Fallback to "其他" / "其他收入" (or name containing "其他"), then first category of type
 */
function matchCategory(
  rawCategoryName: unknown,
  type: TransactionType,
  categories: Category[],
): Category | null {
  const pool = categories.filter((c) => c.type === type);
  const candidates = pool.length > 0 ? pool : categories;
  if (candidates.length === 0) return null;

  const query =
    typeof rawCategoryName === 'string'
      ? rawCategoryName.trim().toLowerCase()
      : '';

  if (query) {
    // 1. Exact match
    const exact = candidates.find(
      (c) => c.name.trim().toLowerCase() === query,
    );
    if (exact) return exact;

    // 2. Fuzzy containment match (prefer the most specific / longest matching name)
    let bestFuzzy: Category | null = null;
    let bestScore = -1;
    for (const cat of candidates) {
      const catName = cat.name.trim().toLowerCase();
      if (!catName) continue;
      if (catName.includes(query) || query.includes(catName)) {
        const score = Math.min(catName.length, query.length);
        if (score > bestScore) {
          bestScore = score;
          bestFuzzy = cat;
        }
      }
    }
    if (bestFuzzy) return bestFuzzy;
  }

  // 3. Fallback to "其他" / "其他收入" or first category of the target type
  const preferredFallbackName = type === 'income' ? '其他收入' : '其他';
  const exactOther = candidates.find(
    (c) => c.name.trim() === preferredFallbackName,
  );
  if (exactOther) return exactOther;

  const anyOther = candidates.find((c) => c.name.trim().includes('其他'));
  if (anyOther) return anyOther;

  return candidates[0];
}

/**
 * Trim note, normalize whitespace, and truncate safely by Unicode code points to <= 24 chars.
 */
function normalizeNote(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const collapsed = raw.replace(/\s+/g, ' ').trim();
  if (!collapsed) return '';
  const chars = Array.from(collapsed);
  if (chars.length <= MAX_NOTE_CHARS) return collapsed;
  return chars.slice(0, MAX_NOTE_CHARS).join('').trim();
}

/**
 * Parse and validate a vision model's raw response into a safe, prefill-ready
 * single transaction draft.
 */
export function parseReceiptResponse(
  rawText: string,
  categories: Category[],
  todayStr: string,
): ParsedReceiptResult {
  const jsonText = extractFirstJsonObject(rawText);
  if (!jsonText) {
    throw new Error('未能从识别结果中提取有效账单信息，请重试');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error('识别结果格式异常，请重试');
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('识别结果格式异常，请重试');
  }

  const obj = parsed as Record<string, unknown>;

  const rawType =
    typeof obj.type === 'string' ? obj.type.trim().toLowerCase() : '';
  const type: TransactionType = rawType === 'income' ? 'income' : 'expense';

  const amount = parseNormalizedAmount(obj.amount);
  if (amount === null || amount <= 0) {
    throw new Error('未在图片中识别到有效金额');
  }

  const date = normalizeDate(obj.date, todayStr);
  const matchedCat = matchCategory(obj.categoryName, type, categories);
  if (!matchedCat) {
    throw new Error('当前没有可用分类，请先添加分类');
  }

  const note = normalizeNote(obj.note);

  return {
    type,
    amount,
    date,
    categoryId: matchedCat.id,
    categoryName: matchedCat.name,
    note,
  };
}
