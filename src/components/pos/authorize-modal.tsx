"use client";
import { useState } from "react";
import { ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";

/** Supervisor (gerente/admin/proprietário) informa e-mail + PIN para autorizar. */
export function AuthorizeModal({
  open, onClose, onConfirm, reason, pending,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: (email: string, pin: string) => void;
  reason: string;
  pending?: boolean;
}) {
  const [email, setEmail] = useState("");
  const [pin, setPin] = useState("");
  return (
    <Modal open={open} onClose={onClose} title="Autorização do supervisor" description={reason} size="sm">
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); onConfirm(email, pin); setPin(""); }}>
        <Field label="E-mail do supervisor"><Input type="email" required autoFocus value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
        <Field label="PIN" hint="O PIN é definido por cada supervisor em Configurações.">
          <Input type="password" inputMode="numeric" pattern="\d{4,8}" required value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))} />
        </Field>
        <Button type="submit" className="w-full" loading={pending}><ShieldCheck className="size-4" />Autorizar</Button>
      </form>
    </Modal>
  );
}
