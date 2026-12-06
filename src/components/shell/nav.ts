import type { Feature, Permission } from "@/lib/permissions";

export type NavItem = {
  href: string;
  label: string;
  icon: string;
  perm: Permission | Permission[];
  feature?: Feature;
  section: "Operação" | "Estoque" | "Gestão" | "Administração";
};

export const NAV: NavItem[] = [
  { href: "/dashboard", label: "Painel", icon: "LayoutDashboard", perm: "dashboard.view", section: "Operação" },
  { href: "/pdv", label: "Frente de caixa", icon: "ScanBarcode", perm: "pos.sell", feature: "pos", section: "Operação" },
  { href: "/vendas", label: "Vendas", icon: "Receipt", perm: "pos.sell", feature: "pos", section: "Operação" },
  { href: "/alertas", label: "Alertas", icon: "Bell", perm: ["alerts.view", "dashboard.view"], section: "Operação" },
  { href: "/produtos", label: "Produtos", icon: "Package", perm: "products.view", section: "Estoque" },
  { href: "/validade", label: "Validade", icon: "CalendarClock", perm: "products.view", feature: "expiry", section: "Estoque" },
  { href: "/movimentacoes", label: "Movimentações", icon: "ArrowLeftRight", perm: "products.view", section: "Estoque" },
  { href: "/fornecedores", label: "Fornecedores", icon: "Truck", perm: "suppliers.view", feature: "suppliers", section: "Estoque" },
  { href: "/compras", label: "Pedidos de compra", icon: "ClipboardList", perm: "suppliers.view", feature: "suppliers", section: "Estoque" },
  { href: "/relatorios", label: "Relatórios", icon: "BarChart3", perm: "reports.view", feature: "reports", section: "Gestão" },
  { href: "/despesas", label: "Despesas", icon: "Wallet", perm: "reports.view", feature: "reports", section: "Gestão" },
  { href: "/assistente", label: "Assistente IA", icon: "Sparkles", perm: "ai.use", feature: "ai", section: "Gestão" },
  { href: "/equipe", label: "Equipe", icon: "Users", perm: "users.manage", section: "Administração" },
  { href: "/auditoria", label: "Auditoria", icon: "ShieldCheck", perm: "audit.view", section: "Administração" },
  { href: "/configuracoes", label: "Configurações", icon: "Settings", perm: ["settings.manage", "pos.authorize"], section: "Administração" },
];
