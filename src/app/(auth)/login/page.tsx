import Link from "next/link";
import { LoginForm } from "./form";

export const metadata = { title: "Entrar" };

export default function LoginPage() {
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">Entrar</h1>
      <p className="mt-1 text-sm text-gray-500">Acesse o painel do seu mercado.</p>
      <LoginForm />
      <p className="mt-6 text-sm text-gray-500">
        Ainda não tem conta?{" "}
        <Link href="/cadastro" className="font-medium text-brand-600 hover:text-brand-700">Criar conta grátis</Link>
      </p>
    </>
  );
}
