/**
 * Espelho da matriz de permissões do banco (public.role_permissions).
 * Usado APENAS para montar a interface (menus/botões). A autorização real é
 * sempre feita no PostgreSQL (RLS + funções), nunca aqui.
 */
export type Role = "owner" | "admin" | "manager" | "cashier" | "stockist";

export type Permission =
  | "dashboard.view" | "products.view" | "products.write" | "stock.receive" | "stock.adjust"
  | "batches.discard" | "pos.sell" | "pos.authorize" | "cash.manage" | "suppliers.view"
  | "suppliers.write" | "purchases.write" | "reports.view" | "finance.write" | "ai.use"
  | "users.manage" | "settings.manage" | "audit.view" | "alerts.view";

export type Feature =
  | "products" | "stock" | "expiry" | "pos" | "suppliers" | "reports" | "automations"
  | "ai" | "forecast" | "advanced_reports";

const ALL: Permission[] = [
  "dashboard.view", "products.view", "products.write", "stock.receive", "stock.adjust", "batches.discard",
  "pos.sell", "pos.authorize", "cash.manage", "suppliers.view", "suppliers.write", "purchases.write",
  "reports.view", "finance.write", "ai.use", "users.manage", "settings.manage", "audit.view", "alerts.view",
];

export const ROLE_PERMISSIONS: Record<Role, Permission[]> = {
  owner: ALL,
  admin: ALL,
  manager: ALL.filter((p) => p !== "users.manage" && p !== "settings.manage"),
  cashier: ["products.view", "pos.sell", "cash.manage"],
  stockist: [
    "products.view", "products.write", "stock.receive", "stock.adjust", "batches.discard",
    "suppliers.view", "purchases.write", "alerts.view",
  ],
};

export const ROLE_LABEL: Record<Role, string> = {
  owner: "Proprietário",
  admin: "Administrador",
  manager: "Gerente",
  cashier: "Operador de caixa",
  stockist: "Estoquista",
};
