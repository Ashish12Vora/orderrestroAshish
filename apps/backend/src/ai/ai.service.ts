/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-argument --
   This file parses free-form JSON from external LLM providers and model-proposed tool arguments, which are untyped
   by nature; every action is still checked against the caller's permissions and branch before it runs. */
import { moneyFormatter } from '../common/money';
import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  permissionSatisfied,
  type SessionUser,
} from '@nodedr-restaurant/types';
import { BranchAccessService } from '../common/services/branch-access.service';
import { PrismaService } from '../prisma/prisma.service';
import { McpToolsBuilder, Args } from '../mcp/mcp-tools.builder';
import { SYSTEM_GUIDE_PROMPT } from './prompts/system-guide.prompt';

const MAX_ACTIONS = 20;

export interface ChatMessage {
  role: 'user' | 'assistant' | 'system';
  content: string;
  image?: {
    mimeType: string;
    data: string; // base64
  };
}

export interface ChatCompletionOptions {
  user: SessionUser;
  messages: ChatMessage[];
  branchId?: string;
  model?: string;
}

/** Model ids the picker may send; anything else falls back to the provider default. */
const GEMINI_MODELS = new Set(['gemini-flash-latest', 'gemini-2.5-flash-lite']);
const OPENAI_MODELS = new Set(['gpt-4o', 'gpt-4o-mini']);

/**
 * Every provider call is bounded: a provider that accepts the connection and
 * never answers must not hold the request (and its parsed body) forever.
 */
export const PROVIDER_TIMEOUT_MS = 60_000;

@Injectable()
export class AiService {
  private readonly logger = new Logger(AiService.name);

  constructor(
    private readonly configService: ConfigService,
    private readonly prisma: PrismaService,
    private readonly mcpToolsBuilder: McpToolsBuilder,
    private readonly branchAccess: BranchAccessService,
  ) {}

  /**
   * Process a chat query or multimodal vision request (e.g. invoice or menu photo).
   */
  async processChat(options: ChatCompletionOptions) {
    const { messages } = options;
    const lastMessage = messages[messages.length - 1];

    // Check for API key (supports GEMINI_API_KEY, OPENAI_API_KEY, etc.)
    const geminiKey =
      this.configService.get<string>('GEMINI_API_KEY') ||
      process.env.GEMINI_API_KEY;
    const openaiKey =
      this.configService.get<string>('OPENAI_API_KEY') ||
      process.env.OPENAI_API_KEY;

    if (!geminiKey && !openaiKey) {
      this.logger.warn('No AI API key found in config or process.env');
      return {
        role: 'assistant',
        code: 'NO_AI_KEY',
        text: '⚠️ **No AI Key Detected**: Add `GEMINI_API_KEY` or `OPENAI_API_KEY` to the server environment and restart the backend (`docker compose up -d backend`).',
      };
    }

    // If an image is attached, run multimodal vision extraction
    if (lastMessage?.image) {
      return this.handleVisionAnalysis(
        lastMessage.image,
        lastMessage.content,
        geminiKey || undefined,
        openaiKey || undefined,
      );
    }

    // If an LLM key is configured, invoke the provider
    // Say which model really answered. The picker offers every provider, but only the configured one can
    // respond, so a mismatch must be visible to the user instead of silently answering with something else.
    if (geminiKey) {
      const reply = await this.callGemini(messages, geminiKey, options.model);
      const used = GEMINI_MODELS.has(options.model ?? '')
        ? (options.model as string)
        : 'gemini-flash-latest';
      return {
        ...reply,
        modelUsed: used,
        modelFallback: !!options.model && options.model !== used,
      };
    }

    if (openaiKey) {
      const reply = await this.callOpenAI(messages, openaiKey, options.model);
      const used = OPENAI_MODELS.has(options.model ?? '')
        ? (options.model as string)
        : 'gpt-4o-mini';
      return {
        ...reply,
        modelUsed: used,
        modelFallback: !!options.model && options.model !== used,
      };
    }

    // Graceful offline fallback: Contextual restaurant assistant response
    return this.generateSmartFallback(lastMessage?.content || '');
  }

