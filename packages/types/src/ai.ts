import { z } from "zod";

// AI assistant (Ask page) request shapes. Bounded on purpose: chat forwards
// to a paid LLM provider, and execute-action feeds MCP tool execution.

export const aiChatMessageSchema = z.object({
  role: z.enum(["user", "assistant", "system"]),
  content: z.string().max(8_000),
  image: z
    .object({
      mimeType: z.string().min(1).max(64),
      // Base64 image payload; capped so a single request can't push tens of MB.
      data: z.string().max(8_000_000),
    })
    .optional(),
});

export const aiChatSchema = z.object({
  messages: z.array(aiChatMessageSchema).min(1).max(100),
  branchId: z.string().min(1).optional(),
  model: z.string().max(64).optional(),
});
export type AiChatDto = z.infer<typeof aiChatSchema>;

export const aiToolItemSchema = z.object({
  name: z.string().min(1).max(200),
  category: z.string().max(200).optional(),
  price: z.number().nonnegative().optional(),
  isVeg: z.boolean().optional(),
});

export const aiToolIngredientSchema = z.object({
  name: z.string().min(1).max(200),
  unit: z.string().max(64).optional(),
  quantity: z.number().nonnegative().optional(),
  currentStock: z.number().nonnegative().optional(),
});

export const aiToolBomLineSchema = z.object({
  ingredientName: z.string().min(1).max(200),
  quantity: z.number().nonnegative(),
  unit: z.string().max(64).optional(),
});

export const aiActionStepSchema = z.object({
  toolName: z.string().max(128).optional(),
  command: z.string().max(512).optional(),
  parameters: z.record(z.string(), z.unknown()).optional(),
});

export const aiActionPayloadSchema = z.object({
  command: z.string().max(512).optional(),
  title: z.string().max(512).optional(),
  toolName: z.string().max(128).optional(),
  items: z.array(aiToolItemSchema).max(100).optional(),
  ingredients: z.array(aiToolIngredientSchema).max(100).optional(),
  bomLines: z.array(aiToolBomLineSchema).max(100).optional(),
  deleteItems: z.array(z.string().min(1).max(200)).max(100).optional(),
  parentDishName: z.string().max(200).optional(),
  parameters: z.record(z.string(), z.unknown()).optional(),
  actions: z.array(aiActionStepSchema).max(20).optional(),
});

export const aiExecuteActionSchema = z.object({
  branchId: z.string().min(1).optional(),
  actionPayload: aiActionPayloadSchema.default({}),
});
export type AiExecuteActionDto = z.infer<typeof aiExecuteActionSchema>;
