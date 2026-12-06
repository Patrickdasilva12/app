import Link from "next/link";
import { SignUpForm } from "./form";

export const metadata = { title: "Criar conta" };

export default function SignUpPage() {
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">Criar conta</h1>
      <p className="mt-1 text-sm text-gray-500">Cadastre você e seu mercado em um passo. 14 dias grátis com todos os recursos, sem cartão.</p>
      <SignUpForm />
      <p className="mt-6 text-sm text-gray-500">
        Já tem conta? <Link href="/login" className="font-medium text-brand-600 hover:text-brand-700">Entrar</Link>
      </p>
    </>
  );
}
