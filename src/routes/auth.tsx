import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { z } from "zod";
import { toast } from "sonner";
import { Car, Eye, EyeOff, User } from "lucide-react";
import { AuthArtwork } from "@/components/AuthArtwork";
import { GoogleSignInButton } from "@/components/GoogleSignInButton";
import { AppleSignInButton } from "@/components/AppleSignInButton";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { lovable } from "@/integrations/lovable";
import { isAppleSignInCancelled, isNativeAppleSignInAvailable, signInWithApple } from "@/lib/native/apple-sign-in";
import { isGoogleSignInCancelled, isNativeGoogleSignInAvailable, isNativeIOS, signInWithGoogle } from "@/lib/native/google-sign-in";
import { cn } from "@/lib/utils";
import { oauthReturnPath } from "@/lib/oauth-return-path";
import { COUNTRY_CODES, OtpVerify, otpErrorMessage, toE164 } from "@/components/OtpVerify";

async function startSocialLogin(provider: "google" | "apple", redirectTo: string) {
  const queryParams = provider === "google" ? { prompt: "select_account" } : undefined;
  const url = import.meta.env["VITE_SUPABASE_URL"];
  if (url?.replace(/\/+$/, "") === "https://vdvigmaqvjtxvtttldwf.supabase.co") {
    const { data, error } = await supabase.auth.signInWithOAuth({
      provider,
      options: { redirectTo, queryParams },
    });
    return { error: error ?? (data?.url ? null : new Error("Missing OAuth URL")), redirected: !!data?.url };
  }
  const result = await lovable.auth.signInWithOAuth(provider, {
    redirect_uri: redirectTo,
    extraParams: queryParams,
  });
  return { error: result.error, redirected: result.redirected };
}

