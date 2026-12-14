import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_CATEGORIES, type Category } from '../types/ledger';
import { buildReceiptPrompt, parseReceiptResponse } from './receiptParser';
import {
  RECEIPT_AI_ENDPOINT,
  RECEIPT_AI_MODEL,
  recognizeReceiptImage,
} from '../services/aiReceipt';
import * as imageCompress from '../services/imageCompress';

const TODAY = '2026-12-14';

describe('buildReceiptPrompt', () => {
  it('injects local expense & income category names and reference date', () => {
    const customCategories: Category[] = [
      { id: 'c1', name: '早茶', type: 'expense', icon: '🥟' },
      { id: 'c2', name: '其他', type: 'expense', icon: '📦' },
      { id: 'c3', name: '稿费', type: 'income', icon: '✍️' },
      { id: 'c4', name: '其他收入', type: 'income', icon: '🪙' },
    ];

    const prompt = buildReceiptPrompt(customCategories, TODAY);
    expect(prompt).toContain(TODAY);
    expect(prompt).toContain('早茶、其他');
    expect(prompt).toContain('稿费、其他收入');
    expect(prompt).toContain('"type": "expense" | "income"');
    expect(prompt).toContain('最终实付金额');
    expect(prompt).toContain('微信支付');
    expect(prompt).toContain('支付宝');
  });
});

