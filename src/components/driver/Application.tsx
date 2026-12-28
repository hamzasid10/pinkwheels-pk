import { Link } from "@tanstack/react-router";
import { ArrowLeft, ShieldCheck, IdCard, CarFront, FileCheck, Clock3 } from "lucide-react";
import { useModeSwitch } from "@/components/ModeSwitch";
import type { ReactNode } from "react";
import "./driver.css";
export function Application({ children }: { children: ReactNode }) {
  return (
    <div className="pw-driver">
      <header className="sticky">
        <Link aria-label="Return to passenger" to="/book">
          <ArrowLeft />
        </Link>
        <h2>Driver application</h2>
        <Link aria-label="Safety" to="/safety">
          <ShieldCheck />
        </Link>
      </header>
      <main className="pw-body pw-form">{children}</main>
    </div>
  );
}
export function Introduction({ start }: { start: () => void }) {
  return (
    <Application>
      <h1>Become a driver</h1>
      <p>Apply to drive with Pink Wheel. You’ll need admin approval before you can take rides.</p>
      <h2>What you’ll need</h2>
      <div className="pw-card flex gap-4">
        <IdCard />
        <span>
          Identity card (CNIC)<small>Front and back, plus a clear selfie</small>
        </span>
      </div>
      <div className="pw-card flex gap-4">
        <FileCheck />
        <span>
          Driving licence<small>Licence number, validity and photo</small>
        </span>
      </div>
      <div className="pw-card flex gap-4">
        <CarFront />
        <span>
          Vehicle details<small>Registration and vehicle photos</small>
        </span>
      </div>
      <button className="pw-primary" onClick={start}>
        Apply as driver
      </button>
      <Link className="pw-outline" to="/book">
        Not now
      </Link>
    </Application>
  );
}
export function ApplicationStatus({ status }: { status: string }) {
  const mode = useModeSwitch();
  const blocked = status === "suspended" || mode.gate === "suspended";
  const approved = !blocked && status === "approved";
  return (
    <Application>
      {mode.ui}
      <div className="pw-card text-center">
        {blocked ? (
          <ShieldCheck className="mx-auto" />
        ) : approved ? (
          <FileCheck className="mx-auto" />
        ) : (
          <Clock3 className="mx-auto" />
        )}
        <h1>
          {blocked
            ? "Account suspended"
            : approved
              ? "You’re approved!"
              : "Application under review"}
        </h1>
        <p>
          {blocked
            ? "Contact support about your account."
            : approved
              ? "Switch to Driver Mode when you’re ready."
              : "You can still book rides as a passenger while we review your documents."}
        </p>
        {approved && (
          <button
            className="pw-primary"
            disabled={mode.loading || mode.busy || mode.gate !== "approved"}
            onClick={() => mode.switchTo("driver")}
          >
            Go to Driver Mode
          </button>
        )}
      </div>
      <Link className="pw-outline" to="/book">
        Continue as passenger
      </Link>
      <Link className="text-center" to="/contact">
        Contact support
      </Link>
    </Application>
  );
}
