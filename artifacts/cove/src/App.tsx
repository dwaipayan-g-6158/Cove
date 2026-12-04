import { useEffect, useRef, type ReactNode } from "react";
import { QueryClient, QueryClientProvider, useQueryClient } from "@tanstack/react-query";
import { ClerkProvider, SignIn, SignUp, useClerk } from "@clerk/react";
import { AuthShow, DEV_AUTH } from "@/lib/auth";
import { publishableKeyFromHost } from "@clerk/react/internal";
import { shadcn } from "@clerk/themes";
import { Route, Switch, Redirect, useLocation, Router as WouterRouter } from "wouter";
import { useGetMe, getGetMeQueryKey } from "@workspace/api-client-react";
import { ErrorBoundary } from "@/components/error-boundary";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AppShell } from "@/components/shell";
import { CoveMark } from "@/components/common";
import { AppearanceProvider } from "@/lib/appearance";
import { clearSpotlightIndex } from "@/lib/spotlight-cache";
import NotFound from "@/pages/not-found";
import HomePage from "@/pages/home";
import LibraryPage from "@/pages/library";
import InboxPage from "@/pages/inbox";
import { CollectionsPage, CollectionDetailPage } from "@/pages/collections";
import RediscoverPage from "@/pages/rediscover";
import HealthPage from "@/pages/health";
import AssistantPage from "@/pages/assistant";
import RestorePage from "@/pages/restore";
import ImportPage from "@/pages/import";
import SettingsPage from "@/pages/settings";
import SpotlightPage from "@/pages/spotlight-page";
import { VaultPage, VaultUserPage, VaultAuditPage } from "@/pages/vault";
import { LandingPage, WelcomePage, InvitePage, SharedGroupPage, AuthFrame } from "@/pages/public";

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } } });

const clerkPubKey = publishableKeyFromHost(window.location.hostname, import.meta.env.VITE_CLERK_PUBLISHABLE_KEY);
const clerkProxyUrl = import.meta.env.VITE_CLERK_PROXY_URL;
const basePath = import.meta.env.BASE_URL.replace(/\/$/, "");

function stripBase(path: string): string {
  return basePath && path.startsWith(basePath) ? path.slice(basePath.length) || "/" : path;
}

if (!clerkPubKey && !DEV_AUTH) throw new Error("Missing VITE_CLERK_PUBLISHABLE_KEY in .env file");

const clerkAppearance = {
  theme: shadcn,
  cssLayerName: "clerk",
  options: {
    logoPlacement: "inside" as const,
    logoLinkUrl: basePath || "/",
    logoImageUrl: `${window.location.origin}${basePath}/logo.svg`,
  },
  variables: {
    colorPrimary: "hsl(184 62% 30%)",
    colorForeground: "hsl(204 42% 14%)",
    colorMutedForeground: "hsl(204 16% 38%)",
    colorDanger: "hsl(354 62% 46%)",
    colorBackground: "hsl(36 40% 98%)",
    colorInput: "hsl(36 30% 99%)",
    colorInputForeground: "hsl(204 42% 14%)",
    colorNeutral: "hsl(204 42% 14%)",
    fontFamily: "'Geist', system-ui, sans-serif",
    borderRadius: "0.75rem",
  },
  elements: {
    rootBox: "w-full flex justify-center",
    cardBox: "bg-[hsl(36_40%_98%/0.88)] backdrop-blur-2xl rounded-3xl w-[440px] max-w-full overflow-hidden shadow-xl ring-1 ring-[hsl(204_30%_80%/0.6)]",
    card: "!shadow-none !border-0 !bg-transparent !rounded-none",
    footer: "!shadow-none !border-0 !bg-transparent !rounded-none",
    headerTitle: "font-['Bricolage_Grotesque'] text-2xl font-semibold text-[hsl(204_42%_14%)]",
    headerSubtitle: "text-[hsl(204_16%_38%)]",
    socialButtonsBlockButtonText: "text-[hsl(204_42%_14%)] font-medium",
    formFieldLabel: "text-[hsl(204_42%_14%)] font-medium",
    footerActionLink: "text-[hsl(184_62%_30%)] font-medium",
    footerActionText: "text-[hsl(204_16%_38%)]",
    dividerText: "text-[hsl(204_16%_38%)]",
    identityPreviewEditButton: "text-[hsl(184_62%_30%)]",
    formFieldSuccessText: "text-[hsl(152_38%_30%)]",
    alertText: "text-[hsl(204_42%_14%)]",
    logoBox: "justify-center",
    logoImage: "h-11 w-11",
    socialButtonsBlockButton: "bg-[hsl(36_30%_99%)] border border-[hsl(204_24%_86%)] rounded-xl",
    formButtonPrimary: "bg-[hsl(184_62%_30%)] text-[hsl(36_40%_98%)] rounded-xl h-10",
    formFieldInput: "bg-[hsl(36_30%_99%)] border border-[hsl(204_24%_86%)] rounded-xl text-[hsl(204_42%_14%)]",
    footerAction: "justify-center",
    dividerLine: "bg-[hsl(204_24%_86%)]",
    alert: "bg-[hsl(22_92%_94%)] border border-[hsl(22_70%_80%)] rounded-xl",
    otpCodeFieldInput: "border border-[hsl(204_24%_80%)] rounded-lg text-[hsl(204_42%_14%)]",
    formFieldRow: "gap-3",
    main: "gap-5",
  },
};