export const Route = createFileRoute("/auth")({
  validateSearch: (s: Record<string, unknown>): { role?: "driver"; next?: string } => {
    const next = oauthReturnPath(s["next"]);
    return { ...(s["role"] === "driver" ? { role: "driver" as const } : {}), ...(next !== "/" ? { next } : {}) };
  },
  head: () => ({
    meta: [
      { title: "Sign in — Pink Wheel" },
      { name: "description", content: "Sign in or create your Pink Wheel rider or driver account with a one-time code." },
      { property: "og:title", content: "Sign in — Pink Wheel" },
      { property: "og:description", content: "Join Pink Wheel as a rider or a driver." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AuthPage,
});

type Mode = "signin" | "signup" | "password" | "forgot";
type OtpKind = "signup" | "email" | "recovery";
const emailSchema = z.string().trim().email("Enter a valid email address").max(255);
const authInputClass = "h-12 rounded-xl border-input bg-card px-4 text-base font-normal shadow-none placeholder:text-muted-foreground/70 focus-visible:ring-2";
const authLabelClass = "mb-1.5 block text-[13px] font-medium text-foreground";

function AuthPage() {
  const { role: initialRole, next } = Route.useSearch();
  const navigate = useNavigate();
  const goNext = () => (next ? window.location.assign(next) : navigate({ to: "/dashboard" }));
  const [mode, setMode] = useState<Mode>(initialRole ? "signup" : "password");
  const [role, setRole] = useState<"rider" | "driver">(initialRole ?? "rider");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [cc, setCc] = useState("+92");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [newPass, setNewPass] = useState("");
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [step, setStep] = useState<"form" | "otp" | "newpass">("form");
  const [target, setTarget] = useState("");
  const [otpKind, setOtpKind] = useState<OtpKind>("email");
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      if (data.session && step === "form") goNext();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navigate]);

  const redirectTo = () => (next ? new URL(next, window.location.origin).href : `${window.location.origin}/dashboard`);

  async function resend(kind: OtpKind, dest: string) {
    if (kind === "recovery") {
      const { error } = await supabase.auth.resetPasswordForEmail(dest, { redirectTo: `${window.location.origin}/reset-password` });
      if (error) throw error;
    } else if (kind === "signup") {
      const { error } = await supabase.auth.resend({ type: "signup", email: dest, options: { emailRedirectTo: redirectTo() } });
      if (error) throw error;
    } else {
      const { error } = await supabase.auth.signInWithOtp({ email: dest, options: { shouldCreateUser: false, emailRedirectTo: redirectTo() } });
      if (error) throw error;
    }
  }

  function toOtp(kind: OtpKind, dest: string) {
    setOtpKind(kind);
    setTarget(dest);
    setStep("otp");
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    try {
      const r = emailSchema.safeParse(email);
      if (!r.success) throw new Error(r.error.issues[0]?.message);
      const dest = r.data.toLowerCase();
      if (mode === "password") {
        const { error } = await supabase.auth.signInWithPassword({ email: dest, password });
        if (error) {
          if (error.message.toLowerCase().includes("not confirmed")) {
            await resend("signup", dest);
            toast.info("Please verify your email first — we sent you a new code.");
            return toOtp("signup", dest);
          }
          throw new Error(error.message.toLowerCase().includes("invalid") ? "Wrong email or password." : error.message);
        }
        return goNext();
      }
      if (mode === "signup") {
        if (name.trim().length < 2) throw new Error("Enter your full name");
        const p = toE164(cc, phone);
        if (!p) throw new Error("Enter a valid phone number, e.g. 300 1234567");
        if (password.length < 8) throw new Error("Password must be at least 8 characters");
        const { data, error } = await supabase.auth.signUp({
          email: dest, password,
          options: { emailRedirectTo: redirectTo(), data: { full_name: name.trim(), role, phone: p } },
        });
        if (error) throw error;
        if (data.user && data.user.identities?.length === 0) throw new Error("An account with this email already exists. Please sign in.");
        return toOtp("signup", dest);
      }
      if (mode === "forgot") {
        await resend("recovery", dest);
        return toOtp("recovery", dest);
      }
      await resend("email", dest);
      toOtp("email", dest);
    } catch (err) {
      toast.error(otpErrorMessage(err));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  async function verify(code: string) {
    const { error } = await supabase.auth.verifyOtp({ email: target, token: code, type: otpKind });
    if (error) throw error;
    if (otpKind === "recovery") return setStep("newpass");
    toast.success("Email verified!");
    goNext();
  }

  async function savePassword(e: React.FormEvent) {
    e.preventDefault();
    if (newPass.length < 8) return toast.error("Password must be at least 8 characters");
    setBusy(true);
    const { error } = await supabase.auth.updateUser({ password: newPass });
    setBusy(false);
    if (error) return toast.error(otpErrorMessage(error));
    toast.success("Password updated");
    navigate({ to: "/dashboard" });
  }

  async function socialSignIn(provider: "google" | "apple") {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    const googleProvider = provider === "google";
    try {
      if (isNativeIOS()) {
        if (googleProvider) {
          if (!isNativeGoogleSignInAvailable()) {
            toast.info("Please update Pink Wheel to use Google sign-in.");
            return;
          }
          await signInWithGoogle();
        } else {
          if (!isNativeAppleSignInAvailable()) {
            toast.info("Please update Pink Wheel to use Apple sign-in.");
            return;
          }
          await signInWithApple();
        }
      } else {
        const redirectTo = window.location.origin + "/auth" + (next ? `?next=${encodeURIComponent(next)}` : "");
        const r = await startSocialLogin(provider, redirectTo);
        if (r.error) throw r.error;
        if (r.redirected) return;
      }
      return goNext();
    } catch (error) {
      if (googleProvider ? isGoogleSignInCancelled(error) : isAppleSignInCancelled(error)) return;
      toast.error(googleProvider ? "Google sign-in failed" : "Apple sign-in is unavailable. Please use Google or email for now.");
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  const google = () => socialSignIn("google");
  const apple = () => socialSignIn("apple");

  const title = { signin: "Sign in with a code", signup: "Create account", password: "Welcome", forgot: "Reset password" }[mode];

  return (
    <main className="min-h-svh bg-secondary font-sans">
      <div className="mx-auto min-h-svh w-full max-w-md bg-card sm:my-8 sm:min-h-0 sm:overflow-hidden sm:rounded-[28px]">
        <AuthArtwork showLogo={mode !== "password" && mode !== "signin"} />
        <section
          aria-labelledby="auth-title"
          className="relative z-10 -mt-5 min-h-[calc(100svh-200px)] rounded-t-[28px] bg-card px-6 pb-[max(2rem,env(safe-area-inset-bottom))] pt-7 sm:min-h-0"
        >
          {step === "otp" ? (
            <OtpVerify
              target={target}
              onVerify={verify}
              onResend={() => resend(otpKind, target)}
              onChange={() => setStep("form")}
              changeLabel="Change email"
              presentation="auth"
            />
          ) : (
            <>
              <div className="text-center">
                <h1 id="auth-title" className="font-sans text-[28px] leading-tight font-semibold tracking-normal">
                  {step === "newpass" ? "Choose a new password" : title}
                </h1>
                <p className="mt-2 text-sm font-normal text-muted-foreground">
                  {step === "newpass"
                    ? "Use at least 8 characters for your new password."
                    : mode === "forgot"
                      ? "Enter your email and we’ll send you a recovery code."
                      : "Pink Wheel is for women only."}
                </p>
              </div>

              {step === "newpass" ? (
                <form onSubmit={savePassword} className="mt-7 space-y-5">
                  <div>
                    <Label htmlFor="new-password" className={authLabelClass}>New password</Label>
                    <div className="relative">
                      <Input
                        id="new-password"
                        type={showNewPassword ? "text" : "password"}
                        autoComplete="new-password"
                        minLength={8}
                        enterKeyHint="done"
                        value={newPass}
                        onChange={(e) => setNewPass(e.target.value)}
                        required
                        className={cn(authInputClass, "pr-12")}
                      />
                      <button
                        type="button"
                        aria-label={showNewPassword ? "Hide new password" : "Show new password"}
                        aria-pressed={showNewPassword}
                        onClick={() => setShowNewPassword((visible) => !visible)}
                        className="absolute right-1.5 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full text-muted-foreground transition hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        {showNewPassword ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
                      </button>
                    </div>
                  </div>
                  <Button type="submit" variant="auth" className="h-12 w-full text-sm font-semibold" disabled={busy}>
                    {busy ? "Saving…" : "Save password"}
                  </Button>
                </form>
              ) : (
                <>
                  {mode === "signup" && (
                    <div className="mt-6 grid grid-cols-2 gap-2 rounded-xl bg-secondary p-1" aria-label="Account type">
                      {(["rider", "driver"] as const).map((r) => (
                        <button
                          key={r}
                          type="button"
                          aria-pressed={role === r}
                          onClick={() => setRole(r)}
                          className={cn(
                            "flex h-11 items-center justify-center gap-2 rounded-[10px] border text-sm font-medium transition focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring",
                            role === r ? "border-primary bg-card text-foreground" : "border-transparent text-muted-foreground",
                          )}
                        >
                          {r === "rider" ? <User className="h-4 w-4" aria-hidden="true" /> : <Car className="h-4 w-4" aria-hidden="true" />}
                          I'm a {r}
                        </button>
                      ))}
                    </div>
                  )}

                  <form onSubmit={submit} className="mt-6 space-y-4">
                    {mode === "signup" && (
                      <div>
                        <Label htmlFor="signup-name" className={authLabelClass}>Full name</Label>
                        <Input
                          id="signup-name"
                          autoComplete="name"
                          enterKeyHint="next"
                          placeholder="Your full name"
                          value={name}
                          onChange={(e) => setName(e.target.value)}
                          maxLength={100}
                          required
                          className={authInputClass}
                        />
                      </div>
                    )}
                    <div>
                      <Label htmlFor="auth-email" className={authLabelClass}>Email</Label>
                      <Input
                        id="auth-email"
                        type="email"
                        inputMode="email"
                        autoComplete="email"
                        autoCapitalize="none"
                        spellCheck={false}
                        enterKeyHint={mode === "forgot" ? "go" : "next"}
                        placeholder="you@example.com"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        required
                        className={authInputClass}
                      />
                    </div>
                    {mode === "signup" && (
                      <div>
                        <Label htmlFor="signup-phone" className={authLabelClass}>Phone number</Label>
                        <div className="grid grid-cols-[96px_minmax(0,1fr)] gap-2">
                          <select
                            value={cc}
                            onChange={(e) => setCc(e.target.value)}
                            aria-label="Country code"
                            className="h-12 rounded-xl border border-input bg-card px-2 text-base font-normal text-foreground shadow-none focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            {COUNTRY_CODES.map((c) => <option key={c.code} value={c.code}>{c.label}</option>)}
                          </select>
                          <Input
                            id="signup-phone"
                            type="tel"
                            inputMode="tel"
                            autoComplete="tel-national"
                            enterKeyHint="next"
                            placeholder="300 1234567"
                            value={phone}
                            onChange={(e) => setPhone(e.target.value)}
                            required
                            className={authInputClass}
                          />
                        </div>
                      </div>
                    )}
                    {(mode === "password" || mode === "signup") && (
                      <div>
                        <Label htmlFor="auth-password" className={authLabelClass}>Password</Label>
                        <div className="relative">
                          <Input
                            id="auth-password"
                            type={showPassword ? "text" : "password"}
                            autoComplete={mode === "signup" ? "new-password" : "current-password"}
                            minLength={mode === "signup" ? 8 : undefined}
                            enterKeyHint="go"
                            placeholder={mode === "signup" ? "At least 8 characters" : "Your password"}
                            aria-describedby={mode === "signup" ? "signup-password-hint" : undefined}
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            required
                            className={cn(authInputClass, "pr-12")}
                          />
                          <button
                            type="button"
                            aria-label={showPassword ? "Hide password" : "Show password"}
                            aria-pressed={showPassword}
                            onClick={() => setShowPassword((visible) => !visible)}
                            className="absolute right-1.5 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full text-muted-foreground transition hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            {showPassword ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
                          </button>
                        </div>
                        {mode === "signup" && <p id="signup-password-hint" className="mt-1.5 text-xs font-normal text-muted-foreground">Must be at least 8 characters.</p>}
                      </div>
                    )}
                    <Button type="submit" variant="auth" className="h-12 w-full text-sm font-semibold" disabled={busy}>
                      {busy ? "Please wait…" : mode === "password" ? "Sign in" : mode === "signup" ? "Create account" : mode === "forgot" ? "Send reset code" : "Send code"}
                    </Button>
                  </form>

                  {mode === "password" && (
                    <div className="mt-3 flex items-center justify-between gap-3 text-xs">
                      <button type="button" className="min-h-10 font-medium text-primary" onClick={() => setMode("signin")}>Email me a code instead</button>
                      <button type="button" className="min-h-10 shrink-0 font-medium text-primary" onClick={() => setMode("forgot")}>Forgot password?</button>
                    </div>
                  )}
                  {mode === "signin" && (
                    <div className="mt-3 text-center text-xs">
                      <button type="button" className="min-h-10 font-medium text-primary" onClick={() => setMode("password")}>Use password instead</button>
                    </div>
                  )}
                  {mode === "forgot" && (
                    <div className="mt-3 text-center text-xs">
                      <button type="button" className="min-h-10 font-medium text-primary" onClick={() => setMode("password")}>Back to sign in</button>
                    </div>
                  )}

                  {mode !== "forgot" && (
                    <>
                      <div className="my-5 flex items-center gap-3 text-xs font-normal text-muted-foreground"><span className="h-px flex-1 bg-border" />or<span className="h-px flex-1 bg-border" /></div>
                      <div className="space-y-3">
                        <AppleSignInButton onContinue={apple} disabled={busy} />
                        <GoogleSignInButton onContinue={google} disabled={busy} />
                      </div>
                      {mode === "signup" && role === "driver" && (
                        <p className="mt-3 text-center text-xs font-normal leading-5 text-muted-foreground">Apple and Google sign-up create a rider account. Use email to register as a driver.</p>
                      )}
                    </>
                  )}

                  <p className="mt-5 text-center text-xs font-normal leading-5 text-muted-foreground">
                    By continuing, you agree to our <Link to="/terms" className="font-medium text-foreground underline-offset-4 hover:underline">Terms</Link> and <Link to="/privacy" className="font-medium text-foreground underline-offset-4 hover:underline">Privacy Policy</Link>.
                  </p>
                  <p className="mt-4 text-center text-sm font-normal text-muted-foreground">
                    {mode === "signup" ? "Already have an account?" : mode === "forgot" ? "Remember your password?" : "New to Pink Wheel?"}{" "}
                    <button type="button" className="min-h-10 font-semibold text-primary" onClick={() => setMode(mode === "signup" || mode === "forgot" ? "password" : "signup")}>
                      {mode === "signup" || mode === "forgot" ? "Sign in" : "Create account"}
                    </button>
                  </p>
                </>
              )}
            </>
          )}
        </section>
      </div>
    </main>
  );
}
