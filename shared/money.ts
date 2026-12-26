/** Rupees the Indian way: ₹1,20,000 or ₹950.50. Money is kept as text everywhere else, and never added up here. */
export const rupees = (amount: string | number) => {
  const value = Number(amount);
  return `${value < 0 ? "-" : ""}₹${Math.abs(value).toLocaleString("en-IN", { minimumFractionDigits: Number.isInteger(value) ? 0 : 2, maximumFractionDigits: 2 })}`;
};
