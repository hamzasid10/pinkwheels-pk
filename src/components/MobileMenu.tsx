import { Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import {
  Bell, Car, CarFront, HelpCircle, Home, LayoutDashboard, LogIn, LogOut, Menu, Moon, Settings, ShieldCheck, Sun, User, Users, History,
} from "lucide-react";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { supabase } from "@/integrations/supabase/client";
import { useMe } from "@/lib/pink";
import { useModeSwitch } from "@/components/ModeSwitch";
import { useTheme } from "@/hooks/use-theme";
import { cn } from "@/lib/utils";
import { OpenWheelLogo } from "@/components/home/OpenWheelLogo";

type Item = { label: string; to: string; icon: typeof Home; auth?: boolean };

export function MobileMenu({ className }: { className?: string }) {
  const [open, setOpen] = useState(false);
  const me = useMe();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const user = me.data;
  const driver = useQuery({
    queryKey: ["menu-driver", user?.user.id],
    enabled: !!user,
    queryFn: async () => {
      const { data } = await supabase.from("drivers").select("status").eq("user_id", user!.user.id).maybeSingle();
      return data?.status ?? null;
    },
  });
  const approved = driver.data === "approved";
  const isAdmin = user?.role === "admin";
  const modeSwitch = useModeSwitch();
  const driverMode = modeSwitch.mode === "driver";
  const { theme, toggle: toggleTheme } = useTheme();

  const items: Item[] = driverMode ? [
    { label: "Driver Home", to: "/driver", icon: LayoutDashboard, auth: true },
    { label: "Offer My Route", to: "/offer", icon: Users, auth: true },
    ...(isAdmin ? [{ label: "Admin Dashboard", to: "/admin", icon: ShieldCheck, auth: true }] : []),
    { label: "Profile & Mode", to: "/account", icon: User, auth: true },
    { label: "Driver Support", to: "/contact", icon: HelpCircle },
  ] : [
    { label: "Home", to: "/", icon: Home },
    { label: "Book a Ride", to: "/book", icon: Car, auth: true },
    { label: "My Rides", to: "/rider", icon: History, auth: true },
    { label: "Pink Pool (Shared Rides)", to: "/pool", icon: Users, auth: true },
    ...(!approved ? [{ label: "Become a Driver", to: "/driver-register", icon: CarFront, auth: true }] : []),
    ...(isAdmin ? [{ label: "Admin Dashboard", to: "/admin", icon: ShieldCheck, auth: true }] : []),
    { label: "My Profile", to: "/account", icon: User, auth: true },
    { label: "Notifications", to: "/rider", icon: Bell, auth: true },
    { label: "Help & Support", to: "/contact", icon: HelpCircle },
    { label: "Settings", to: "/account", icon: Settings, auth: true },
  ];

  function go(it: Item) {
    setOpen(false);
    if (it.auth && !user) return navigate({ to: "/auth", search: { next: it.to } });
    navigate({ to: it.to });
  }

  async function signOut() {
    setOpen(false);
    await supabase.auth.signOut();
    qc.clear();
    navigate({ to: "/" });
  }

  return (
    <>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetTrigger asChild>
          <button type="button" aria-label="Open menu"
            className={cn("grid h-10 w-10 shrink-0 place-items-center rounded-full text-foreground transition hover:bg-accent md:hidden", className)}>
            <Menu className="h-6 w-6" />
          </button>
        </SheetTrigger>
        <SheetContent side="left" className="flex w-[82vw] max-w-xs flex-col gap-0 bg-gradient-blush p-0 [&>button:first-child]:top-[calc(env(safe-area-inset-top)+1rem)]">
          <SheetHeader className="border-b bg-card/80 px-5 pb-4 pt-[calc(env(safe-area-inset-top)+1rem)] text-left">
            <SheetTitle className="flex items-center gap-2 font-display text-xl">
              <OpenWheelLogo className="text-foreground" />
            </SheetTitle>
            <p className="truncate text-xs text-muted-foreground">
              {user ? `${user.profile?.full_name || user.user.email} · ${isAdmin ? "Admin" : approved ? "Driver" : "Rider"}` : "Welcome, guest"}
            </p>
          </SheetHeader>
          <nav className="flex-1 overflow-y-auto p-3">
            <ul className="space-y-1">
              {items.map((it) => (
                <li key={it.label}>
                  <button type="button" onClick={() => go(it)}
                    className="flex w-full items-center gap-3 rounded-2xl px-3 py-3 text-left text-sm font-semibold transition hover:bg-card active:bg-accent">
                    <it.icon className="h-5 w-5 shrink-0 text-primary" /> {it.label}
                  </button>
                </li>
              ))}
            </ul>
            <div className="mt-2 border-t pt-2">
              <button type="button" onClick={toggleTheme} aria-pressed={theme === "dark"}
                className="flex w-full items-center gap-3 rounded-2xl px-3 py-3 text-left text-sm font-semibold transition hover:bg-card active:bg-accent">
                {theme === "dark" ? <Sun className="h-5 w-5 shrink-0 text-primary" /> : <Moon className="h-5 w-5 shrink-0 text-primary" />}
                Dark Mode
                <span className={cn("ml-auto h-5 w-9 rounded-full p-0.5 transition", theme === "dark" ? "bg-primary" : "bg-input")}>
                  <span className={cn("block h-4 w-4 rounded-full bg-card shadow-sm transition-transform", theme === "dark" && "translate-x-4")} />
                </span>
              </button>
            </div>
          </nav>
          <div className="border-t bg-card/80 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            {user ? (
              <button type="button" onClick={signOut} className="flex w-full items-center gap-3 rounded-2xl px-3 py-3 text-sm font-semibold text-destructive hover:bg-accent">
                <LogOut className="h-5 w-5" /> Sign Out
              </button>
            ) : (
              <Link to="/auth" onClick={() => setOpen(false)} className="flex w-full items-center gap-3 rounded-2xl bg-primary px-3 py-3 text-sm font-semibold text-primary-foreground">
                <LogIn className="h-5 w-5" /> Sign In
              </Link>
            )}
            {user && (
              <button
                type="button"
                disabled={modeSwitch.loading || modeSwitch.busy}
                aria-busy={modeSwitch.busy}
                onClick={() => {
                  setOpen(false);
                  void modeSwitch.switchTo(driverMode ? "passenger" : "driver");
                }}
                className="mt-2 flex min-h-14 w-full items-center justify-center gap-3 rounded-2xl bg-primary px-4 py-3.5 text-center text-lg font-bold text-primary-foreground shadow-card transition hover:bg-primary/90 active:scale-[0.98] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:pointer-events-none disabled:opacity-50"
              >
                {driverMode ? <Car className="h-6 w-6 shrink-0" /> : <CarFront className="h-6 w-6 shrink-0" />}
                {driverMode ? "Passenger Mode" : "Driver Mode"}
              </button>
            )}
          </div>
        </SheetContent>
      </Sheet>
      {modeSwitch.ui}
    </>
  );
}
