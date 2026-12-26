import type { ReactNode } from "react";
import { AppShell } from "@/components/AppShell";
import { requirePage } from "@/server/auth/session";
import { OFFICE } from "@/shared/roles";

export default async function Layout({ children }: { children: ReactNode }) {
  const user = await requirePage(OFFICE);
  return (
    <AppShell role={user.role} name={user.fullName}>
      {children}
    </AppShell>
  );
}
