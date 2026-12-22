import { AlertTriangle } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";

/** Small building blocks shared by the docs pages. */

export function Callout({ children }: { children: React.ReactNode }): React.JSX.Element {
  return (
    <Card className="border-chart-4/40 bg-chart-4/5">
      <CardContent className="flex gap-3 p-4 text-sm">
        <AlertTriangle className="text-chart-4 mt-0.5 size-5 shrink-0" />
        <p>{children}</p>
      </CardContent>
    </Card>
  );
}

export function H2({ id, children }: { id: string; children: React.ReactNode }): React.JSX.Element {
  return (
    <div className="space-y-4 pt-6">
      <h2 id={id} className="scroll-mt-20 text-2xl font-semibold tracking-tight">
        {children}
      </h2>
      <Separator />
    </div>
  );
}

export function Code({ children }: { children: React.ReactNode }): React.JSX.Element {
  return (
    <code className="bg-muted rounded px-1.5 py-0.5 text-[0.85em] [overflow-wrap:anywhere]">{children}</code>
  );
}

export function A({
  href,
  children,
}: {
  href: string;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <a href={href} className="text-primary underline-offset-4 hover:underline">
      {children}
    </a>
  );
}
