import { connection } from "next/server";
import { Suspense } from "react";
import Loading from "@/app/loading";
import { ActivityStats } from "@/components/activity-stats";
import { PageHeader, Shell } from "@/components/shell";
import { requireUser } from "@/lib/auth";

export default function ActivityStatsPage() {
  return (
    <Suspense fallback={<Loading />}>
      <ActivityStatsBody />
    </Suspense>
  );
}

async function ActivityStatsBody() {
  await connection();
  await requireUser();
  return (
    <Shell>
      <PageHeader title="Статистика" hint="Время активностей за выбранный период" />
      <ActivityStats />
    </Shell>
  );
}
