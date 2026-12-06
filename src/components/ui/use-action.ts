"use client";
import { useTransition } from "react";
import { toast } from "sonner";

type Result<T> = { ok: true; data?: T; message?: string } | { ok: false; error: string; code?: string };

/** Executa uma Server Action mostrando carregamento e notificações. */
export function useAction<A extends unknown[], T>(
  fn: (...args: A) => Promise<Result<T>>,
  opts?: { onSuccess?: (data: T | undefined) => void; success?: string },
) {
  const [pending, start] = useTransition();
  const run = (...args: A) =>
    new Promise<Result<T>>((resolve) => {
      start(async () => {
        try {
          const r = await fn(...args);
          if (!r.ok) toast.error(r.error);
          else {
            const msg = r.message ?? opts?.success;
            if (msg) toast.success(msg);
            opts?.onSuccess?.(r.data);
          }
          resolve(r);
        } catch {
          toast.error("Falha de comunicação com o servidor. Tente novamente.");
          resolve({ ok: false, error: "network" });
        }
      });
    });
  return { run, pending };
}
