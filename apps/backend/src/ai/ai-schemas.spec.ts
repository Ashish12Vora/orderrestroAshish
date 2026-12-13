import { aiChatSchema, aiExecuteActionSchema } from '@nodedr-restaurant/types';

describe('aiChatSchema', () => {
  it('accepts a normal chat payload', () => {
    const r = aiChatSchema.safeParse({
      messages: [{ role: 'user', content: 'How did we do today?' }],
      model: 'gpt-4o-mini',
    });
    expect(r.success).toBe(true);
  });

  it('rejects an oversized message list', () => {
    const messages = Array.from({ length: 101 }, () => ({
      role: 'user' as const,
      content: 'hi',
    }));
    expect(aiChatSchema.safeParse({ messages }).success).toBe(false);
  });

  it('rejects an invalid role', () => {
    expect(
      aiChatSchema.safeParse({ messages: [{ role: 'root', content: 'hi' }] })
        .success,
    ).toBe(false);
  });

  it('rejects an oversized image payload', () => {
    const r = aiChatSchema.safeParse({
      messages: [
        {
          role: 'user',
          content: 'what is this?',
          image: { mimeType: 'image/png', data: 'x'.repeat(8_000_001) },
        },
      ],
    });
    expect(r.success).toBe(false);
  });
});

describe('aiExecuteActionSchema', () => {
  it('accepts a normal action payload', () => {
    const r = aiExecuteActionSchema.safeParse({
      branchId: 'b1',
      actionPayload: {
        toolName: 'create_menu_item',
        items: [{ name: 'Paneer Tikka', price: 250, isVeg: true }],
      },
    });
    expect(r.success).toBe(true);
  });

  it('rejects more than 20 pipeline actions', () => {
    const actions = Array.from({ length: 21 }, () => ({
      toolName: 'run_report',
    }));
    expect(
      aiExecuteActionSchema.safeParse({ actionPayload: { actions } }).success,
    ).toBe(false);
  });

  it('rejects oversized item lists', () => {
    const items = Array.from({ length: 101 }, () => ({ name: 'x' }));
    expect(
      aiExecuteActionSchema.safeParse({ actionPayload: { items } }).success,
    ).toBe(false);
  });
});
