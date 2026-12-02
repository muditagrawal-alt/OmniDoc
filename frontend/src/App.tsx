import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { api } from './api';
import type { AuthMethods, User } from './api';
import { isHostedFrontend } from './lib/admin';
import { BrandMark } from './components/BrandMark';
import styles from './App.module.css';

// Landing, SignIn and the authenticated WorkspaceShell each live in their own chunk,
// so visitors on the landing page never download the workspace or sign-in UI.
const Landing = lazy(() => import('./landing/Landing'));
const SignIn = lazy(() => import('./components/SignIn').then((m) => ({ default: m.SignIn })));
const WorkspaceShell = lazy(() => import('./WorkspaceShell'));

const OPTIMISTIC_HOSTED_METHODS: AuthMethods = {
  accounts: true,
  email: false,
  google: false,
  github: false,
  passkey: false,
  password: false,
  demo: false,
  admin_claim: false,
};

function hasRedirectAuthToken(): boolean {
  return typeof window !== 'undefined' && /^#(auth|linked)=/.test(window.location.hash);
}

function hasRedirectSignInState(): boolean {
  return typeof window !== 'undefined' && /^#(auth_error|mfa)=/.test(window.location.hash);
}

export default function App() {
  const hosted = isHostedFrontend();
  const [methods, setMethods] = useState<AuthMethods | null>(() => {
    if (!hosted) return null;
    const hasSession = api.hasToken() || hasRedirectAuthToken();
    const wantsSignIn = window.location.pathname.startsWith('/signin') || hasRedirectSignInState();
    return !hasSession && !wantsSignIn ? OPTIMISTIC_HOSTED_METHODS : null;
  });
  const [methodsLoading, setMethodsLoading] = useState(true);
  const [backendError, setBackendError] = useState<string | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authTicket, setAuthTicket] = useState<string | null>(null);
  const [initialOpenAccount, setInitialOpenAccount] = useState(false);
  const [initialLinkedProvider, setInitialLinkedProvider] = useState<string | null>(null);
  const [signInStep, setSignInStep] = useState<'start' | 'signup' | null>(() =>
    window.location.pathname.startsWith('/signin') ? 'start' : null,
  );
  const [showLanding, setShowLanding] = useState(() => window.location.pathname.startsWith('/landing'));
  const [demoBusy, setDemoBusy] = useState(false);
  const [demoError, setDemoError] = useState<string | null>(null);
  const [bootstrapNonce, setBootstrapNonce] = useState(0);

  const retryConnection = useCallback(() => {
    setBackendError(null);
    setMethodsLoading(true);
    setBootstrapNonce((n) => n + 1);
  }, []);

  useEffect(() => {
    let cancelled = false;

    // Process any OAuth callback fragment before fetching /api/auth/me so the new token is used.
    const back = api.takeRedirect();
    if (back.error) setAuthError(back.error);
    if (back.mfa) setAuthTicket(back.mfa);
    if (back.error || back.mfa) setSignInStep('start');
    if (back.linked) {
      setInitialOpenAccount(true);
      setInitialLinkedProvider(back.linked);
    }

    (async () => {
      const [methodsRes, meRes] = await Promise.allSettled([api.authMethods(), api.getMe()]);
      if (cancelled) return;

      if (methodsRes.status === 'rejected') {
        const msg = methodsRes.reason instanceof Error ? methodsRes.reason.message : 'Cannot reach the OmniDoc server.';
        setBackendError(msg);
        setMethods((prev) => prev ?? (hosted ? OPTIMISTIC_HOSTED_METHODS : null));
        setUser(null);
        setMethodsLoading(false);
        return;
      }

      const loadedMethods = methodsRes.value;
      if (meRes.status === 'rejected') {
        const msg = meRes.reason instanceof Error ? meRes.reason.message : 'Cannot reach the OmniDoc server.';
        setBackendError(msg);
        setMethods(loadedMethods);
        setUser(null);
        setMethodsLoading(false);
        return;
      }

      setBackendError(null);
      setMethods(loadedMethods);
      setUser(meRes.value);
      setMethodsLoading(false);
    })();

    api.onUnauthorized = () => setUser(null);
    return () => {
      cancelled = true;
      api.onUnauthorized = null;
    };
  }, [hosted, bootstrapNonce]);

  useEffect(() => {
    const onPop = () => {
      setSignInStep(window.location.pathname.startsWith('/signin') ? 'start' : null);
      setShowLanding(window.location.pathname.startsWith('/landing'));
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const enterApp = (u: User) => {
    setUser(u);
    setAuthError(null);
    setAuthTicket(null);
    setSignInStep(null);
    setShowLanding(false);
    if (window.location.pathname !== '/') window.history.replaceState(null, '', '/');
  };

  const signOut = async () => {
    const wasGuest = user?.kind === 'guest';
    await api.logout();
    setUser(null);
    setInitialOpenAccount(false);
    setShowLanding(false);
    setSignInStep(wasGuest ? 'start' : null);
    window.history.replaceState(null, '', wasGuest ? '/signin' : '/');
  };

  if (backendError && !methods) {
    return (
      <main className={styles.boot}>
        <section className={styles.bootCard} aria-labelledby="offline-title">
          <div className={styles.bootBrand}><BrandMark size={24} /> OmniDoc</div>
          <h1 id="offline-title">Cannot reach the OmniDoc server</h1>
          <p>{backendError}</p>
          <button type="button" className="btn btn-primary" onClick={retryConnection}>
            Retry connection
          </button>
        </section>
      </main>
    );
  }

  if (!methods) {
    return (
      <main className={styles.boot} aria-busy="true" aria-label="Loading OmniDoc">
        <div className={styles.bootBrand}>
          <BrandMark size={24} />
          <span>OmniDoc</span>
          <span className="spinner" />
        </div>
      </main>
    );
  }

  if ((methods.accounts && !user && signInStep === null) || showLanding) {
    const tryDemo = async () => {
      setDemoBusy(true);
      setDemoError(null);
      try {
        const result = await api.startGuest();
        if ('user' in result) enterApp(result.user);
      } catch (e) {
        setDemoError((e as Error).message);
      } finally {
        setDemoBusy(false);
      }
    };
    return (
      <Suspense fallback={<div className={styles.app} aria-busy="true" />}>
        <Landing
          methods={methods}
          methodsLoading={methodsLoading}
          backendError={backendError}
          onRetryConnection={retryConnection}
          signedIn={!!user}
          onOpenApp={() => {
            setShowLanding(false);
            if (window.location.pathname === '/landing') window.history.pushState(null, '', '/');
          }}
          demoBusy={demoBusy}
          demoError={demoError}
          onTryDemo={tryDemo}
          onSignIn={(step) => {
            setShowLanding(false);
            setSignInStep(step);
            window.history.pushState(null, '', '/signin');
          }}
        />
      </Suspense>
    );
  }

  if (methods.accounts && !user) {
    return (
      <Suspense fallback={<div className={styles.app} aria-busy="true" />}>
        <SignIn
          key={methodsLoading ? 'loading' : 'ready'}
          methods={methods}
          methodsLoading={methodsLoading}
          backendError={backendError}
          onRetryConnection={retryConnection}
          initialError={authError}
          initialTicket={authTicket}
          initialStep={signInStep ?? 'start'}
          onBack={() => {
            setSignInStep(null);
            setAuthError(null);
            window.history.pushState(null, '', '/');
          }}
          onSignedIn={enterApp}
        />
      </Suspense>
    );
  }

  return (
    <Suspense fallback={<div className={styles.app} aria-busy="true" />}>
      <WorkspaceShell
        user={user}
        methods={methods}
        initialOpenAccount={initialOpenAccount}
        initialLinkedProvider={initialLinkedProvider}
        onUserChange={setUser}
        onSignOut={async () => {
          setInitialOpenAccount(false);
          setInitialLinkedProvider(null);
          await signOut();
        }}
        onOpenLanding={() => {
          setShowLanding(true);
          if (window.location.pathname !== '/landing') window.history.pushState(null, '', '/landing');
        }}
      />
    </Suspense>
  );
}
