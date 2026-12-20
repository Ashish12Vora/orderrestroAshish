import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import {
  permissionSatisfied,
  type SessionUser,
} from '@nodedr-restaurant/types';

/** Reads and type-checks arguments tools/call sends as plain Record<string, unknown> — see McpToolsBuilder's doc comment for why this isn't zod-typed. */
export class Args {
  constructor(private readonly raw: Record<string, unknown>) {}

  /** A copy of every argument as sent, for tools that validate with a REST zod schema. */
  all(): Record<string, unknown> {
    return { ...this.raw };
  }

  string(key: string): string {
    const value = this.raw[key];
    if (typeof value !== 'string' || value.length === 0)
      throw new Error(`"${key}" is required and must be a string`);
    return value;
  }

  optionalString(key: string): string | undefined {
    const value = this.raw[key];
    if (value === undefined) return undefined;
    if (typeof value !== 'string') throw new Error(`"${key}" must be a string`);
    return value;
  }

  number(key: string): number {
    const value = this.raw[key];
    if (typeof value !== 'number' || !Number.isFinite(value))
      throw new Error(`"${key}" is required and must be a number`);
    return value;
  }

  optionalNumber(key: string): number | undefined {
    const value = this.raw[key];
    if (value === undefined) return undefined;
    if (typeof value !== 'number' || !Number.isFinite(value))
      throw new Error(`"${key}" must be a number`);
    return value;
  }

  /** A whole number within [min, max]: the REST schemas use integers for counts, so the tools must too. */
  int(key: string, min: number, max: number): number {
    const v = this.number(key);
    return Args.checkInt(key, v, min, max);
  }

  optionalInt(key: string, min: number, max: number): number | undefined {
    const v = this.optionalNumber(key);
    return v === undefined ? undefined : Args.checkInt(key, v, min, max);
  }

  /** An amount of money: zero or more, at most two decimals, and a sane ceiling. */
  money(key: string): number {
    return Args.checkMoney(key, this.number(key));
  }

  /** Money that must be more than zero (a refund, a payment). */
  positiveMoney(key: string): number {
    const v = this.money(key);
    if (v <= 0) throw new Error(`"${key}" must be more than zero`);
    return v;
  }

  optionalMoney(key: string): number | undefined {
    const v = this.optionalNumber(key);
    return v === undefined ? undefined : Args.checkMoney(key, v);
  }

  static checkInt(key: string, v: number, min: number, max: number): number {
    if (!Number.isInteger(v) || v < min || v > max)
      throw new Error(`"${key}" must be a whole number from ${min} to ${max}`);
    return v;
  }

  static checkMoney(key: string, v: number): number {
    // Reject any value with more than two decimal places. The old tolerance
    // let tiny over-precision (e.g. 1.000000001) through into Decimal(12,2).
    const rounded2 = Number.isFinite(v) ? Number(v.toFixed(2)) : NaN;
    const valid = Number.isFinite(v) && Math.abs(v - rounded2) < 1e-9;
    if (v < 0 || v > 1_000_000 || !valid) {
      throw new Error(
        `"${key}" must be an amount from 0 to 1000000 with at most 2 decimals`,
      );
    }
    return v;
  }

  optionalBoolean(key: string): boolean | undefined {
    const value = this.raw[key];
    if (value === undefined) return undefined;
    if (typeof value !== 'boolean')
      throw new Error(`"${key}" must be a boolean`);
    return value;
  }

  stringArray(key: string): string[] {
    const value = this.raw[key];
    if (!Array.isArray(value) || value.length === 0)
      throw new Error(
        `"${key}" is required and must be a non-empty array of strings`,
      );
    return value.map((v, i) => {
      if (typeof v !== 'string' || !v.trim())
        throw new Error(`${key}[${i}] must be a non-empty string`);
      return v;
    });
  }

  items(key: string): Array<{
    menuItemId: string;
    quantity: number;
    modifierIds: string[];
    kitchenNote?: string;
  }> {
    const value = this.raw[key];
    if (!Array.isArray(value) || value.length === 0)
      throw new Error(`"${key}" is required and must be a non-empty array`);
    return value.map((raw, i) => {
      const item = raw as Record<string, unknown>;
      if (typeof item.menuItemId !== 'string' || !item.menuItemId) {
        throw new Error(
          `${key}[${i}].menuItemId is required and must be a string`,
        );
      }
      if (
        typeof item.quantity !== 'number' ||
        !Number.isInteger(item.quantity) ||
        item.quantity < 1 ||
        item.quantity > 999
      ) {
        throw new Error(
          `${key}[${i}].quantity is required and must be a whole number from 1 to 999`,
        );
      }
      return {
        menuItemId: item.menuItemId,
        quantity: item.quantity,
        modifierIds: Array.isArray(item.modifierIds)
          ? (item.modifierIds as string[])
          : [],
        kitchenNote:
          typeof item.kitchenNote === 'string' ? item.kitchenNote : undefined,
      };
    });
  }

  rawArg(key: string): unknown {
    return this.raw[key];
  }

  optionalArray(key: string): unknown[] | undefined {
    const value = this.raw[key];
    if (value === undefined) return undefined;
    if (!Array.isArray(value)) throw new Error(`"${key}" must be an array`);
    return value as unknown[];
  }
}

export function json(data: unknown): CallToolResult {
  return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
}

export function errorResult(err: unknown): CallToolResult {
  const message = err instanceof Error ? err.message : String(err);
  return {
    content: [{ type: 'text', text: `Error: ${message}` }],
    isError: true,
  };
}

export interface ToolDef {
  name: string;
  title: string;
  description: string;
  inputSchema: {
    type: 'object';
    properties?: Record<string, unknown>;
    required?: string[];
  };
  readOnly: boolean;
  /** Hard to undo or moves money: MCP clients should ask the person before calling it. Defaults to true for delete_/cancel_/refund_ tools. */
  destructive?: boolean;
  /** One key, or every key in the list is required (a tool that writes two domains). */
  requiredPermission?: string | string[];
  handler: (args: Args) => Promise<CallToolResult>;
}

/** True when the actor holds every permission the tool requires. */
export function toolAllowed(
  actor: SessionUser,
  required: string | string[] | undefined,
): boolean {
  if (!required) return true;
  const keys = Array.isArray(required) ? required : [required];
  return keys.every((key) => permissionSatisfied(actor.permissions, key));
}
