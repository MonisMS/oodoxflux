"use client";
import { Pencil } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Notice, Sheet } from "@/components/kit";
import { ApiError, call } from "@/lib/api-client";
import { ui } from "@/lib/ui";

/** The farmer's name at the top of their page, which they can correct. */
export function FarmerName({ token, name }: { token: string; name: string }) {
  const { t } = useTranslation();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState(name);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");

  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setProblem("");
    try {
      await call(`/api/f/${token}`, { method: "PATCH", body: { fullName: typed } });
      setOpen(false);
      router.refresh();
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      setProblem(error.status === 0 ? t("errors.noConnection") : error.fields.fullName ? t(error.fields.fullName) : t(`api.${error.code}`, error.message));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {name}
      <button type="button" aria-label={t("link.changeName")} title={t("link.changeName")} className="live-only ml-1 inline-flex size-10 items-center justify-center rounded-lg align-middle text-muted hover:bg-canvas hover:text-ink pointer-coarse:size-11"
        onClick={() => { setTyped(name); setProblem(""); setOpen(true); }}><Pencil aria-hidden size={17} /></button>
      <Sheet title={t("link.changeName")} open={open} onClose={() => setOpen(false)}>
        <form onSubmit={save} noValidate className="grid gap-4">
          {problem && <Notice tone="bad" role="alert">{problem}</Notice>}
          <label className="grid gap-1.5 font-medium">{t("farmers.name")}
            <input name="fullName" autoComplete="name" maxLength={100} autoFocus className={ui.input} value={typed} aria-invalid={Boolean(problem)} onChange={(event) => { setTyped(event.target.value); setProblem(""); }} />
          </label>
          <button type="submit" className={ui.primary} disabled={busy}>{t("rates.save")}</button>
        </form>
      </Sheet>
    </>
  );
}
