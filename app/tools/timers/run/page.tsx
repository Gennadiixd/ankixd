import { connection } from "next/server";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import Loading from "@/app/loading";
import { CountdownTimer } from "@/components/countdown-timer";
import { requireUser } from "@/lib/auth";

export default function TimerRunPage({
  searchParams,
}: {
  searchParams: Promise<{ minutes?: string }>;
}) {
  return (
    <Suspense fallback={<Loading />}>
      <TimerRunBody searchParams={searchParams} />
    </Suspense>
  );
}

async function TimerRunBody({
  searchParams,
}: {
  searchParams: Promise<{ minutes?: string }>;
}) {
  await connection();
  await requireUser();
  const { minutes: raw } = await searchParams;
  const minutes = parseMinutes(raw);
  if (minutes == null) redirect("/tools/timers");

  return <CountdownTimer minutes={minutes} />;
}

function parseMinutes(value: string | undefined) {
  if (!value || !/^\d+$/.test(value)) return null;
  const minutes = Number(value);
  if (minutes < 1 || minutes > 1440) return null;
  return minutes;
}
