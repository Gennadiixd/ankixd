import { connection } from "next/server";
import { Suspense } from "react";
import Loading from "@/app/loading";
import { TimerStarts } from "@/components/timer-starts";
import { requireUser } from "@/lib/auth";

export default function TimersPage() {
  return (
    <Suspense fallback={<Loading />}>
      <TimersBody />
    </Suspense>
  );
}

async function TimersBody() {
  await connection();
  await requireUser();
  return <TimerStarts title="Таймеры" back={{ href: "/tools" }} />;
}
