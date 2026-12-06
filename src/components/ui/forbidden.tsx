import { Lock, Sparkles } from "lucide-react";
import { Card } from "./card";

export function Forbidden({ message = "Seu perfil não tem acesso a esta área." }: { message?: string }) {
  return (
    <Card className="mx-auto mt-10 max-w-md p-8 text-center">
      <Lock className="mx-auto size-8 text-gray-400" />
      <h2 className="mt-3 font-semibold">Acesso restrito</h2>
      <p className="mt-1 text-sm text-gray-500">{message}</p>
    </Card>
  );
}

export function UpgradeRequired({ feature }: { feature: string }) {
  return (
    <Card className="mx-auto mt-10 max-w-md p-8 text-center">
      <Sparkles className="mx-auto size-8 text-brand-500" />
      <h2 className="mt-3 font-semibold">Disponível em um plano superior</h2>
      <p className="mt-1 text-sm text-gray-500">
        O recurso <b>{feature}</b> não está incluído no seu plano atual ou a assinatura está inativa. Acesse
        Configurações › Plano para fazer upgrade.
      </p>
    </Card>
  );
}
