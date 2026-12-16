import { Icon } from "@iconify/react";
import { useOffline } from "@/lib/use-offline";

/** Shown while Cove is offline: what is on the page is the last copy this device has. */
export function OfflineBanner() {
  if (!useOffline()) return null;
  return (
    <div role="status" data-testid="offline-banner" className="mx-auto w-full max-w-[1440px] px-4 pt-3 md:px-8">
      <div className="flex items-center gap-2 rounded-xl bg-dawn/12 px-3 py-2 text-sm text-dawn">
        <Icon icon="lucide:wifi-off" className="h-4 w-4 shrink-0" />
        <span>You're offline. Showing what you last had here. Changes can't be saved until you're back.</span>
      </div>
    </div>
  );
}
