import { z } from "zod";

// Messages are keys in locales/, so forms can show them in Hindi.
export const phoneSchema = z.string({ error: "errors.phone" }).trim().regex(/^[6-9]\d{9}$/, { error: "errors.phone" });

export const loginSchema = z.object({
  phone: phoneSchema,
  // Up to 72: bcrypt ignores the rest.
  pin: z.string({ error: "errors.pin" }).min(4, { error: "errors.pin" }).max(72, { error: "errors.pin" }),
});
