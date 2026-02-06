import { z } from "zod";
import { Client } from "@shared/types";
import { BaseSchema } from "@server/routes/api/schema";

export const PasswordSigninBodySchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
  client: z.nativeEnum(Client).default(Client.Web),
});

export const PasswordResetBodySchema = z.object({
  token: z.string().min(1),
  password: z.string().min(8).max(128),
  client: z.nativeEnum(Client).default(Client.Web),
});

export const PasswordRequestResetSchema = BaseSchema.extend({
  body: z.object({
    email: z.string().email(),
  }),
});

export type PasswordRequestResetReq = z.infer<
  typeof PasswordRequestResetSchema
>;
