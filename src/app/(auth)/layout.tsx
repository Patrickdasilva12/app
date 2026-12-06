import { AlertTriangle, ShoppingBasket } from "lucide-react";
import { supabaseConfigError } from "@/lib/supabase/config";

export default function AuthLayout({ children }: LayoutProps<"/">) {
  const configError = supabaseConfigError();
  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      <div className="flex flex-col justify-center px-6 py-12 sm:px-12">
        <div className="mx-auto w-full max-w-sm">
          <div className="mb-8 flex items-center gap-2">
            <div className="rounded-lg bg-brand-600 p-1.5 text-white"><ShoppingBasket className="size-5" /></div>
            <span className="font-semibold tracking-tight">Mercado Inteligente</span>
          </div>
          {configError && (
            <div role="alert" className="mb-6 flex gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" />
              <p>{configError}</p>
            </div>
          )}
          {children}
        </div>
      </div>
      <div className="relative hidden overflow-hidden bg-gradient-to-br from-brand-700 via-brand-600 to-indigo-500 lg:block">
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_30%_20%,rgba(255,255,255,0.18),transparent_45%)]" />
        <div className="relative flex h-full flex-col justify-end p-12 text-white">
          <h2 className="max-w-md text-3xl font-semibold leading-tight">
            Estoque, validade, caixa e inteligência artificial em um só lugar.
          </h2>
          <ul className="mt-6 space-y-2 text-sm text-white/85">
            <li>• Controle de validade por lote com bloqueio de vencidos no caixa</li>
            <li>• PDV rápido com leitura de código de barras e pagamento dividido</li>
            <li>• Assistente de IA que responde com os números reais do seu mercado</li>
          </ul>
        </div>
      </div>
    </div>
  );
}
