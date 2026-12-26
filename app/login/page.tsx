import { redirect } from "next/navigation";
import { getUser } from "@/server/auth/session";
import { getDb, rows, sql } from "@/server/db";
import { HOME } from "@/shared/roles";
import { LoginForms } from "./LoginForms";

export default async function LoginPage() {
  const user = await getUser();
  if (user) redirect(HOME[user.role]);
  const villages = await rows<{ id: number; name: string; name_hi: string | null }>(
    getDb(),
    sql`SELECT id, name, name_hi FROM village ORDER BY name`,
  );
  return <LoginForms villages={villages} />;
}
