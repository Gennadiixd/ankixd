import { connection } from "next/server";
import { Suspense } from "react";
import Loading from "@/app/loading";
import { ActivityBoard } from "@/components/activity-board";
import { listActivities } from "@/lib/repo";
import { requireUser } from "@/lib/auth";

export default function ActivitiesPage() {
  return (
    <Suspense fallback={<Loading />}>
      <ActivitiesBody />
    </Suspense>
  );
}

async function ActivitiesBody() {
  await connection();
  await requireUser();
  const activities = await listActivities();
  return <ActivityBoard initialActivities={activities} />;
}