  /**
   * Multimodal vision handler for vendor invoices & menu photos
   */
  private async handleVisionAnalysis(
    image: { mimeType: string; data: string },
    userPrompt: string,
    resolvedApiKey?: string,
    openaiKey?: string,
  ) {
    const geminiKey =
      resolvedApiKey ||
      this.configService.get<string>('GEMINI_API_KEY') ||
      process.env.GEMINI_API_KEY;

    if (geminiKey) {
      try {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent`;

        const response = await fetch(url, {
          method: 'POST',
          signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': geminiKey,
          },
          body: JSON.stringify({
            systemInstruction: {
              parts: [{ text: SYSTEM_GUIDE_PROMPT }],
            },
            contents: [
              {
                role: 'user',
                parts: [
                  {
                    text:
                      userPrompt ||
                      'Analyze this recipe or invoice image. Extract all ingredients, quantities, suggested dishes, and packaging. Provide a clear reasoning thought process, followed by an ACTION_PROPOSAL block to record them.',
                  },
                  {
                    inlineData: {
                      mimeType: image.mimeType,
                      data: image.data,
                    },
                  },
                ],
              },
            ],
          }),
        });

        const data = await response.json();
        const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (text) {
          const parsed = this.parseAssistantReply(text);
          return {
            role: 'assistant',
            text: parsed.text,
            isVision: true,
            questionCard: parsed.questionCard,
            actionProposal: parsed.actionProposal,
          };
        }
      } catch (err) {
        this.logger.error('Gemini vision API error', err);
      }
    }

    if (openaiKey) {
      try {
        const res = await fetch('https://api.openai.com/v1/chat/completions', {
          method: 'POST',
          signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${openaiKey}`,
          },
          body: JSON.stringify({
            model: 'gpt-4o-mini',
            messages: [
              { role: 'system', content: SYSTEM_GUIDE_PROMPT },
              {
                role: 'user',
                content: [
                  {
                    type: 'text',
                    text:
                      userPrompt ||
                      'Analyze this recipe or invoice image. Extract all ingredients, quantities, suggested dishes, and packaging. Provide a clear reasoning thought process, followed by an ACTION_PROPOSAL block to record them.',
                  },
                  {
                    type: 'image_url',
                    image_url: {
                      url: `data:${image.mimeType};base64,${image.data}`,
                    },
                  },
                ],
              },
            ],
          }),
        });
        const data = await res.json();
        if (data?.error) {
          this.logger.error(
            `OpenAI vision API error: ${JSON.stringify(data.error)}`,
          );
          return {
            role: 'assistant',
            code: 'PROVIDER_ERROR',
            text: `⚠️ **AI Service Error (${data.error.code || 'API Error'})**: ${data.error.message || 'Unknown error from OpenAI API.'}`,
            isVision: true,
          };
        }
        const text: string | undefined = data?.choices?.[0]?.message?.content;
        if (text) {
          const parsed = this.parseAssistantReply(text);
          return {
            role: 'assistant',
            text: parsed.text,
            isVision: true,
            questionCard: parsed.questionCard,
            actionProposal: parsed.actionProposal,
          };
        }
      } catch (err) {
        this.logger.error('OpenAI vision API error', err);
      }
    }

    // No vision-capable key, or the call failed: say so, and never offer an
    // import for an image nobody read.
    return {
      role: 'assistant',
      text:
        geminiKey || openaiKey
          ? 'The image could not be analyzed. Try again with a clearer photo, or type what it contains.'
          : 'Reading images needs a Gemini or OpenAI key. Add one in the server .env and restart the backend.',
      isVision: true,
    };
  }

  /**
   * Splits a model reply into the visible text plus the structured blocks the
   * Ask page uses (question card, action proposal). Shared by every provider
   * and the vision path so behaviour does not depend on which model answered.
   */
  private parseAssistantReply(reply: string) {
    let cleanText = reply;
    let questionCard: unknown = null;
    let actionProposal: unknown = null;

    // 1. Check for Question Card pause
    const questionMatch = reply.match(
      /ASK_QUESTION_START([\s\S]*?)ASK_QUESTION_END/,
    );
    if (questionMatch) {
      try {
        questionCard = JSON.parse(questionMatch[1].trim());
        cleanText = cleanText
          .replace(/ASK_QUESTION_START[\s\S]*?ASK_QUESTION_END/, '')
          .trim();
      } catch (err) {
        this.logger.debug(
          `Ignored recoverable AI parse/lookup error: ${String(err)}`,
        );
      }
    }

    // 2. Check for Action Proposal
    const actionMatch = cleanText.match(
      /ACTION_PROPOSAL_START([\s\S]*?)ACTION_PROPOSAL_END/,
    );
    if (actionMatch) {
      try {
        actionProposal = JSON.parse(actionMatch[1].trim());
        cleanText = cleanText
          .replace(/ACTION_PROPOSAL_START[\s\S]*?ACTION_PROPOSAL_END/, '')
          .trim();
      } catch (err) {
        this.logger.debug(
          `Ignored recoverable AI parse/lookup error: ${String(err)}`,
        );
      }
    }

    // Clean any remaining markdown fence residues
    cleanText = cleanText
      .replace(/```(?:json)?\s*```/g, '')
      .replace(/```json\s*$/g, '')
      .trim();

    return { text: cleanText, questionCard, actionProposal };
  }

  private async callGemini(
    messages: ChatMessage[],
    apiKey: string,
    selectedModel?: string,
  ) {
    try {
      const contents = messages.map((m) => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: m.content }],
      }));

      // In KitchenOS and modern Gemini endpoints, 'gemini-flash-latest' or 'gemini-3.8-flash' is active
      // Only allow known Gemini model ids into the provider URL; an unknown
      // id (e.g. an OpenAI/Claude id from an older UI) falls back to the default.
      const modelToUse =
        selectedModel && GEMINI_MODELS.has(selectedModel)
          ? selectedModel
          : 'gemini-flash-latest';

      const url = `https://generativelanguage.googleapis.com/v1beta/models/${modelToUse}:generateContent`;

      const res = await fetch(url, {
        method: 'POST',
        signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: JSON.stringify({
          systemInstruction: {
            parts: [{ text: SYSTEM_GUIDE_PROMPT }],
          },
          contents,
          generationConfig: {
            thinkingConfig: {
              includeThoughts: true,
            },
          },
        }),
      });

      const json = await res.json();
      if (json.error) {
        this.logger.error(`Gemini API error: ${JSON.stringify(json.error)}`);
        return {
          role: 'assistant',
          code: 'PROVIDER_ERROR',
          text: `⚠️ **AI Service Error (${json.error.code || 'API Error'})**: ${json.error.message || 'Unknown error from Gemini API.'}`,
        };
      }

      // Extract parts: check if Gemini returned thoughts in parts
      const parts = json?.candidates?.[0]?.content?.parts || [];
      let modelThoughts = '';
      let reply = '';

      for (const p of parts) {
        if (p.thought) {
          modelThoughts += (modelThoughts ? '\n' : '') + p.text;
        } else if (p.text) {
          reply += p.text;
        }
      }

      // Check for prompt-level ```thought ... ``` if thought wasn't a separate part
      const thoughtMatch = reply.match(/```thought([\s\S]*?)```/);
      if (thoughtMatch) {
        modelThoughts = thoughtMatch[1].trim();
        reply = reply.replace(/```thought[\s\S]*?```/, '').trim();
      }

      const parsed = reply
        ? this.parseAssistantReply(reply)
        : {
            text: 'Could not generate a response.',
            questionCard: null,
            actionProposal: null,
          };

      return {
        role: 'assistant',
        text: parsed.text,
        questionCard: parsed.questionCard,
        actionProposal: parsed.actionProposal,
        // Only what the model actually produced; never a canned claim of
        // work it may not have done.
        reasoning: modelThoughts || undefined,
      };
    } catch (error: any) {
      this.logger.error('Gemini call failed', error);
      return {
        role: 'assistant',
        // AbortSignal.timeout() rejects with TimeoutError, not AbortError.
        code: error?.name === 'TimeoutError' ? 'TIMEOUT' : 'CONNECTION',
        text: `⚠️ **Connection Error**: ${error?.message || 'Failed to reach Gemini API endpoint.'}`,
      };
    }
  }

  private async callOpenAI(
    messages: ChatMessage[],
    apiKey: string,
    selectedModel?: string,
  ) {
    try {
      const formattedMessages = [
        { role: 'system', content: SYSTEM_GUIDE_PROMPT },
        ...messages.map((m) => ({ role: m.role, content: m.content })),
      ];

      const res = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model:
            selectedModel && OPENAI_MODELS.has(selectedModel)
              ? selectedModel
              : 'gpt-4o-mini',
          messages: formattedMessages,
        }),
      });

      const json = await res.json();
      if (json?.error) {
        this.logger.error(`OpenAI API error: ${JSON.stringify(json.error)}`);
        return {
          role: 'assistant',
          code: 'PROVIDER_ERROR',
          text: `⚠️ **AI Service Error (${json.error.code || 'API Error'})**: ${json.error.message || 'Unknown error from OpenAI API.'}`,
        };
      }
      const reply: string | undefined = json?.choices?.[0]?.message?.content;
      // Same structured blocks as Gemini: the Ask page must offer an action
      // for approval whichever provider answered.
      const parsed = this.parseAssistantReply(reply ?? '');
      return {
        role: 'assistant',
        text: parsed.text || 'Could not generate a response.',
        questionCard: parsed.questionCard,
        actionProposal: parsed.actionProposal,
      };
    } catch (error) {
      this.logger.error('OpenAI call failed', error);
      // Same mapping as Gemini: AbortSignal.timeout() rejects with TimeoutError.
      if ((error as Error)?.name === 'TimeoutError') {
        return {
          role: 'assistant',
          code: 'TIMEOUT',
          text: `⚠️ **Connection Error**: ${(error as Error).message || 'The AI provider took too long to answer.'}`,
        };
      }
      // A transport failure (offline, DNS, reset): the offline answer is still
      // useful, so keep it rather than a raw exception.
      return this.generateSmartFallback(
        messages[messages.length - 1]?.content || '',
      );
    }
  }

  /**
   * Restaurant knowledge fallback: Answers common operational questions offline
   */
  private generateSmartFallback(query: string) {
    const q = query.toLowerCase();

    if (q.includes('split') && q.includes('bill')) {
      return {
        role: 'assistant',
        text: `**How to Split a Bill in OrderRestro:**\n\n1. Go to **POS** and select the occupied table.\n2. Tap the **Checkout** panel on the right.\n3. Click **Split Bill**:\n   - Choose **Equal Split** (select number of guests) or **Split by Items** (drag dishes to different guest tabs).\n4. Process each payment method (Cash, Card, UPI) individually.\n5. Print individual receipts.`,
      };
    }

    if (q.includes('86') || q.includes('sold out')) {
      return {
        role: 'assistant',
        text: `**How to 86 / Mark an Item Sold Out:**\n\n1. Open **Menu** from the sidebar.\n2. Locate the item (or search by name).\n3. Toggle the **Available** switch to OFF.\n4. This immediately stops the item from being ordered on QR Menus, Online Integrations, and highlights it as 86'd on the Kitchen Display (KDS).`,
      };
    }

    if (q.includes('table') && (q.includes('add') || q.includes('floor'))) {
      return {
        role: 'assistant',
        text: `**How to Configure Tables and Floor Plan:**\n\n1. Navigate to **Tables & Floor** in the sidebar.\n2. Select your dining section or click **+ Add Floor** (e.g. Main Dining, Terrace, Bar).\n3. Click **Add Table** or use **Bulk Generate** to generate numbered tables with seat capacities.\n4. Drag tables across the grid to mirror your physical restaurant layout.`,
      };
    }

    return {
      role: 'assistant',
      text: `I've received your request: "${query}".\n\nI can assist with floor tables, firing orders to KDS, auditing low inventory stock, or guiding you step-by-step through any POS operation. What would you like to do next?`,
    };
  }

  /**
   * Execute real actions on behalf of the restaurant operator when they click Approve
   */
  async executeAction(params: {
    user: SessionUser;
    branchId?: string;
    actionPayload: {
      command?: string;
      title?: string;
      toolName?: string;
      items?: Array<{
        name: string;
        category?: string;
        price?: number;
        isVeg?: boolean;
      }>;
      ingredients?: Array<{
        name: string;
        unit?: string;
        currentStock?: number;
      }>;
      bomLines?: Array<{
        ingredientName: string;
        quantity: number;
        unit?: string;
      }>;
      deleteItems?: string[];
      parentDishName?: string;
      parameters?: Record<string, any>;
    };
  }) {
    const { user, actionPayload } = params;

    // Resolve branch
    // The branch must belong to the caller's restaurant. With none given, use the caller's own restaurant's first
    // branch — never another tenant's.
    let targetBranchId = params.branchId;
    if (targetBranchId) {
      await this.branchAccess.assertAccess(user.restaurantId, targetBranchId);
    } else {
      const firstBranch = await this.prisma.branch.findFirst({
        where: { restaurantId: user.restaurantId },
        orderBy: { id: 'asc' },
        select: { id: true },
      });
      targetBranchId = firstBranch?.id;
    }

    if (!targetBranchId) {
      return {
        success: false,
        message: 'No active branch found to execute action.',
      };
    }

    // Check if user submitted a multi-action pipeline
    const actionList: Array<{
      toolName?: string;
      command?: string;
      parameters?: Record<string, any>;
    }> =
      Array.isArray((actionPayload as any).actions) &&
      (actionPayload as any).actions.length > 0
        ? (actionPayload as any).actions
        : [actionPayload];
    if (actionList.length > MAX_ACTIONS) {
      throw new BadRequestException(
        `At most ${MAX_ACTIONS} actions per approval`,
      );
    }

    const executionResults: string[] = [];
    let namedSteps = 0;
    // A pipeline that stops halfway must say what already ran, or the
    // operator cannot tell what changed in their data.
    const ranBefore = () =>
      executionResults.length
        ? `Steps that ran before this: ${executionResults.join(' ')}`
        : '';
    const allTools = this.mcpToolsBuilder.toolDefs(user);

    for (const step of actionList) {
      const rawReqName = (
        step.toolName ||
        step.command ||
        actionPayload.toolName ||
        actionPayload.command ||
        ''
      )
        .trim()
        .toLowerCase();
      if (!rawReqName) continue;
      namedSteps++;

      // Tool names are matched exactly, tolerating dashes or spaces where the model wrote underscores.
      const toolKey = rawReqName.replace(/[-\s]+/g, '_');
      const matchedTool = allTools.find(
        (t) => t.name.toLowerCase() === toolKey,
      );

      if (!matchedTool) {
        return {
          success: false,
          branchId: targetBranchId,
          message: `No MCP tool found for action "${rawReqName}". Available tools include create_menu_item_with_recipe, create_staff_member, run_report, etc.`,
        };
      }

      // 3. Permission enforcement check for the calling user
      // A tool may require several permissions (e.g. it writes both the menu
      // and the stock room); every one of them must be held.
      const neededPermission = matchedTool.requiredPermission
        ? Array.isArray(matchedTool.requiredPermission)
          ? matchedTool.requiredPermission
          : [matchedTool.requiredPermission]
        : [];
      if (
        neededPermission.some(
          (key) => !permissionSatisfied(user?.permissions, key),
        )
      ) {
        return {
          success: false,
          branchId: targetBranchId,
          message: `Permission Denied: Your account role does not have permission "${neededPermission.join(', ')}" required to execute "${matchedTool.name}".`,
        };
      }
      const stepParams = {
        ...(step.parameters || actionPayload.parameters || {}),
      };

      // Map Staff Parameters
      if (matchedTool.name === 'create_staff_member') {
        if (!stepParams.name && actionPayload.title) {
          const nameMatch = actionPayload.title.match(
            /(?:Chef|Staff|Member)\s+([A-Za-z]+)/i,
          );
          if (nameMatch) stepParams.name = nameMatch[1];
        }
        // Email, PIN, role and password are taken only from the explicit parameters the model was told to send; they are
        // never guessed out of other text in the payload.
      }

      // Map Recipe / Dish Parameters (handling every possible JSON nesting)
      if (matchedTool.name === 'create_menu_item_with_recipe') {
        const firstItem = actionPayload.items?.[0];
        if (firstItem?.name && !stepParams.name)
          stepParams.name = firstItem.name;
        if (firstItem?.price && !stepParams.price)
          stepParams.price = firstItem.price;
        if (firstItem?.category && !stepParams.category)
          stepParams.category = firstItem.category;

        const candidateBom =
          stepParams.bomLines ||
          actionPayload.bomLines ||
          actionPayload.ingredients ||
          (actionPayload.items?.[0] as any)?.ingredients ||
          (actionPayload.items?.[0] as any)?.bomLines ||
          [];

        if (Array.isArray(candidateBom) && candidateBom.length > 0) {
          stepParams.bomLines = candidateBom.map((b: any) => ({
            ingredientName: b.ingredientName || b.name || '',
            quantity: Number(b.quantity) || 1,
            unit: (b.unit || 'PIECE').toUpperCase(),
          }));
        }
      }

      // Map run_report parameters if omitted by AI
      if (matchedTool.name === 'run_report') {
        if (!stepParams.report) stepParams.report = 'sales-daily';
        const todayStr = new Date().toISOString().split('T')[0];
        if (!stepParams.from) stepParams.from = todayStr;
        if (!stepParams.to) stepParams.to = todayStr;
      }

      // Map create_tables_bulk floor name to floorId if needed
      if (matchedTool.name === 'create_tables_bulk' && !stepParams.floorId) {
        if (stepParams.floorName) {
          const floor = await this.prisma.floor.findFirst({
            where: {
              branchId: targetBranchId,
              name: { contains: stepParams.floorName, mode: 'insensitive' },
            },
          });
          if (floor) stepParams.floorId = floor.id;
        }
        if (!stepParams.floorId) {
          const firstFloor = await this.prisma.floor.findFirst({
            where: { branchId: targetBranchId },
          });
          if (firstFloor) stepParams.floorId = firstFloor.id;
        }
      }

      const toolArgs = {
        ...stepParams,
        ...(actionPayload.deleteItems?.length
          ? { itemNames: actionPayload.deleteItems }
          : {}),
        // Access was checked for this branch; model-supplied parameters must
        // never replace it.
        branchId: targetBranchId,
      };

      try {
        const toolRes = await matchedTool.handler(new Args(toolArgs));
        if (toolRes.isError) {
          const errText =
            toolRes.content?.[0]?.type === 'text'
              ? toolRes.content[0].text
              : 'Tool error';
          return {
            success: false,
            branchId: targetBranchId,
            message: [
              ranBefore(),
              `Tool "${matchedTool.name}" failed: ${errText}`,
            ]
              .filter(Boolean)
              .join('\n\n'),
          };
        }

        const textContent =
          toolRes.content?.[0]?.type === 'text' ? toolRes.content[0].text : '';
        let parsedData: any = null;
        try {
          parsedData = JSON.parse(textContent);
        } catch (err) {
          this.logger.debug(
            `Ignored recoverable AI parse/lookup error: ${String(err)}`,
          );
        }

        if (parsedData?.message) {
          executionResults.push(parsedData.message);
        } else if (parsedData && typeof parsedData === 'object') {
          // Format raw read-only objects (e.g. dashboard summary, report totals) into readable summaries
          if ('todayRevenue' in parsedData || 'todayOrders' in parsedData) {
            executionResults.push(
              `📊 **Sales & Orders Snapshot:**\n` +
                `• **Total Orders Today:** ${parsedData.todayOrders ?? 0} (${parsedData.channels?.offline ?? 0} In-store, ${parsedData.channels?.online ?? 0} Online)\n` +
                `• **Today's Revenue:** ${moneyFormatter(parsedData.currency).format(Number(parsedData.todayRevenue ?? 0))}\n` +
                `• **Table Status:** ${parsedData.tables?.available ?? 0} Available, ${parsedData.tables?.occupied ?? 0} Occupied, ${parsedData.tables?.reserved ?? 0} Reserved`,
            );
          } else {
            executionResults.push(
              '```json\n' + JSON.stringify(parsedData, null, 2) + '\n```',
            );
          }
        } else {
          executionResults.push(
            textContent || `Executed "${matchedTool.name}" successfully.`,
          );
        }
      } catch (toolErr: any) {
        this.logger.error(
          `Error executing MCP tool ${matchedTool.name}:`,
          toolErr,
        );
        return {
          success: false,
          branchId: targetBranchId,
          message: [
            ranBefore(),
            `Execution failed on tool "${matchedTool.name}": ${toolErr?.message || toolErr}`,
          ]
            .filter(Boolean)
            .join('\n\n'),
        };
      }
    }

    if (namedSteps === 0) {
      return {
        success: false,
        branchId: targetBranchId,
        message: 'The action did not name a tool to run.',
      };
    }

    return {
      success: true,
      branchId: targetBranchId,
      message: executionResults.join('\n\n'),
    };
  }
}
