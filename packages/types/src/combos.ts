import { z } from "zod";

export const comboComponentSchema = z.object({
  componentItemId: z.string(),
  quantity: z.number().int().positive().default(1),
});
export type ComboComponentDto = z.infer<typeof comboComponentSchema>;

export const setComboComponentsSchema = z
  .object({
    components: z.array(comboComponentSchema),
    // Choice-combo bounds: total picks across components. Both omitted/0
    // keeps the fixed-recipe behaviour (component quantities per sale).
    minSelect: z.number().int().min(0).max(999).optional(),
    maxSelect: z.number().int().min(0).max(999).optional(),
  })
  // Only comparable when both bounds are sent: a lone bound is resolved
  // against the stored one server-side (which re-validates the pair).
  .refine(
    (v) =>
      v.minSelect == null || v.maxSelect == null || v.minSelect <= v.maxSelect,
    {
      message: "Minimum picks cannot exceed maximum picks",
    },
  );
export type SetComboComponentsDto = z.infer<typeof setComboComponentsSchema>;
