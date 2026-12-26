"use client";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { Job } from "@/shared/schemas/jobs";

/** Photos of the finished field. Tap one to see it in full. */
export function JobPhotos({ photos }: { photos: Job["photos"] }) {
  const { t } = useTranslation();
  const [missing, setMissing] = useState<number[]>([]);
  if (photos.length === 0) return null;
  return (
    <ul className="grid grid-cols-3 gap-2">
      {photos.map((photo, index) => (
        <li key={photo.id}>
          {missing.includes(photo.id) ? (
            <p className="grid aspect-square place-items-center rounded-xl border border-line p-2 text-center text-sm text-muted">{t("jobs.photo.missing")}</p>
          ) : (
            <a href={photo.url} target="_blank" rel="noreferrer">
              {/* Private photos come from our own API, so next/image cannot fetch them. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={photo.url} onError={() => setMissing((ids) => [...ids, photo.id])} alt={t("jobs.photo.alt", { n: index + 1 })} className="aspect-square w-full rounded-xl border border-line object-cover" />
            </a>
          )}
        </li>
      ))}
    </ul>
  );
}
