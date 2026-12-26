/** Where farmers pay by UPI. Set by UPI_ID and UPI_NAME; without them no QR is shown. */
export type UpiAccount = { id: string; name: string };

/** The link a UPI app opens, from a tap or a QR: who, how much and for whom. Null when there is nothing to pay. */
export function upiLink(account: UpiAccount, amount: string | number, note: string): string | null {
  const value = Number(amount);
  if (!Number.isFinite(value) || value <= 0) return null;
  // encodeURIComponent, not URLSearchParams: some UPI apps show a "+" as it is.
  const parts = { pa: account.id, pn: account.name, am: value.toFixed(2), cu: "INR", tn: note };
  return `upi://pay?${Object.entries(parts).map(([key, text]) => `${key}=${encodeURIComponent(text).replace("%40", "@")}`).join("&")}`;
}

/** What the farmer sees beside the payment, so the office can find it in the bank app. */
export const upiNote = (farmerId: number) => `Dharti khata ${farmerId}`;