function SignInPage() {
  return <AuthFrame><SignIn routing="path" path={`${basePath}/sign-in`} signUpUrl={`${basePath}/sign-up`} /></AuthFrame>;
}
function SignUpPage() {
  return <AuthFrame><SignUp routing="path" path={`${basePath}/sign-up`} signInUrl={`${basePath}/sign-in`} forceRedirectUrl={`${basePath}/welcome`} /></AuthFrame>;
}

function ClerkQueryClientCacheInvalidator() {
  const { addListener } = useClerk();
  const qc = useQueryClient();
  const prevUserIdRef = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    const unsubscribe = addListener(({ user }) => {
      const userId = user?.id ?? null;
      if (prevUserIdRef.current !== undefined && prevUserIdRef.current !== userId) {
        qc.clear();
        clearSpotlightIndex();
      }
      prevUserIdRef.current = userId;
    });
    return unsubscribe;
  }, [addListener, qc]);
  return null;
}

function Splash() {
  return <div className="flex min-h-[100dvh] items-center justify-center"><CoveMark size={44} className="animate-pulse" /></div>;
}

function RoutedErrorBoundary({ children }: { children: ReactNode }) {
  const [location] = useLocation();
  return <ErrorBoundary resetKey={location}>{children}</ErrorBoundary>;
}

function SuperOnly({ children }: { children: ReactNode }) {
  const { data: me, isLoading } = useGetMe();
  if (isLoading) return null;
  if (!me?.isSuperadmin) return <Redirect to="/home" />;
  return <>{children}</>;
}

/** Signed in + activated → app; signed in + not activated → /welcome. */
function ActivatedGate({ children }: { children: (activated: boolean) => ReactNode }) {
  const { data: me, isLoading, isError } = useGetMe({ query: { queryKey: getGetMeQueryKey(), retry: false } });
  if (isLoading) return <Splash />;
  return <>{children(!isError && !!me?.activated)}</>;
}

function ProtectedApp() {
  return (
    <>
      <AuthShow when="signed-out"><Redirect to="/sign-in" /></AuthShow>
      <AuthShow when="signed-in">
        <ActivatedGate>
          {(ok) => ok ? (
            <AppearanceProvider enabled>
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
        <ActivatedGate>{(ok) => ok ? <Redirect to="/home" /> : <WelcomePage signedIn />}</ActivatedGate>
      </AuthShow>
      <AuthShow when="signed-out"><WelcomePage signedIn={false} /></AuthShow>
    </>
  );
}

function SpotlightRoute() {
  return (
    <>
      <AuthShow when="signed-out"><Redirect to="/sign-in" /></AuthShow>
      <AuthShow when="signed-in"><SpotlightPage /></AuthShow>
    </>
  );
}

function ClerkProviderWithRoutes() {
  const [, setLocation] = useLocation();
  return (
    <ClerkProvider
      publishableKey={clerkPubKey}
      proxyUrl={clerkProxyUrl}
      appearance={clerkAppearance}
      signInUrl={`${basePath}/sign-in`}
      signUpUrl={`${basePath}/sign-up`}
      localization={{
        signIn: { start: { title: "Back to the cove", subtitle: "Sign in to your harbor of saved links" } },
        signUp: { start: { title: "Moor your boat", subtitle: "Create your account, then redeem your invite" } },
      }}
      routerPush={(to) => setLocation(stripBase(to))}
      routerReplace={(to) => setLocation(stripBase(to), { replace: true })}
    >
      <AppRoutes withClerk />
    </ClerkProvider>
  );
}

function AppRoutes({ withClerk }: { withClerk?: boolean }) {
  return (
    <QueryClientProvider client={queryClient}>
      {withClerk && <ClerkQueryClientCacheInvalidator />}
      <TooltipProvider>
        <Switch>
          <Route path="/" component={HomeRedirect} />
          {DEV_AUTH ? (
            <Route path="/sign-in/*?"><Redirect to="/home" /></Route>
          ) : (
            <Route path="/sign-in/*?" component={SignInPage} />
          )}
          {DEV_AUTH ? (
            <Route path="/sign-up/*?"><Redirect to="/home" /></Route>
          ) : (
            <Route path="/sign-up/*?" component={SignUpPage} />
          )}
          <Route path="/welcome" component={Welcome} />
          <Route path="/invite/:code" component={InvitePage} />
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
      {DEV_AUTH ? <AppRoutes /> : <ClerkProviderWithRoutes />}
    </WouterRouter>
  );
}

export default App;
