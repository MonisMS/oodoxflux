import { cookies } from "next/headers";

export type Language = "hi" | "en";
export const getLanguage = async (): Promise<Language> => ((await cookies()).get("lang")?.value === "en" ? "en" : "hi");
