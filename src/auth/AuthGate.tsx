import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { IonApp, IonButton, IonContent, IonHeader, IonIcon, IonPage, IonToolbar } from '@ionic/react';
import { logoGoogle, peopleOutline } from 'ionicons/icons';
import type { Session } from '@supabase/supabase-js';
import { assetUrl } from '../services/assetUrl';
import { createSupabaseBackend } from '../data/supabaseBackend';
import { getSupabase, getSupabaseConfigError } from '../data/supabaseClient';
import { hydrate, resetSnapshot, setBackend } from '../data/store';

export type UserRole = 'admin' | 'surveyor';
export type AuthInfo = {
  userId: string;
  email: string;
  displayName: string;
  role: UserRole;
  isAdmin: boolean;
  signOut: () => Promise<void>;
};

const AuthContext = createContext<AuthInfo | null>(null);

export function useAuth(): AuthInfo {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside AuthGate.');
  return value;
}

type Phase =
  | { name: 'loading'; message: string }
  | { name: 'signed-out' }
  | { name: 'not-approved'; email: string }
  | { name: 'error'; message: string }
  | { name: 'ready'; info: Omit<AuthInfo, 'signOut'> };

function defaultDisplayName(session: Session): string {
  const metadata = session.user.user_metadata as Record<string, unknown> | undefined;
  const candidate = [metadata?.full_name, metadata?.name].find(
    (value): value is string => typeof value === 'string' && value.trim() !== ''
  );
  return candidate?.trim() ?? session.user.email?.split('@')[0] ?? 'Surveyor';
}

function Shell({ children }: { children: ReactNode }) {
  return (
    <IonApp>
      <IonPage>
        <IonHeader className="app-header">
          <IonToolbar>
            <div className="app-header-content">
              <div className="brand">
                <img src={assetUrl('assets/logo.svg')} alt="Cal Poly Humboldt" />
                <span>Building<span>UseAnalyizer</span></span>
              </div>
            </div>
          </IonToolbar>
        </IonHeader>
        <IonContent fullscreen>
          <div className="app-layout">
            <main className="main-content main-login">{children}</main>
          </div>
        </IonContent>
      </IonPage>
    </IonApp>
  );
}

function Intro() {
  return (
    <div className="login-copy">
      <div className="eyebrow">SPACE OBSERVATION, SIMPLIFIED</div>
      <h1>
        Make every<br />
        space <em>count.</em>
      </h1>
      <p>Capture how people use your spaces and turn observations into insight.</p>
      <div className="login-points">
        <span><i>✓</i> Quick, in-person surveys</span>
        <span><i>✓</i> Visual floor plan mapping</span>
        <span><i>✓</i> Clear occupancy insights</span>
      </div>
    </div>
  );
}

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="login-wrap">
      <Intro />
      <div className="login-card">
        <div className="form-icon"><IonIcon icon={peopleOutline} /></div>
        <div className="eyebrow">WELCOME TO BUILDINGUSEANALYIZER</div>
        <h2>{title}</h2>
        {children}
      </div>
    </section>
  );
}

