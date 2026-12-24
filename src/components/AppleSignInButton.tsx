import { Button } from "@/components/ui/button";
import appleBlack from "@/assets/apple-signin-black.svg.asset.json";
import appleWhite from "@/assets/apple-signin-white.svg.asset.json";

export function AppleSignInButton({ onContinue, disabled = false }: { onContinue: () => void; disabled?: boolean }) {
  return (
    <Button
      type="button"
      variant="outline"
      onClick={onContinue}
      disabled={disabled}
      className="h-12 w-full gap-1 rounded-full border-black bg-black px-5 font-[system-ui] text-sm leading-5 font-medium text-white shadow-none hover:bg-black hover:text-white dark:border-white dark:bg-white dark:text-black dark:hover:bg-white dark:hover:text-black"
    >
      <img src={appleWhite.url} alt="" aria-hidden="true" width={39} height={44} className="h-12 w-auto shrink-0 dark:hidden" />
      <img src={appleBlack.url} alt="" aria-hidden="true" width={39} height={44} className="hidden h-12 w-auto shrink-0 dark:block" />
      Continue with Apple
    </Button>
  );
}