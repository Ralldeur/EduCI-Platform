"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import Button from "@/components/ui/Button";
import { startRegistration } from "@/lib/registration";

// Pas de formulaire ici : on ouvre directement l'écran d'inscription natif de
// Keycloak. Après inscription et vérification de l'e-mail, Keycloak revient
// sur next-auth comme pour une connexion normale. Voir src/lib/registration.ts.
export default function RegisterPage() {
  const [failed, setFailed] = useState(false);
  const started = useRef(false);

  const start = useCallback(async () => {
    setFailed(false);
    try {
      window.location.assign(await startRegistration("/chat"));
    } catch (err) {
      console.error("[inscription] démarrage impossible :", err);
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    // Un seul démarrage : un second remplacerait les cookies PKCE/state du
    // premier (React exécute les effets deux fois en développement).
    if (started.current) return;
    started.current = true;
    void start();
  }, [start]);

  return (
    <div className="min-h-screen flex items-center justify-center bg-[var(--color-background)] px-4">
      <div className="w-full max-w-[380px] text-center" role="status">
        {failed ? (
          <>
            <p className="text-sm text-[var(--color-muted)] leading-relaxed mb-6">
              L&apos;inscription n&apos;a pas pu s&apos;ouvrir. Vérifie ta connexion et réessaie.
            </p>
            <Button onClick={() => void start()} className="w-full" size="lg">
              Réessayer
            </Button>
            <p className="text-sm mt-4">
              <Link
                href="/login"
                className="text-[var(--color-primary)] underline underline-offset-4"
              >
                Retour à la connexion
              </Link>
            </p>
          </>
        ) : (
          <p className="text-sm text-[var(--color-muted)]">Ouverture de l&apos;inscription…</p>
        )}
      </div>
    </div>
  );
}
