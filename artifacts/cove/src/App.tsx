import { Suspense, useEffect, type ReactNode } from "react";
import { QueryClientProvider } from "@tanstack/react-query";
import { queryClient } from "@/lib/query-client";
import { isNetworkError } from "@/lib/offline-cache";
import { AuthShow, CatalystSignIn, SessionBridge } from "@/lib/auth";
import { CatalystBounceRoute } from "@/components/catalyst-bounce";
import { Route, Switch, Redirect, useLocation, Router as WouterRouter } from "wouter";
import { useGetMe, getGetMeQueryKey } from "@workspace/api-client-react";
import { DefaultFallback, ErrorBoundary, type ErrorFallbackProps } from "@/components/error-boundary";
import { ChunkLoadError } from "@/lib/chunk-recovery";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AppShell } from "@/components/shell";
import { CoveMark } from "@/components/common";
import { AppearanceProvider } from "@/lib/appearance";
import RecoverPage from "@/pages/recover";
import NotFound from "@/pages/not-found";
import HomePage from "@/pages/home";
import SpotlightPage from "@/pages/spotlight-page";
import { prefetchWhenIdle } from "@/lib/idle-prefetch";
import {
  pageLoaders, LibraryPage, InboxPage, CollectionsPage, CollectionDetailPage, RediscoverPage, HealthPage, AssistantPage, RestorePage, ImportPage, SettingsPage,
  VaultPage, VaultUserPage, VaultAuditPage, VaultBookmarksPage,
} from "@/lib/lazy-pages";
import { LandingPage, WelcomePage, SharedGroupPage, AuthFrame } from "@/pages/public";

const basePath = import.meta.env.BASE_URL.replace(/\/$/, "");

function SignInPage() {
  return <AuthFrame anchored><CatalystSignIn /></AuthFrame>;
}

function Splash() {
  return <div className="flex min-h-[100dvh] items-center justify-center"><CoveMark size={44} className="animate-pulse" /></div>;
}

/** Content-area loading state while a page's script arrives. Not Splash: that fills the viewport and would make the content area scroll. */
function PageFallback() {
  return <div data-testid="page-fallback" className="flex min-h-[50vh] items-center justify-center"><CoveMark size={44} className="animate-pulse" /></div>;
}

/** Once the app has drawn and the browser is idle, fetch every page's script, so the service worker has them for offline. Signed-in app only. */
function PrefetchPages() {
  useEffect(() => { prefetchWhenIdle(pageLoaders); }, []);
  return null;
}

/** A page whose script failed to load stays failed (React keeps the rejection), so "Try again" for it reloads the tab. */
function PageError({ error, resetError }: ErrorFallbackProps) {
  return <DefaultFallback error={error} resetError={error instanceof ChunkLoadError ? () => window.location.reload() : resetError} />;
}

/** A lazy page that is still loading shows the fallback; one whose script fails to load reaches the error boundary. */
function RoutedErrorBoundary({ children }: { children: ReactNode }) {
  const [location] = useLocation();
  return <ErrorBoundary resetKey={location} FallbackComponent={PageError}><Suspense fallback={<PageFallback />}>{children}</Suspense></ErrorBoundary>;
}

function SuperOnly({ children }: { children: ReactNode }) {
  const { data: me, isLoading } = useGetMe();
  if (isLoading) return null;
  if (!me?.isSuperadmin) return <Redirect to="/home" />;
  return <>{children}</>;
}

/** Signed in + activated → app; signed in + not activated → /welcome. */
function ActivatedGate({ children }: { children: (activated: boolean) => ReactNode }) {
  const { data: me, isLoading, isError, error } = useGetMe({ query: { queryKey: getGetMeQueryKey(), retry: false } });
  if (isLoading) return <Splash />;
  // A failed request that never got an answer (offline) must not read as "not activated"; the copy of /api/me is still good.
  return <>{children(!!me?.activated && (!isError || isNetworkError(error)))}</>;
}

function ProtectedApp() {
  return (
    <>
      <AuthShow when="signed-out"><Splash /><SessionBridge fallback="/sign-in" /></AuthShow>
      <AuthShow when="signed-in">
        <ActivatedGate>
          {(ok) => ok ? (
            <AppearanceProvider enabled>
              <PrefetchPages />
              <AppShell>
                <RoutedErrorBoundary>
                  <Switch>
                    <Route path="/home" component={HomePage} />
                    <Route path="/inbox" component={InboxPage} />
                    <Route path="/library" component={LibraryPage} />
                    <Route path="/collections" component={CollectionsPage} />
                    <Route path="/collections/:id" component={CollectionDetailPage} />
                    <Route path="/rediscover" component={RediscoverPage} />
                    <Route path="/health" component={HealthPage} />
                    <Route path="/assistant" component={AssistantPage} />
                    <Route path="/restore" component={RestorePage} />
                    <Route path="/import" component={ImportPage} />
                    <Route path="/settings" component={SettingsPage} />
                    <Route path="/vault"><SuperOnly><VaultPage /></SuperOnly></Route>
                    <Route path="/vault/bookmarks/:sel?"><SuperOnly><VaultBookmarksPage /></SuperOnly></Route>
                    <Route path="/vault/audit"><SuperOnly><VaultAuditPage /></SuperOnly></Route>
                    <Route path="/vault/users/:id"><SuperOnly><VaultUserPage /></SuperOnly></Route>
                    <Route component={NotFound} />
                  </Switch>
                </RoutedErrorBoundary>
              </AppShell>
            </AppearanceProvider>
          ) : <Redirect to="/welcome" />}
        </ActivatedGate>
      </AuthShow>
    </>
  );
}

function HomeRedirect() {
  return (
    <>
      <AuthShow when="signed-in"><Redirect to="/home" /></AuthShow>
      <AuthShow when="signed-out"><LandingPage /></AuthShow>
    </>
  );
}

function Welcome() {
  return (
    <>
      <AuthShow when="signed-in">
        <ActivatedGate>{(ok) => ok ? <Redirect to="/home" /> : <WelcomePage />}</ActivatedGate>
      </AuthShow>
      <AuthShow when="signed-out"><Redirect to="/sign-in" /></AuthShow>
    </>
  );
}

function SpotlightRoute() {
  return (
    <>
      <AuthShow when="signed-out"><Redirect to="/sign-in?next=/spotlight" /></AuthShow>
      <AuthShow when="signed-in"><SpotlightPage /></AuthShow>
    </>
  );
}

function AppRoutes() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <Switch>
          <Route path="/" component={HomeRedirect} />
          <Route path="/recover" component={RecoverPage} />
          <Route path="/sign-in/*?" component={SignInPage} />
          <Route path="/sign-up/*?"><Redirect to="/sign-in" /></Route>
          <Route path="/__catalyst/*?">{(p) => <CatalystBounceRoute path={`/__catalyst/${p["*"] ?? ""}`} />}</Route>
          <Route path="/accounts/*?">{(p) => <CatalystBounceRoute path={`/accounts/${p["*"] ?? ""}`} />}</Route>
          <Route path="/welcome" component={Welcome} />
          <Route path="/invite/:code"><Redirect to="/sign-in" /></Route>
          <Route path="/s/:slug" component={SharedGroupPage} />
          <Route path="/spotlight" component={SpotlightRoute} />
          <Route component={ProtectedApp} />
        </Switch>
        <Toaster position="bottom-right" />
      </TooltipProvider>
    </QueryClientProvider>
  );
}

function App() {
  return (
    <WouterRouter base={basePath}>
      <AppRoutes />
    </WouterRouter>
  );
}

export default App;
