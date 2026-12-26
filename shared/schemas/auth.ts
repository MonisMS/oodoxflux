import { z } from "zod";
import { ROLES } from "../roles";

// Messages are keys in locales/, so forms can show them in Hindi.
export const phoneSchema = z.string({ error: "errors.phone" }).trim().regex(/^[6-9]\d{9}$/, { error: "errors.phone" });

export const loginSchema = z.object({
  phone: phoneSchema,
  // Up to 72: bcrypt ignores the rest.
  pin: z.string({ error: "errors.pin" }).min(4, { error: "errors.pin" }).max(72, { error: "errors.pin" }),
});

/** The one-tap demo logins. */
export const DEMO_ROLES = [...ROLES, "farmer"] as const;
export type DemoRole = (typeof DEMO_ROLES)[number];
export const demoLoginSchema = z.object({ role: z.enum(DEMO_ROLES) });
