import { redirect } from "next/navigation";
import { getUser } from "@/server/auth/session";
import { HOME } from "@/shared/roles";

export default async function Start() {
  const user = await getUser();
  redirect(user ? HOME[user.role] : "/login");
}
