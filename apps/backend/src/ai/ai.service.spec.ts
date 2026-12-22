import { ForbiddenException } from '@nestjs/common';
import type { SessionUser } from '@nodedr-restaurant/types';
import { AiService } from './ai.service';

const user = { restaurantId: 'r1', permissions: [] } as unknown as SessionUser;

function make(
  assertAccess = jest.fn(),
  findFirst = jest.fn().mockResolvedValue({ id: 'b-own' }),
) {
  const prisma = { branch: { findFirst } };
  const mcp = { toolDefs: jest.fn().mockReturnValue([]) };
  const svc = new AiService(
    { get: jest.fn() } as never,
    prisma as never,
    mcp as never,
    {
      assertAccess,
    } as never,
  );
  return { svc, assertAccess, findFirst };
}

describe('AiService.executeAction tenancy', () => {
  it('refuses a branch that is not in the caller restaurant', async () => {
    const { svc } = make(jest.fn().mockRejectedValue(new ForbiddenException()));
    await expect(
      svc.executeAction({
        user,
        branchId: 'other-tenant-branch',
        actionPayload: {},
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('checks access for an explicit branch', async () => {
    const { svc, assertAccess } = make();
    await svc.executeAction({ user, branchId: 'b1', actionPayload: {} });
    expect(assertAccess).toHaveBeenCalledWith('r1', 'b1');
  });

  it('without a branch, only falls back to the caller restaurant', async () => {
    const { svc, findFirst } = make();
    await svc.executeAction({ user, actionPayload: {} });
    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { restaurantId: 'r1' } }),
    );
  });

  it('rejects an oversized action list', async () => {
    const { svc } = make();
    const actions = Array.from({ length: 21 }, () => ({ toolName: 'x' }));
    await expect(
      svc.executeAction({
        user,
        branchId: 'b1',
        actionPayload: { actions } as never,
      }),
    ).rejects.toThrow(/At most/);
  });
});

describe('AiService executeAction partial pipeline', () => {
  it('reports the steps that ran before one failed', async () => {
    const ok = jest.fn().mockResolvedValue({
      content: [
        { type: 'text', text: JSON.stringify({ message: 'first done' }) },
      ],
    });
    const bad = jest.fn().mockResolvedValue({
      content: [{ type: 'text', text: 'boom' }],
      isError: true,
    });
    const svc = new AiService(
      { get: jest.fn() } as never,
      {
        branch: { findFirst: jest.fn().mockResolvedValue({ id: 'b1' }) },
      } as never,
      {
        toolDefs: jest.fn().mockReturnValue([
          { name: 'tool_ok', requiredPermission: undefined, handler: ok },
          { name: 'tool_bad', requiredPermission: undefined, handler: bad },
        ]),
      } as never,
      { assertAccess: jest.fn() } as never,
    );
    const res = await svc.executeAction({
      user,
      branchId: 'b1',
      actionPayload: {
        actions: [{ toolName: 'tool_ok' }, { toolName: 'tool_bad' }],
      } as never,
    });
    expect(res.success).toBe(false);
    expect(res.message).toContain('first done');
    expect(res.message).toContain('boom');
  });
});

describe('AiService executeAction branch scoping', () => {
  it('ignores a branchId in the parameters; the checked branch wins', async () => {
    const run = jest
      .fn()
      .mockResolvedValue({ content: [{ type: 'text', text: '{}' }] });
    const tool = {
      name: 'run_report',
      requiredPermission: undefined,
      handler: run,
    };
    const svc = new AiService(
      { get: jest.fn() } as never,
      {
        branch: { findFirst: jest.fn().mockResolvedValue({ id: 'b-own' }) },
      } as never,
      { toolDefs: jest.fn().mockReturnValue([tool]) } as never,
      { assertAccess: jest.fn() } as never,
    );
    await svc.executeAction({
      user,
      branchId: 'b-own',
      actionPayload: {
        command: 'run_report',
        parameters: { branchId: 'b-other' },
      },
    });
    expect(run).toHaveBeenCalled();
    const firstCall = run.mock.calls[0] as [
      { all: () => Record<string, unknown> },
    ];
    expect(firstCall[0].all().branchId).toBe('b-own');
  });
});

describe('AiService executeAction without a named step', () => {
  it('is a failure, not an empty success', async () => {
    const svc = new AiService(
      { get: jest.fn() } as never,
      {
        branch: { findFirst: jest.fn().mockResolvedValue({ id: 'b1' }) },
      } as never,
      { toolDefs: jest.fn().mockReturnValue([]) } as never,
      { assertAccess: jest.fn() } as never,
    );
    const res = await svc.executeAction({
      user,
      branchId: 'b1',
      actionPayload: { title: 'x' },
    });
    expect(res.success).toBe(false);
    expect(res.message).toMatch(/did not name a tool/);
  });
});

describe('AiService.executeAction tool matching', () => {
  it('renders the dashboard currency in revenue summaries', async () => {
    const handler = jest.fn().mockResolvedValue({
      content: [
        {
          type: 'text',
          text: JSON.stringify({ todayRevenue: 25, currency: 'BRL' }),
        },
      ],
    });
    const service = new AiService(
      {} as never,
      {} as never,
      {
        toolDefs: () => [{ name: 'dashboard_summary', handler }],
      } as never,
      { assertAccess: jest.fn() } as never,
    );
    const result = await service.executeAction({
      user,
      branchId: 'b1',
      actionPayload: { command: 'dashboard_summary' },
    });
    expect(result.message).toContain('R$25.00');
  });

  it('matches tool names with dashes or spaces, and never guesses staff credentials from other text', async () => {
    const run = jest
      .fn()
      .mockResolvedValue({ content: [{ type: 'text', text: '{}' }] });
    const tool = {
      name: 'create_staff_member',
      requiredPermission: undefined,
      run,
      handler: run,
    };
    const prisma = {
      branch: { findFirst: jest.fn().mockResolvedValue({ id: 'b1' }) },
    };
    const mcp = { toolDefs: jest.fn().mockReturnValue([tool]) };
    const svc = new AiService(
      { get: jest.fn() } as never,
      prisma as never,
      mcp as never,
      {
        assertAccess: jest.fn(),
      } as never,
    );
    const res = await svc.executeAction({
      user,
      branchId: 'b1',
      actionPayload: {
        command: 'create-staff member',
        title: 'note',
        items: [{ name: 'password: hunter2 pin 1234 a@b.co' }],
      },
    });
    expect((res as { message?: string }).message ?? '').not.toMatch(
      /No MCP tool found/,
    );
    expect(run).toHaveBeenCalled();
    const passed = JSON.stringify(run.mock.calls);
    expect(passed).not.toContain('hunter2');
    expect(passed).not.toContain('a@b.co');
  });
});

describe('AiService provider requests are bounded', () => {
  const fetchMock = () =>
    jest.spyOn(global, 'fetch').mockResolvedValue({
      json: () => ({
        candidates: [{ content: { parts: [{ text: 'hello' }] } }],
        choices: [{ message: { content: 'hello' } }],
      }),
    } as never);

  const service = (key: string) =>
    new AiService(
      {
        get: jest.fn((k: string) => (k === key ? 'test-key' : undefined)),
      } as never,
      {} as never,
      { toolDefs: jest.fn().mockReturnValue([]) } as never,
      { assertAccess: jest.fn() } as never,
    );

  const expectBounded = async (svc: AiService, messages: unknown[]) => {
    const spy = fetchMock();
    await svc.processChat({ user, messages } as never);
    expect(spy).toHaveBeenCalled();
    const init = spy.mock.calls[0][1] as RequestInit;
    expect(init.signal).toBeInstanceOf(AbortSignal);
    spy.mockRestore();
  };

  it('bounds the Gemini chat request', async () => {
    await expectBounded(service('GEMINI_API_KEY'), [
      { role: 'user', content: 'hi' },
    ]);
  });

  it('bounds the OpenAI chat request', async () => {
    await expectBounded(service('OPENAI_API_KEY'), [
      { role: 'user', content: 'hi' },
    ]);
  });

  it('bounds the vision request', async () => {
    await expectBounded(service('GEMINI_API_KEY'), [
      {
        role: 'user',
        content: 'read this',
        image: { mimeType: 'image/png', data: 'AAAA' },
      },
    ]);
  });
});

describe('AiService vision fallback', () => {
  const service = (key: string) =>
    new AiService(
      {
        get: jest.fn((k: string) => (k === key ? 'test-key' : undefined)),
      } as never,
      {} as never,
      { toolDefs: jest.fn().mockReturnValue([]) } as never,
      { assertAccess: jest.fn() } as never,
    );
  const imageMessage = [
    {
      role: 'user',
      content: 'read this',
      image: { mimeType: 'image/png', data: 'AAAA' },
    },
  ];

  it('analyzes the image through OpenAI when only OpenAI is configured', async () => {
    const spy = jest.spyOn(global, 'fetch').mockResolvedValue({
      json: () => ({
        choices: [{ message: { content: 'Invoice: 3 items' } }],
      }),
    } as never);
    const res = await service('OPENAI_API_KEY').processChat({
      user,
      messages: imageMessage,
    } as never);
    expect(res.text).toContain('Invoice: 3 items');
    const call = spy.mock.calls[0] as [string, RequestInit];
    expect(call[0]).toContain('api.openai.com');
    const body = call[1].body as string;
    expect(body).toContain('image_url');
    expect(body).toContain('data:image/png;base64,AAAA');
    spy.mockRestore();
  });

  it('does not claim an analysis when the vision call fails', async () => {
    const spy = jest
      .spyOn(global, 'fetch')
      .mockRejectedValue(new Error('provider down'));
    const res = await service('GEMINI_API_KEY').processChat({
      user,
      messages: imageMessage,
    } as never);
    expect(res.text).toMatch(/could not be analyzed/i);
    expect(res).not.toHaveProperty('suggestedAction');
    spy.mockRestore();
  });
});

describe('AiService reasoning is never invented', () => {
  const svc = () =>
    new AiService(
      {
        get: jest.fn((k: string) =>
          k === 'GEMINI_API_KEY' ? 'test-key' : undefined,
        ),
      } as never,
      {} as never,
      { toolDefs: jest.fn().mockReturnValue([]) } as never,
      { assertAccess: jest.fn() } as never,
    );
  const ask = (s: AiService) =>
    s.processChat({
      user,
      messages: [{ role: 'user', content: 'hi' }],
    } as never);

  it('omits reasoning when the model returned none', async () => {
    const spy = jest.spyOn(global, 'fetch').mockResolvedValue({
      json: () => ({
        candidates: [{ content: { parts: [{ text: 'hi there' }] } }],
      }),
    } as never);
    const res = (await ask(svc())) as { reasoning?: string };
    expect(res.reasoning).toBeUndefined();
    spy.mockRestore();
  });

  it('keeps the reasoning the model actually produced', async () => {
    const spy = jest.spyOn(global, 'fetch').mockResolvedValue({
      json: () => ({
        candidates: [
          {
            content: {
              parts: [
                { text: 'checking stock', thought: true },
                { text: 'answer' },
              ],
            },
          },
        ],
      }),
    } as never);
    const res = (await ask(svc())) as { reasoning?: string };
    expect(res.reasoning).toBe('checking stock');
    spy.mockRestore();
  });
});

describe('AiService reply parsing is provider-independent', () => {
  const svc = (key: string) =>
    new AiService(
      {
        get: jest.fn((k: string) => (k === key ? 'test-key' : undefined)),
      } as never,
      {} as never,
      { toolDefs: jest.fn().mockReturnValue([]) } as never,
      { assertAccess: jest.fn() } as never,
    );
  const reply =
    'Here is the plan.\nACTION_PROPOSAL_START{"toolName":"create_staff_member","title":"Add staff"}ACTION_PROPOSAL_END';

  it.each(['GEMINI_API_KEY', 'OPENAI_API_KEY'])(
    'parses the action proposal with %s',
    async (key) => {
      const spy = jest.spyOn(global, 'fetch').mockResolvedValue({
        json: () =>
          key === 'GEMINI_API_KEY'
            ? { candidates: [{ content: { parts: [{ text: reply }] } }] }
            : { choices: [{ message: { content: reply } }] },
      } as never);
      const res = (await svc(key).processChat({
        user,
        messages: [{ role: 'user', content: 'add staff' }],
      } as never)) as { text: string; actionProposal?: unknown };
      expect(res.actionProposal).toEqual({
        toolName: 'create_staff_member',
        title: 'Add staff',
      });
      expect(res.text).not.toContain('ACTION_PROPOSAL');
      spy.mockRestore();
    },
  );

  it('parses the question card with OpenAI too', async () => {
    const spy = jest.spyOn(global, 'fetch').mockResolvedValue({
      json: () => ({
        choices: [
          {
            message: {
              content:
                'Which branch?\nASK_QUESTION_START{"question":"Which branch?"}ASK_QUESTION_END',
            },
          },
        ],
      }),
    } as never);
    const res = (await svc('OPENAI_API_KEY').processChat({
      user,
      messages: [{ role: 'user', content: 'open table' }],
    } as never)) as { questionCard?: unknown };
    expect(res.questionCard).toEqual({ question: 'Which branch?' });
    spy.mockRestore();
  });
});

describe('AiService OpenAI errors', () => {
  const svc = () =>
    new AiService(
      {
        get: jest.fn((k: string) =>
          k === 'OPENAI_API_KEY' ? 'test-key' : undefined,
        ),
      } as never,
      {} as never,
      { toolDefs: jest.fn().mockReturnValue([]) } as never,
      { assertAccess: jest.fn() } as never,
    );
  const ask = (s: AiService) =>
    s.processChat({
      user,
      messages: [{ role: 'user', content: 'hi' }],
    } as never) as Promise<{ text: string }>;

  it('reports an API error instead of an empty reply', async () => {
    const spy = jest.spyOn(global, 'fetch').mockResolvedValue({
      json: () => ({
        error: {
          code: 'invalid_api_key',
          message: 'Incorrect API key provided',
        },
      }),
    } as never);
    const res = await ask(svc());
    expect(res.text).toContain('invalid_api_key');
    expect(res.text).toContain('Incorrect API key');
    spy.mockRestore();
  });

  it('keeps the offline answer for a transport failure', async () => {
    const spy = jest
      .spyOn(global, 'fetch')
      .mockRejectedValue(new Error('offline'));
    const res = await ask(svc());
    expect(res.text).toContain('received your request');
    spy.mockRestore();
  });

  it('maps an OpenAI timeout to TIMEOUT instead of the offline answer', async () => {
    const spy = jest.spyOn(global, 'fetch').mockRejectedValue(
      Object.assign(new Error('The operation timed out'), {
        name: 'TimeoutError',
      }),
    );
    const res = (await ask(svc())) as { code?: string };
    expect(res.code).toBe('TIMEOUT');
    spy.mockRestore();
  });
});

describe('AiService error codes', () => {
  const svc = (key: string) =>
    new AiService(
      {
        get: jest.fn((k: string) => (k === key ? 'test-key' : undefined)),
      } as never,
      {} as never,
      { toolDefs: jest.fn().mockReturnValue([]) } as never,
      { assertAccess: jest.fn() } as never,
    );
  const ask = (s: AiService) =>
    s.processChat({
      user,
      messages: [{ role: 'user', content: 'hi' }],
    } as never) as Promise<{ code?: string; text: string }>;

  it('flags a missing key with NO_AI_KEY', async () => {
    expect((await ask(svc('NONE'))).code).toBe('NO_AI_KEY');
  });

  it('names both providers in the missing-key hint', async () => {
    const res = await ask(svc('NONE'));
    expect(res.text).toContain('GEMINI_API_KEY');
    expect(res.text).toContain('OPENAI_API_KEY');
  });

  it('flags a provider error with PROVIDER_ERROR', async () => {
    const spy = jest.spyOn(global, 'fetch').mockResolvedValue({
      json: () => ({ error: { code: 429, message: 'quota' } }),
    } as never);
    const res = await ask(svc('GEMINI_API_KEY'));
    expect(res.code).toBe('PROVIDER_ERROR');
    spy.mockRestore();
  });

  it('separates a timeout from a connection failure', async () => {
    const abort = Object.assign(new Error('timeout'), { name: 'TimeoutError' });
    let spy = jest.spyOn(global, 'fetch').mockRejectedValue(abort);
    expect((await ask(svc('GEMINI_API_KEY'))).code).toBe('TIMEOUT');
    spy.mockRestore();
    spy = jest.spyOn(global, 'fetch').mockRejectedValue(new Error('down'));
    expect((await ask(svc('GEMINI_API_KEY'))).code).toBe('CONNECTION');
    spy.mockRestore();
  });
});
