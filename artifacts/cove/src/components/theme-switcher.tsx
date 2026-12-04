import { Icon } from "@iconify/react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useAppearance, useSaveSettings } from "@/lib/appearance";
import { THEMES, getTheme, type Theme, type ThemeId } from "@/lib/themes";
import { cn } from "@/lib/utils";

/** Split light/dark disc used wherever a theme is picked. */
export function ThemeSwatch({ t, size = 40, active }: { t: Theme; size?: number; active?: boolean }) {
  return (
    <span
      className={cn("relative grid shrink-0 place-items-center rounded-full", active ? "ring-2 ring-primary ring-offset-2 ring-offset-card" : "shadow-[inset_0_0_0_1px_rgb(0_0_0/.14)]")}
      style={{ width: size, height: size, background: `linear-gradient(135deg, ${t.light.bg} 0 50%, ${t.dark.bg} 50% 100%)` }}
    >
      <span className="rounded-full" style={{ width: size * 0.42, height: size * 0.42, background: `linear-gradient(135deg, ${t.light.primary} 0 50%, ${t.dark.primary} 50% 100%)`, boxShadow: "0 0 0 2px rgba(255,255,255,.85)" }} />
    </span>
  );
}

export const MODES = [
  ["light", "Light", "lucide:sun"],
  ["dark", "Dark", "lucide:moon"],
  ["auto", "Auto", "lucide:laptop"],
] as const;

/** The quick theme popover (sidebar sun/moon button, or press T anywhere). */
export function ThemeSwitcher({ open, onOpenChange, side = "top", align = "end", trigger }: {
  open: boolean; onOpenChange: (o: boolean) => void; side?: "top" | "bottom" | "right"; align?: "start" | "end" | "center"; trigger?: React.ReactNode;
}) {
  const { settings, baseThemeId, overrideReason } = useAppearance();
  const save = useSaveSettings();
  const pick = (id: ThemeId) => save({ themeId: id });
  const seedTheme = getTheme("custom", settings?.themeSeed ?? 268);
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>
        {trigger ?? (
          <button className="grid h-8 w-8 shrink-0 place-items-center rounded-full border text-[hsl(var(--text-2))] transition hover:bg-card hover:text-foreground" aria-label="Theme" title="Theme (T)" data-testid="button-theme-switcher">
            <Icon icon="lucide:sun-moon" className="h-4 w-4" />
          </button>
        )}
      </PopoverTrigger>
      <PopoverContent side={side} align={align} sideOffset={10} className="glass-strong w-[300px] rounded-[22px] p-3" data-testid="popover-theme">
        <div className="flex items-center justify-between px-1.5 pb-2">
          <span className="text-[13px] font-semibold">Theme</span>
          <kbd className="rounded-md border px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">T</kbd>
        </div>
        <div className="grid grid-cols-4 gap-1.5">
          {[...THEMES, seedTheme].map((t) => (
            <button
              key={t.id}
              onClick={() => pick(t.id)}
              className={cn("flex flex-col items-center gap-1 rounded-xl py-1.5 transition", baseThemeId === t.id ? "bg-primary/10" : "hover:bg-muted")}
              aria-pressed={baseThemeId === t.id}
              data-testid={`quick-theme-${t.id}`}
            >
              <ThemeSwatch t={t} size={38} active={baseThemeId === t.id} />
              <span className={cn("text-[10.5px] font-medium", baseThemeId === t.id ? "text-primary" : "text-[hsl(var(--text-2))]")}>{t.id === "contrast" ? "Contrast" : t.name}</span>
            </button>
          ))}
        </div>
        {overrideReason && (
          <p className="mt-2 px-1.5 text-[11px] text-muted-foreground">
            {overrideReason === "contrast" ? "High Contrast is on because your system asks for more contrast." : "This workspace has its own theme."}
          </p>
        )}
        <div className="mt-2 flex gap-1 rounded-full bg-muted p-1">
          {MODES.map(([v, label, icon]) => (
            <button key={v} onClick={() => save({ themeMode: v })} title={label} aria-label={label} aria-pressed={settings?.themeMode === v} className={cn("flex flex-1 items-center justify-center gap-1.5 rounded-full py-1.5 text-xs transition", settings?.themeMode === v ? "bg-card font-medium text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")} data-testid={`quick-mode-${v}`}>
              <Icon icon={icon} className="h-3.5 w-3.5" />{label}
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}
