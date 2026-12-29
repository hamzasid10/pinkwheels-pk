import { useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

type InstallPrompt = Event & { prompt: () => Promise<void> };
type InstallWindow = Window & { __pwInstall?: InstallPrompt | null };

/** Opens the browser's own install prompt when it offers one, otherwise explains how to add the app. */
export function GetAppButton({ className, label = "Get the App" }: { className?: string; label?: string }) {
  const [open, setOpen] = useState(false);

  async function getApp() {
    const w = window as InstallWindow;
    const prompt = w.__pwInstall;
    if (!prompt) return setOpen(true);
    w.__pwInstall = null;
    try {
      await prompt.prompt();
    } catch {
      setOpen(true);
    }
  }

  return (
    <>
      <button type="button" onClick={getApp} className={cn("inline-flex h-10 items-center rounded-full border px-4 text-sm font-semibold transition focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring", className)}>
        {label}
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-sm rounded-3xl">
          <DialogHeader className="text-left">
            <DialogTitle className="font-sans text-xl font-semibold">Add Pink Wheel to your phone</DialogTitle>
            <DialogDescription>Install it straight from your browser — it opens like any other app.</DialogDescription>
          </DialogHeader>
          <dl className="space-y-4 text-sm">
            <div>
              <dt className="font-semibold">iPhone (Safari)</dt>
              <dd className="mt-1 text-muted-foreground">Tap the Share button, then choose “Add to Home Screen”.</dd>
            </div>
            <div>
              <dt className="font-semibold">Android (Chrome)</dt>
              <dd className="mt-1 text-muted-foreground">Open the ⋮ menu, then choose “Install app” or “Add to Home screen”.</dd>
            </div>
            <div>
              <dt className="font-semibold">Computer</dt>
              <dd className="mt-1 text-muted-foreground">Use the install icon at the end of the address bar in Chrome or Edge.</dd>
            </div>
          </dl>
        </DialogContent>
      </Dialog>
    </>
  );
}
