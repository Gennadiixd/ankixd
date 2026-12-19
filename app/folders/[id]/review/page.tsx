import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import Loading from "@/app/loading";
import { ReviewSession } from "@/components/review-session";
import { getFolderReviewSession, listActivities, reviewActivityDefault } from "@/lib/repo";
import { parseReviewMode } from "@/lib/types";

export default function FolderReviewPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ dir?: string }>;
}) {
  return (
    <Suspense fallback={<Loading />}>
      <FolderReviewBody params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function FolderReviewBody({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ dir?: string }>;
}) {
  await connection();
  const { id: rawId } = await params;
  const { dir } = await searchParams;
  const mode = parseReviewMode(dir);
  const id = Number(rawId);
  if (!Number.isInteger(id)) notFound();
  const session = await getFolderReviewSession(id, mode);
  if (!session) notFound();
  const activities = await listActivities();
  const defaultActivityId = await reviewActivityDefault("folder", session.folder.id);

  return (
    <ReviewSession
      key={mode ?? "choose"}
      deckId={id}
      deckName={session.folder.name}
      initialCards={session.cards}
      mode={mode}
      choosePath={`/folders/${id}/review`}
      titleHref="/"
      doneHref="/"
      doneLabel="К списку"
      activityScope="folder"
      activities={activities.map((activity) => ({ id: activity.id, name: activity.name }))}
      defaultActivityId={defaultActivityId}
    />
  );
}
