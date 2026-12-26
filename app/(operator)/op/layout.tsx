import type { ReactNode } from "react";
import { AppShell } from "@/components/AppShell";
import { requirePage } from "@/server/auth/session";
import { OfflineBar } from "./OfflineBar";

export default async function Layout({ children }: { children: ReactNode }) {
  const user = await requirePage(["operator"]);
  return (
    <AppShell role={user.role} name={user.fullName}>
      <OfflineBar userId={user.id} />
      {children}
    </AppShell>
  );
}
