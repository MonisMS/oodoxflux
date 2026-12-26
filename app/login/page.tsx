import { redirect } from "next/navigation";
import { demoLoginOn } from "@/server/auth/demo";
import { getUser } from "@/server/auth/session";
import { HOME } from "@/shared/roles";
import { LoginForm } from "./LoginForm";

export default async function LoginPage() {
  const user = await getUser();
  if (user) redirect(HOME[user.role]);
  return <LoginForm demo={demoLoginOn()} />;
}
