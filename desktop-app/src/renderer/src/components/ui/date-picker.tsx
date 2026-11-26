import * as React from "react";
import { CalendarIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import { de, enUS, fr, type Locale } from "date-fns/locale";
import { cn } from "@renderer/lib/utils";
import { Button } from "@renderer/components/ui/button";
import { Calendar } from "@renderer/components/ui/calendar";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@renderer/components/ui/popover";

const LOCALES: Record<string, Locale> = { de, en: enUS, fr };

function parseIso(value: string | undefined): Date | undefined {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
  const [y, m, d] = value.split("-").map(Number);
  return new Date(y, m - 1, d);
}

function toIso(date: Date): string {
  const pad = (n: number): string => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/**
 * shadcn/ui date picker (Popover + Calendar), in place of the native date
 * field, which shows the operating system's format ("tt.mm.jjjj") whatever
 * the app's language. Value and change are ISO dates (YYYY-MM-DD).
 */
export function DatePicker({
  id,
  value,
  onChange,
  min,
  max,
  placeholder,
  disabled,
  className,
  "aria-label": ariaLabel,
}: Readonly<{
  id?: string;
  value: string | undefined;
  onChange: (iso: string) => void;
  min?: string;
  max?: string;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  "aria-label"?: string;
}>): React.JSX.Element {
  const { t, i18n } = useTranslation();
  const [open, setOpen] = React.useState(false);
  const selected = parseIso(value);
  const from = parseIso(min);
  const to = parseIso(max);
  const language = i18n.language.slice(0, 2);
  const label = selected
    ? selected.toLocaleDateString(i18n.language, { dateStyle: "medium" })
    : (placeholder ?? t("common.pickDate"));
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          id={id}
          type="button"
          variant="outline"
          disabled={disabled}
          aria-label={ariaLabel}
          className={cn(
            "w-full justify-start font-normal",
            !selected && "text-muted-foreground",
            className,
          )}
        >
          <CalendarIcon className="size-4" />
          {label}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-auto p-0" align="start">
        <Calendar
          mode="single"
          locale={LOCALES[language] ?? enUS}
          captionLayout="dropdown"
          selected={selected}
          defaultMonth={selected ?? to}
          startMonth={from}
          endMonth={to}
          disabled={[
            ...(from ? [{ before: from }] : []),
            ...(to ? [{ after: to }] : []),
          ]}
          onSelect={(date) => {
            if (!date) return;
            onChange(toIso(date));
            setOpen(false);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}
