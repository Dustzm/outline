import z from "zod";
import { BaseSchema } from "../schema";

export const TablesInfoSchema = BaseSchema.extend({
  body: z.object({
    /** Document identifier for the table. */
    documentId: z.string().uuid(),
  }),
});

export type TablesInfoReq = z.infer<typeof TablesInfoSchema>;

export const TablesInitializeSchema = BaseSchema.extend({
  body: z.object({
    /** Document identifier for the table. */
    documentId: z.string().uuid(),
    /** Optional initial row count when creating the table. */
    rows: z.number().int().min(1).max(2000).optional(),
    /** Optional initial column count when creating the table. */
    columns: z.number().int().min(1).max(500).optional(),
  }),
});

export type TablesInitializeReq = z.infer<typeof TablesInitializeSchema>;

export const TablesExportCsvSchema = BaseSchema.extend({
  body: z.object({
    /** Document identifier for the table. */
    documentId: z.string().uuid(),
  }),
});

export type TablesExportCsvReq = z.infer<typeof TablesExportCsvSchema>;
