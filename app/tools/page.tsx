import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { Activity, Timer } from "lucide-react";
import Loading from "@/app/loading";
import { PageHeader, Shell } from "@/components/shell";
import { requireUser } from "@/lib/auth";

export default function ToolsPage() {
  return (
    <Suspense fallback={<Loading />}>
      <ToolsBody />
    </Suspense>
  );
}

async function ToolsBody() {
  await connection();
  await requireUser();

  return (
    <Shell>
      <PageHeader title="Инструменты" />
      <div className="flex flex-col gap-2">
      <Link href="/tools/timers" className="flex items-center gap-3 rounded-xl bg-card px-4 py-3 ring-1 ring-foreground/10">
        <Timer className="size-5 shrink-0 text-muted-foreground" aria-hidden />
        <span>
          <span className="block font-medium">Таймеры</span>
          <span className="mt-0.5 block text-sm text-muted-foreground">10, 20, 25, 45 минут или своё время</span>
        </span>
      </Link>
      <Link href="/tools/activities" className="flex items-center gap-3 rounded-xl bg-card px-4 py-3 ring-1 ring-foreground/10">
        <Activity className="size-5 shrink-0 text-muted-foreground" aria-hidden />
        <span>
          <span className="block font-medium">Активности</span>
          <span className="mt-0.5 block text-sm text-muted-foreground">Таймер с записью времени</span>
        </span>
      </Link>
      </div>
    </Shell>
  );
}
