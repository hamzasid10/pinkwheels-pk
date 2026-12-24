import { Button } from "@/components/ui/button";

export function AppleSignInButton({ onContinue, disabled = false }: { onContinue: () => void; disabled?: boolean }) {
  return (
    <Button
      type="button"
      variant="outline"
      onClick={onContinue}
      disabled={disabled}
      className="h-12 w-full rounded-full border-black bg-black px-5 font-[system-ui] text-[20.64px] font-medium text-white shadow-none hover:bg-black hover:text-white dark:border-white dark:bg-white dark:text-black dark:hover:bg-white dark:hover:text-black"
    >
      Continue with Apple
    </Button>
  );
}