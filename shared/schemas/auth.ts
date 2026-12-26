import { z } from "zod";

// Messages are keys in locales/, so forms can show them in Hindi.
export const phoneSchema = z.string({ error: "errors.phone" }).trim().regex(/^[6-9]\d{9}$/, { error: "errors.phone" });
export const pinSchema = z.string({ error: "errors.pin" }).regex(/^\d{4,6}$/, { error: "errors.newPin" });

export const loginSchema = z.object({
  phone: phoneSchema,
  // Up to 72: bcrypt ignores the rest.
  pin: z.string({ error: "errors.pin" }).min(4, { error: "errors.pin" }).max(72, { error: "errors.pin" }),
});

export const signUpSchema = z.object({
  fullName: z.string({ error: "errors.name" }).trim().min(2, { error: "errors.name" }).max(100, { error: "errors.name" }),
  phone: phoneSchema,
  villageId: z.coerce.number({ error: "errors.village" }).int().positive({ error: "errors.village" }),
  pin: pinSchema,
  language: z.enum(["hi", "en"]).default("hi"),
});

export const giveLoginSchema = z.object({ pin: pinSchema });
