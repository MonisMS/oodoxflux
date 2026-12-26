import type { ReactNode } from "react";
import { AppShell } from "@/components/AppShell";
import { requirePage } from "@/server/auth/session";
import { OfflineBar } from "./OfflineBar";
import { OfficePhone } from "./parts";

export default async function Layout({ children }: { children: ReactNode }) {
  const user = await requirePage(["operator"]);
  return (
    <AppShell role={user.role} name={user.fullName}>
      <OfficePhone value={process.env.OFFICE_PHONE?.trim() || null}>
        <OfflineBar userId={user.id} />
        {children}
      </OfficePhone>
    </AppShell>
  );
}