describe('parseReceiptResponse', () => {
  it('parses a standard pure JSON expense receipt', () => {
    const raw = JSON.stringify({
      type: 'expense',
      amount: 36.8,
      date: '2026-12-12',
      categoryName: '餐饮',
      note: '  麦当劳午餐  ',
    });

    const res = parseReceiptResponse(raw, DEFAULT_CATEGORIES, TODAY);
    expect(res).toEqual({
      type: 'expense',
      amount: 36.8,
      date: '2026-12-12',
      categoryId: 'cat_exp_food',
      categoryName: '餐饮',
      note: '麦当劳午餐',
    });
  });

  it('strips Markdown code fences and surrounding prose while preserving string braces', () => {
    const raw = [
      '好的，已为您识别账单内容如下：',
      '```json',
      '{',
      '  "type": "expense",',
      '  "amount": 18.5,',
      '  "date": "2026-12-13",',
      '  "categoryName": "奶茶咖啡",',
      '  "note": "瑞幸咖啡{冰美式}"',
      '}',
      '```',
      '请核对后保存。',
    ].join('\n');

    const res = parseReceiptResponse(raw, DEFAULT_CATEGORIES, TODAY);
    expect(res).toEqual({
      type: 'expense',
      amount: 18.5,
      date: '2026-12-13',
      categoryId: 'cat_exp_drink',
      categoryName: '奶茶咖啡',
      note: '瑞幸咖啡{冰美式}',
    });
  });

  it('normalizes string amounts with currency symbols, negative signs, and thousand separators', () => {
    const cases: Array<{ rawAmount: string; expected: number }> = [
      { rawAmount: '¥28.50', expected: 28.5 },
      { rawAmount: '-28.50', expected: 28.5 },
      { rawAmount: '￥1,280.56元', expected: 1280.56 },
      { rawAmount: 'RMB 19.999', expected: 20 },
      { rawAmount: '+42.10', expected: 42.1 },
    ];

    for (const { rawAmount, expected } of cases) {
      const res = parseReceiptResponse(
        JSON.stringify({
          type: 'expense',
          amount: rawAmount,
          date: TODAY,
          categoryName: '购物',
          note: '测试商户',
        }),
        DEFAULT_CATEGORIES,
        TODAY,
      );
      expect(res.amount).toBe(expected);
    }
  });

  it('throws a clear Chinese error when amount is missing, invalid, or <= 0', () => {
    const invalidPayloads = [
      { type: 'expense', amount: 0, date: TODAY, categoryName: '餐饮', note: '' },
      { type: 'expense', amount: '¥0.00', date: TODAY, categoryName: '餐饮', note: '' },
      { type: 'expense', amount: '', date: TODAY, categoryName: '餐饮', note: '' },
      { type: 'expense', date: TODAY, categoryName: '餐饮', note: '' },
    ];

    for (const payload of invalidPayloads) {
      expect(() =>
        parseReceiptResponse(JSON.stringify(payload), DEFAULT_CATEGORIES, TODAY),
      ).toThrow('未在图片中识别到有效金额');
    }
  });

  it('falls back invalid or missing dates to todayStr and extracts date from timestamps', () => {
    const invalidDates = ['2026-02-30', '2026/12/14', '昨天', '', undefined];
    for (const badDate of invalidDates) {
      const res = parseReceiptResponse(
        JSON.stringify({
          type: 'expense',
          amount: 12,
          date: badDate,
          categoryName: '交通',
          note: '地铁',
        }),
        DEFAULT_CATEGORIES,
        TODAY,
      );
      expect(res.date).toBe(TODAY);
    }

    const withTime = parseReceiptResponse(
      JSON.stringify({
        type: 'expense',
        amount: 12,
        date: '2026-12-10 18:24:09',
        categoryName: '交通',
        note: '地铁',
      }),
      DEFAULT_CATEGORIES,
      TODAY,
    );
    expect(withTime.date).toBe('2026-12-10');
  });

  it('matches categories via exact match, fuzzy containment, and falls back to 其他 / 其他收入', () => {
    // Fuzzy containment (query is substring of category name)
    const coffee = parseReceiptResponse(
      JSON.stringify({
        type: 'expense',
        amount: 22,
        date: TODAY,
        categoryName: '咖啡',
        note: '星巴克',
      }),
      DEFAULT_CATEGORIES,
      TODAY,
    );
    expect(coffee.categoryId).toBe('cat_exp_drink');

    // Fuzzy containment (category name is substring of query)
    const dining = parseReceiptResponse(
      JSON.stringify({
        type: 'expense',
        amount: 58,
        date: TODAY,
        categoryName: '餐饮美食',
        note: '海底捞',
      }),
      DEFAULT_CATEGORIES,
      TODAY,
    );
    expect(dining.categoryId).toBe('cat_exp_food');

    // Income fuzzy match
    const refund = parseReceiptResponse(
      JSON.stringify({
        type: 'income',
        amount: 88,
        date: TODAY,
        categoryName: '退款',
        note: '淘宝退款',
      }),
      DEFAULT_CATEGORIES,
      TODAY,
    );
    expect(refund.type).toBe('income');
    expect(refund.categoryId).toBe('cat_inc_refund');

    // Unknown expense category -> fallback to 其他
    const unknownExpense = parseReceiptResponse(
      JSON.stringify({
        type: 'expense',
        amount: 99,
        date: TODAY,
        categoryName: '完全不存在的分类',
        note: '未知消费',
      }),
      DEFAULT_CATEGORIES,
      TODAY,
    );
    expect(unknownExpense.categoryId).toBe('cat_exp_other');

    // Unknown income category -> fallback to 其他收入
    const unknownIncome = parseReceiptResponse(
      JSON.stringify({
        type: 'income',
        amount: 120,
        date: TODAY,
        categoryName: '神秘收入',
        note: '其他入账',
      }),
      DEFAULT_CATEGORIES,
      TODAY,
    );
    expect(unknownIncome.categoryId).toBe('cat_inc_other');

    // Without 其他 category -> fallback to first category of that type
    const minimalCats: Category[] = [
      { id: 'exp_first', name: '吃喝', type: 'expense', icon: '🍴' },
      { id: 'exp_second', name: '出行', type: 'expense', icon: '🚄' },
    ];
    const firstFallback = parseReceiptResponse(
      JSON.stringify({
        type: 'expense',
        amount: 15,
        date: TODAY,
        categoryName: '未知',
        note: '',
      }),
      minimalCats,
      TODAY,
    );
    expect(firstFallback.categoryId).toBe('exp_first');
  });

  it('trims and truncates overly long notes to at most 24 characters', () => {
    const longNote = '   盒马鲜生超市生鲜水果牛奶面包鸡蛋订单超长备注文本超过二十四个字   ';
    const res = parseReceiptResponse(
      JSON.stringify({
        type: 'expense',
        amount: 66.6,
        date: TODAY,
        categoryName: '食材采购',
        note: longNote,
      }),
      DEFAULT_CATEGORIES,
      TODAY,
    );
    expect(Array.from(res.note).length).toBeLessThanOrEqual(24);
    expect(res.note).toBe('盒马鲜生超市生鲜水果牛奶面包鸡蛋订单超长备注文本');
  });
});

