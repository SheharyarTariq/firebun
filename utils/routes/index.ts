/**
 * Every path string in the app lives here. `ui` paths are for <Link>, router.push and
 * redirect(). `api` paths are the few Route Handlers that exist (receipt bytes, exports);
 * all other mutations go through Server Actions and need no route string.
 */
export const routes = {
  ui: {
    indexRoute: "/",
    signIn: "/auth/sign-in",
    signOut: "/auth/sign-out",
    /** A shop signs itself up; it waits there until the super admin approves it. */
    register: "/auth/register",
    offline: "/offline",

    pos: "/pos",
    orders: "/orders",
    orderDetails: (id: string | number) => `/orders/${id}`,
    /** Everything still owed, any day — the tab badge counts across all time. */
    unpaid: "/orders/unpaid",
    customers: "/customers",
    customerDetails: (id: string | number) => `/customers/${id}`,
    expenses: "/expenses",
    more: "/more",
    printer: "/printer",

    // Admin only
    inventory: "/inventory",
    inventoryItemDetails: (id: string | number) => `/inventory/${id}`,
    /** Pick products from the common list. */
    inventoryAdd: "/inventory/add",
    toBuy: "/inventory/to-buy",
    bills: "/inventory/bills",
    newBill: "/inventory/bills/new",
    billDetails: (id: string | number) => `/inventory/bills/${id}`,
    suppliers: "/inventory/suppliers",
    menu: "/menu",
    menuItemDetails: (id: string | number) => `/menu/${id}`,
    finance: "/finance",
    financeOrders: "/finance/orders",
    financePurchases: "/finance/purchases",
    financeExpenses: "/finance/expenses",
    users: "/users",
    settings: "/settings",

    // Super admin only: the platform, not any one shop.
    platform: "/platform",
    platformNewShop: "/platform/shops/new",
    platformShop: (id: string | number) => `/platform/shops/${id}`,
    platformProducts: "/platform/products",
    /** Items shops typed themselves that are not in the common list. */
    platformProductsAdded: "/platform/products?tab=added",
    platformDemand: "/platform/demand",
    platformDemandProduct: (id: string | number) => `/platform/demand/${id}`,

    /** Where someone lands after signing in: the platform for the super admin, else the counter. */
    homeFor: (role: string) => (role === "super_admin" ? "/platform" : "/pos"),
  },

  api: {
    /** `id` may be "sample" for a test print. */
    orderReceipt: (id: string | number) => `/api/orders/${id}/receipt`,
    financeExport: (type: "orders" | "purchases" | "expenses", from: string, to: string) =>
      `/api/finance/export?type=${type}&from=${from}&to=${to}`,
  },
};
