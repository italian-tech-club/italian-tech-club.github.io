import React, { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Loader2, MailX, Undo2 } from 'lucide-react';
import Page, { Notice } from './Page';

const API_URL = import.meta.env.VITE_API_URL || '';

/**
 * /unsubscribe?u=<token> — the opt-out at the foot of every marketing email.
 *
 * Opening the page unsubscribes immediately rather than asking first: someone
 * who clicked "non voglio più ricevere queste email" has already answered the
 * question, and a confirm step is one more thing between them and the outcome
 * they asked for. The undo is right there for a misclick.
 *
 * Doing it from JS on mount (a POST, not a GET) is also what keeps the inbox
 * link-scanners that prefetch every URL in an email from silently unsubscribing
 * people who never clicked.
 */
const Unsubscribe = () => {
  const [searchParams] = useSearchParams();
  const token = searchParams.get('u') || '';
  const deliveryId = searchParams.get('d') || '';

  const [state, setState] = useState('working'); // working | done | resubscribed | invalid | error
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const ran = useRef(false);

  const call = async (resubscribe) => {
    const response = await fetch(`${API_URL}/api/community/unsubscribe?u=${encodeURIComponent(token)}&d=${encodeURIComponent(deliveryId)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ resubscribe }),
    });
    const data = await response.json();
    if (!data.success || !data.found) {
      setState('invalid');
      return;
    }
    setEmail(data.email || '');
    setState(resubscribe ? 'resubscribed' : 'done');
  };

  useEffect(() => {
    // React 18 StrictMode mounts twice in dev; the opt-out is idempotent, but
    // the flicker isn't, so only the first pass runs.
    if (ran.current) return;
    ran.current = true;

    if (!token) {
      setState('invalid');
      return;
    }
    call(false).catch(() => setState('error'));
  }, [token]);

  const toggle = async (resubscribe) => {
    setBusy(true);
    try {
      await call(resubscribe);
    } catch {
      setState('error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Page links={false} footer={false}>
      {state === 'working' && <Notice as="h1" title="Un attimo..." />}

      {state === 'done' && (
        <Notice
          as="h1"
          dish="empty"
          title="Fatto, ti abbiamo tolto dalla lista"
          actions={(
            <button type="button" onClick={() => toggle(true)} disabled={busy} className="btn-ink">
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Undo2 className="h-4 w-4" />}
              Ho cambiato idea, rimettimi in lista
            </button>
          )}
        >
          {email ? <><strong>{email}</strong> non riceverà</> : 'Non riceverai'}{' '}
          più email su eventi e novità dell'Italian Tech Club.
          Resti membro a tutti gli effetti: continuerai a ricevere solo le email di servizio,
          come i link di accesso al tuo profilo.
        </Notice>
      )}

      {state === 'resubscribed' && (
        <Notice
          as="h1"
          dish="spritz"
          title="Bentornato/a!"
          actions={(
            <button type="button" onClick={() => toggle(false)} disabled={busy} className="btn-line">
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <MailX className="h-4 w-4" />}
              Disiscrivimi di nuovo
            </button>
          )}
        >
          {email ? <><strong>{email}</strong> tornerà</> : 'Tornerai'}{' '}
          a ricevere gli inviti ai nostri eventi. Puoi disiscriverti quando vuoi dal link in fondo a ogni email.
        </Notice>
      )}

      {(state === 'invalid' || state === 'error') && (
        <Notice
          as="h1"
          dish="olives"
          title={state === 'invalid' ? 'Link non valido' : 'Qualcosa è andato storto'}
          actions={<a href="mailto:ciao@italiantechclubnyc.com?subject=Unsubscribe" className="btn-ink">Scrivici</a>}
        >
          {state === 'invalid'
            ? 'Questo link di disiscrizione non è più valido. Scrivici e ti togliamo dalla lista a mano.'
            : 'Non siamo riusciti a completare l\'operazione. Riprova tra poco, oppure scrivici.'}
        </Notice>
      )}
    </Page>
  );
};

export default Unsubscribe;
