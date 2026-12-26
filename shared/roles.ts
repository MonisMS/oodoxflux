export const ROLES = ["owner", "staff", "operator", "farmer"] as const;
export type Role = (typeof ROLES)[number];

/** Owner and staff: everyone who may use the office screens. */
export const OFFICE: readonly Role[] = ["owner", "staff"];

/** Where each login opens. */
export const HOME: Record<Role, string> = { owner: "/owner", staff: "/office", operator: "/op", farmer: "/my" };

const officeMenu = [
  { href: "/office", label: "menu.office" },
  { href: "/office/requests", label: "menu.requests" },
  { href: "/office/board", label: "menu.board" },
  { href: "/office/replan", label: "menu.replan" },
  { href: "/office/review", label: "menu.review" },
  { href: "/office/khata", label: "menu.khata" },
  { href: "/office/tools", label: "menu.tools" },
  { href: "/office/groups", label: "menu.groups" },
  { href: "/office/rain", label: "menu.rain" },
];

/** Labels are keys in locales/. Hiding an item is not security: every page and API checks the role too. */
export const MENU: Record<Role, { href: string; label: string }[]> = {
  owner: [{ href: "/owner", label: "menu.business" }, { href: "/owner/rates", label: "menu.rates" }, ...officeMenu],
  staff: officeMenu,
  operator: [{ href: "/op", label: "menu.myJobs" }],
  farmer: [
    { href: "/my", label: "menu.home" },
    { href: "/my/book", label: "menu.book" },
    { href: "/my/bookings", label: "menu.myBookings" },
  ],
};
