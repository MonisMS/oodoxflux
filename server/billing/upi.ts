import "server-only";
import type { UpiAccount } from "@/shared/upi";

/** Dharti's UPI account from the settings, or null. A mistyped ID shows no QR: money must never go to a wrong place. */
export function upiAccount(): UpiAccount | null {
  const id = process.env.UPI_ID?.trim();
  if (!id) return null;
  if (!/^[\w.-]{2,}@[a-z]{2,}$/i.test(id)) {
    console.error("UPI_ID is not a UPI ID such as name@bank, so no QR is shown");
    return null;
  }
  return { id, name: process.env.UPI_NAME?.trim() || "Dharti Agri Rentals" };
}