describe('recognizeReceiptImage fixed relay endpoint', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('POSTs directly to fixed Supabase relay without Authorization header or /chat/completions and parses bill', async () => {
    expect(RECEIPT_AI_ENDPOINT).toBe(
      'https://jyjrmfcwjsigqvlfhqhh.supabase.co/functions/v1/nota-receipt-ai',
    );
    expect(RECEIPT_AI_ENDPOINT.endsWith('/')).toBe(false);

    const revokePreview = vi.fn();
    vi.spyOn(imageCompress, 'compressReceiptImage').mockResolvedValue({
      dataUrl: 'data:image/jpeg;base64,ZmFrZQ==',
      previewUrl: 'blob:mock-preview',
      width: 600,
      height: 800,
      revokePreview,
    });

    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  type: 'expense',
                  amount: 25.5,
                  date: '2026-12-13',
                  categoryName: '奶茶咖啡',
                  note: '霸王茶姬',
                }),
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const fakeFile = new File(['mock'], 'receipt.jpg', { type: 'image/jpeg' });
    const parsed = await recognizeReceiptImage({
      file: fakeFile,
      categories: DEFAULT_CATEGORIES,
      todayStr: TODAY,
    });

    expect(parsed).toEqual({
      type: 'expense',
      amount: 25.5,
      date: '2026-12-13',
      categoryId: 'cat_exp_drink',
      categoryName: '奶茶咖啡',
      note: '霸王茶姬',
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(RECEIPT_AI_ENDPOINT);
    expect(url).not.toContain('/chat/completions');
    expect(init.method).toBe('POST');

    const headers = init.headers as Record<string, string>;
    expect(headers['Content-Type']).toBe('application/json');
    expect('Authorization' in headers).toBe(false);

    const reqBody = JSON.parse(String(init.body)) as {
      model: string;
      messages: Array<{ content: unknown }>;
    };
    expect(reqBody.model).toBe(RECEIPT_AI_MODEL);
    expect(revokePreview).toHaveBeenCalledTimes(1);
  });

  it('maps HTTP errors to friendly Chinese messages and still revokes preview URL', async () => {
    const revokePreview = vi.fn();
    vi.spyOn(imageCompress, 'compressReceiptImage').mockResolvedValue({
      dataUrl: 'data:image/jpeg;base64,ZmFrZQ==',
      previewUrl: 'blob:mock-preview',
      width: 600,
      height: 800,
      revokePreview,
    });

    globalThis.fetch = vi
      .fn()
      .mockResolvedValue(
        new Response(JSON.stringify({ message: 'rate limited' }), {
          status: 429,
        }),
      ) as unknown as typeof fetch;

    const fakeFile = new File(['mock'], 'receipt.jpg', { type: 'image/jpeg' });
    await expect(
      recognizeReceiptImage({
        file: fakeFile,
        categories: DEFAULT_CATEGORIES,
        todayStr: TODAY,
      }),
    ).rejects.toThrow('识别请求过于频繁，请稍后再试');

    expect(revokePreview).toHaveBeenCalledTimes(1);
  });
});
