// One-off: replace Clerk wiring in the web app's App.tsx with Catalyst sign-in.
import fs from "node:fs";
const f = new URL("../artifacts/cove/src/App.tsx", import.meta.url);
let s = fs.readFileSync(f, "utf8").replace(/\r\n/g, "\n");
const rep = (a, b) => { if (!s.includes(a)) throw new Error("missing: " + a.slice(0, 60)); s = s.replace(a, b); };
const cut = (a, b) => { const i = s.indexOf(a), j = s.indexOf(b, i); if (i < 0 || j < 0) throw new Error("cut: " + a); s = s.slice(0, i) + s.slice(j); };

rep('import { useEffect, useRef, type ReactNode } from "react";', 'import { type ReactNode } from "react";');
rep("import { QueryClient, QueryClientProvider, useQueryClient } from", "import { QueryClient, QueryClientProvider } from");
rep('import { ClerkProvider, SignIn, SignUp, useClerk } from "@clerk/react";\n', "");
rep('import { AuthShow, DEV_AUTH } from "@/lib/auth";', 'import { AuthShow, CatalystSignIn } from "@/lib/auth";\nimport { CatalystBounceRoute } from "@/components/catalyst-bounce";');
rep('import { publishableKeyFromHost } from "@clerk/react/internal";\n', "");
rep('import { shadcn } from "@clerk/themes";\n', "");
rep('import { clearSpotlightIndex } from "@/lib/spotlight-cache";\n', "");
cut("const clerkPubKey", "const basePath");
cut("function stripBase", "function SignInPage");
s = s.replace(/function SignInPage\(\) \{[\s\S]*?\nfunction Splash/, "function SignInPage() {\n  return <AuthFrame><CatalystSignIn /></AuthFrame>;\n}\n\nfunction Splash");
cut("function ClerkProviderWithRoutes", "function AppRoutes");
rep("function AppRoutes({ withClerk }: { withClerk?: boolean }) {", "function AppRoutes() {");
rep("      {withClerk && <ClerkQueryClientCacheInvalidator />}\n", "");
s = s.replace(/          \{DEV_AUTH \? \(\n            <Route path="\/sign-in[\s\S]*?<Route path="\/sign-up[\s\S]*?\)\}\n/,
  '          <Route path="/sign-in/*?" component={SignInPage} />\n' +
  '          <Route path="/sign-up/*?"><Redirect to="/welcome" /></Route>\n' +
  '          <Route path="/__catalyst/*?">{(p) => <CatalystBounceRoute path={`/__catalyst/${p["*"] ?? ""}`} />}</Route>\n' +
  '          <Route path="/accounts/*?">{(p) => <CatalystBounceRoute path={`/accounts/${p["*"] ?? ""}`} />}</Route>\n');
rep("{DEV_AUTH ? <AppRoutes /> : <ClerkProviderWithRoutes />}", "<AppRoutes />");
fs.writeFileSync(f, s);
console.log("clerk left:", /clerk/i.test(s));
