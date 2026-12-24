import React, { useEffect, useRef, useState } from 'react';

interface GoogleCredentialResponse { credential?: string }
interface GoogleAccountsId {
  initialize(options: { client_id: string; callback: (response: GoogleCredentialResponse) => void; auto_select?: boolean }): void;
  renderButton(element: HTMLElement, options: Record<string, string | number>): void;
  disableAutoSelect(): void;
}

declare global {
  interface Window { google?: { accounts?: { id?: GoogleAccountsId } } }
}

const SCRIPT_ID = 'google-identity-services';

function loadGoogleIdentityServices(): Promise<GoogleAccountsId> {
  const existing = window.google?.accounts?.id;
  if (existing) return Promise.resolve(existing);
  return new Promise((resolve, reject) => {
    const finish = () => window.google?.accounts?.id
      ? resolve(window.google.accounts.id)
      : reject(new Error('Google Identity Services no quedó disponible.'));
    const current = document.getElementById(SCRIPT_ID) as HTMLScriptElement | null;
    if (current) {
      current.addEventListener('load', finish, { once: true });
      current.addEventListener('error', () => reject(new Error('No se pudo cargar Google Identity Services.')), { once: true });
      return;
    }
    const script = document.createElement('script');
    script.id = SCRIPT_ID;
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = finish;
    script.onerror = () => reject(new Error('No se pudo cargar Google Identity Services.'));
    document.head.appendChild(script);
  });
}

export function GoogleAuthControl({
  clientId,
  email,
  disabled,
  onCredential,
  onSignOut,
}: {
  clientId?: string;
  email?: string;
  disabled?: boolean;
  onCredential: (credential: string) => void;
  onSignOut: () => void;
}) {
  const buttonRef = useRef<HTMLDivElement>(null);
  const credentialCallbackRef = useRef(onCredential);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => { credentialCallbackRef.current = onCredential; }, [onCredential]);

  useEffect(() => {
    if (!clientId || email || disabled || !buttonRef.current) return;
    let active = true;
    loadGoogleIdentityServices().then(api => {
      if (!active || !buttonRef.current) return;
      api.initialize({
        client_id: clientId,
        auto_select: false,
        callback: response => response.credential && credentialCallbackRef.current(response.credential),
      });
      buttonRef.current.replaceChildren();
      api.renderButton(buttonRef.current, { type: 'standard', theme: 'outline', size: 'medium', text: 'signin_with', shape: 'pill' });
    }).catch(reason => active && setError(reason instanceof Error ? reason.message : 'No se pudo iniciar sesión.'));
    return () => { active = false; };
  }, [clientId, disabled, email]);

  if (!clientId) return <p className="text-xs text-amber-700">Falta configurar <code>VITE_GOOGLE_CLIENT_ID</code>.</p>;
  if (email) {
    return (
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="font-bold text-emerald-700">{email}</span>
        <button type="button" onClick={() => { window.google?.accounts?.id?.disableAutoSelect(); onSignOut(); }} className="text-slate-500 underline hover:text-slate-700">Cerrar sesión</button>
      </div>
    );
  }
  return <div>{error ? <p role="alert" className="text-xs text-red-600">{error}</p> : <div ref={buttonRef} aria-label="Iniciar sesión con Google" />}</div>;
}