/** Requires a Google session, an allowlisted email (checked by the database), and loads shared data. */
export default function AuthGate({ children }: { children: ReactNode }) {
  const configError = getSupabaseConfigError();
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [phase, setPhase] = useState<Phase>({ name: 'loading', message: 'Checking your session…' });
  const [signInError, setSignInError] = useState('');
  const [signOutError, setSignOutError] = useState('');

  useEffect(() => {
    if (configError) return;
    const supabase = getSupabase();
    let active = true;
    supabase.auth.getSession().then(({ data }) => {
      if (active) setSession(data.session);
    });
    const { data } = supabase.auth.onAuthStateChange((_event, next) => {
      // Defer follow-up Supabase calls out of the callback to avoid auth-lock deadlocks.
      setTimeout(() => active && setSession(next), 0);
    });
    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, [configError]);

  const userId = session?.user.id;
  const sessionKnown = session !== undefined;
  useEffect(() => {
    if (configError || !sessionKnown) return;
    if (!session) {
      setBackend(null);
      resetSnapshot();
      setPhase({ name: 'signed-out' });
      return;
    }
    let active = true;
    (async () => {
      setPhase({ name: 'loading', message: 'Loading shared data…' });
      try {
        const supabase = getSupabase();
        // The database decides who is approved; this call only routes the UI.
        const { data: role, error } = await supabase.rpc('current_user_role');
        if (error) throw error;
        if (role !== 'admin' && role !== 'surveyor') {
          if (active) setPhase({ name: 'not-approved', email: session.user.email ?? '' });
          return;
        }
        const profile = await supabase
          .from('profiles').select('display_name').eq('id', session.user.id).maybeSingle();
        if (profile.error) throw profile.error;
        let displayName = profile.data?.display_name?.trim() ?? '';
        if (!displayName) {
          displayName = defaultDisplayName(session);
          const saved = await supabase.from('profiles').upsert({
            id: session.user.id,
            display_name: displayName,
            updated_at: new Date().toISOString()
          });
          if (saved.error) throw saved.error;
        }
        setBackend(createSupabaseBackend(supabase, session.user.id));
        await hydrate();
        if (!active) return;
        setPhase({
          name: 'ready',
          info: {
            userId: session.user.id,
            email: session.user.email ?? '',
            displayName,
            role,
            isAdmin: role === 'admin'
          }
        });
      } catch (error) {
        setBackend(null);
        if (active) {
          setPhase({
            name: 'error',
            message: error instanceof Error ? error.message : 'Could not load shared data.'
          });
        }
      }
    })();
    return () => {
      active = false;
    };
    // Keyed on the user id so token refreshes do not reload all shared data.
  }, [userId, sessionKnown, configError]);

  const signOut = useCallback(async () => {
    const { error } = await getSupabase().auth.signOut();
    if (error) throw error;
    setBackend(null);
    resetSnapshot();
    setSession(null);
  }, []);

  async function signOutFromGate() {
    setSignOutError('');
    try {
      await signOut();
    } catch (error) {
      setSignOutError(error instanceof Error ? error.message : 'Could not sign out. Please try again.');
    }
  }

  async function signInWithGoogle() {
    setSignInError('');
    const { error } = await getSupabase().auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: `${window.location.origin}${import.meta.env.BASE_URL}`,
        queryParams: { prompt: 'select_account' }
      }
    });
    if (error) setSignInError(error.message);
  }

  if (configError) {
    return (
      <Shell>
        <Card title="Setup required">
          <p>{configError}</p>
        </Card>
      </Shell>
    );
  }

  if (phase.name === 'loading') {
    return (
      <Shell>
        <Card title="One moment…">
          <p role="status">{phase.message}</p>
        </Card>
      </Shell>
    );
  }

  if (phase.name === 'signed-out') {
    return (
      <Shell>
        <Card title="Let’s get started">
          <p>Sign in with your approved Google account to use the shared demo.</p>
          <IonButton expand="block" onClick={signInWithGoogle}>
            <IonIcon slot="start" icon={logoGoogle} /> Continue with Google
          </IonButton>
          {signInError && <p role="alert">{signInError}</p>}
          <small>Access is limited to approved team members.</small>
        </Card>
      </Shell>
    );
  }

  if (phase.name === 'not-approved') {
    return (
      <Shell>
        <Card title="Access not approved">
          <p>
            {phase.email ? `${phase.email} is` : 'This account is'} not approved for this demo.
            Sign in with a different account or ask the project owner for access.
          </p>
          <IonButton expand="block" onClick={() => void signOutFromGate()}>Sign out</IonButton>
          {signOutError && <p role="alert">{signOutError}</p>}
        </Card>
      </Shell>
    );
  }

  if (phase.name === 'error') {
    return (
      <Shell>
        <Card title="Something went wrong">
          <p role="alert">{phase.message}</p>
          <IonButton expand="block" onClick={() => window.location.reload()}>Try again</IonButton>
          <IonButton expand="block" fill="outline" onClick={() => void signOutFromGate()}>Sign out</IonButton>
          {signOutError && <p role="alert">{signOutError}</p>}
        </Card>
      </Shell>
    );
  }

  return (
    <AuthContext.Provider value={{ ...phase.info, signOut }}>
      {children}
    </AuthContext.Provider>
  );
}
