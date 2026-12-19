import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import Loading from "@/app/loading";
import { ReviewSession } from "@/components/review-session";
import { getReviewSession, listActivities, reviewActivityDefault } from "@/lib/repo";
import { parseTagList } from "@/lib/tags";
import { parseReviewMode } from "@/lib/types";

export default function ReviewPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ tags?: string; suspended?: string; dir?: string }>;
}) {
  return (
    <Suspense fallback={<Loading />}>
      <ReviewBody params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function ReviewBody({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ tags?: string; suspended?: string; dir?: string }>;
}) {
  await connection();
  const { id: rawId } = await params;
  const { tags: rawTags, suspended: rawSuspended, dir } = await searchParams;
  const id = Number(rawId);
  if (!Number.isInteger(id)) notFound();
  const mode = parseReviewMode(dir);
  const suspended = rawSuspended === "1";
  const tags = suspended ? [] : parseTagList(rawTags ?? "");
  const session = await getReviewSession(id, tags, suspended, mode);
  if (!session) notFound();
  const activities = await listActivities();
  const defaultActivityId = await reviewActivityDefault("deck", session.deck.id);
  const tagLabel = suspended ? "отложенные" : tags.length > 0 ? tags.join(", ") : undefined;

  return (
    <ReviewSession
      key={mode ?? "choose"}
      deckId={session.deck.id}
      deckName={session.deck.name}
      tagLabel={tagLabel}
      initialCards={session.cards}
      suspended={suspended}
      mode={mode}
      choosePath={`/decks/${session.deck.id}/review`}
      tagsQuery={suspended ? undefined : rawTags || undefined}
      activityScope="deck"
      activities={activities.map((activity) => ({ id: activity.id, name: activity.name }))}
      defaultActivityId={defaultActivityId}
    />
  );
}
