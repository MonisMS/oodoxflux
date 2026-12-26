import type { ReactNode } from "react";
import { AppShell } from "@/components/AppShell";
import { requirePage } from "@/server/auth/session";

export default async function Layout({ children }: { children: ReactNode }) {
  const user = await requirePage(["operator"]);
  return (
    <AppShell role={user.role} name={user.fullName}>
      {children}
    </AppShell>
  );
}
