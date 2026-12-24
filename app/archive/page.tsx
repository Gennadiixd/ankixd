import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { ArchiveRestore, Layers } from "lucide-react";
import Loading from "@/app/loading";
import { FolderSection } from "@/components/folder-section";
import { FormError, PageHeader, SectionTitle, Shell } from "@/components/shell";
import { buttonVariants } from "@/components/ui/button";
import { restoreDeck, restoreFolder } from "@/lib/actions";
import { listArchive } from "@/lib/repo";
import { cn } from "@/lib/utils";

export default function ArchivePage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  return (
    <Suspense fallback={<Loading />}>
      <ArchiveBody searchParams={searchParams} />
    </Suspense>
  );
}

async function ArchiveBody({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  await connection();
  const { error } = await searchParams;
  const { folders, decks } = await listArchive();
  const archivedFolderIds = new Set(folders.map((folder) => folder.id));
  const loose = decks.filter((deck) => deck.folderId == null || !archivedFolderIds.has(deck.folderId));
  const heldFolders = [...new Map(
    loose
      .filter((deck) => deck.folderId != null && deck.folderName)
      .map((deck) => [deck.folderId as number, deck.folderName as string]),
  ).entries()];
  const unfiled = loose.filter((deck) => deck.folderId == null || !deck.folderName);

  return (
    <Shell>
      <PageHeader title="Архив" hint="Колоды и папки, которые убраны из списка. Их можно вернуть." />
      <FormError message={error} />
      {folders.length === 0 && decks.length === 0 ? (
        <p className="text-sm text-muted-foreground">В архиве пусто.</p>
      ) : null}

      {unfiled.length > 0 ? (
        <section className="flex flex-col gap-2">
          <SectionTitle>Без папки</SectionTitle>
          {unfiled.map((deck) => (
            <ArchiveDeck key={deck.id} deck={deck} />
          ))}
        </section>
      ) : null}

      {heldFolders.map(([folderId, folderName]) => (
        <section key={folderId} className="flex flex-col gap-2">
          <SectionTitle>{folderName}</SectionTitle>
          {loose
            .filter((deck) => deck.folderId === folderId)
            .map((deck) => (
              <ArchiveDeck key={deck.id} deck={deck} />
            ))}
        </section>
      ))}

      {folders.map((folder) => {
        const nested = decks.filter((deck) => deck.folderId === folder.id);
        return (
          <FolderSection
            key={folder.id}
            id={folder.id}
            name={folder.name}
            actions={
              <form action={restoreFolder}>
                <input type="hidden" name="id" value={folder.id} />
                <button
                  type="submit"
                  className={cn(buttonVariants({ variant: "outline", size: "icon" }))}
                  aria-label="Вернуть папку"
                  title="Вернуть папку"
                >
                  <ArchiveRestore />
                </button>
              </form>
            }
          >
            {nested.length === 0 ? <p className="text-sm text-muted-foreground">В папке нет колод</p> : null}
            {nested.map((deck) => (
              <ArchiveDeck key={deck.id} deck={deck} />
            ))}
          </FolderSection>
        );
      })}
    </Shell>
  );
}

function ArchiveDeck({
  deck,
}: {
  deck: { id: number; name: string; dueCount: number; newCount: number; suspendedCount: number; cardCount: number };
}) {
  return (
    <div className="flex items-start rounded-xl bg-card ring-1 ring-foreground/10">
      <Link href={`/decks/${deck.id}`} className="flex min-w-0 flex-1 items-start gap-3 px-4 py-3">
        <Layers className="mt-0.5 size-5 shrink-0 text-muted-foreground" aria-hidden />
        <div className="min-w-0">
          <div className="font-medium">{deck.name}</div>
          <div className="mt-1 text-sm text-muted-foreground">
            {deck.dueCount > 0 ? <span className="font-medium text-foreground">{deck.dueCount} к повторению</span> : null}
            {deck.dueCount > 0 ? " · " : null}
            {deck.newCount} новых
            {deck.suspendedCount > 0 ? ` · отложено ${deck.suspendedCount}` : ""} · {deck.cardCount} всего
          </div>
        </div>
      </Link>
      <form action={restoreDeck} className="pt-1.5 pr-1.5">
        <input type="hidden" name="deckId" value={deck.id} />
        <button
          type="submit"
          className={cn(buttonVariants({ variant: "ghost", size: "icon" }))}
          aria-label="Вернуть из архива"
          title="Вернуть из архива"
        >
          <ArchiveRestore />
        </button>
      </form>
    </div>
  );
}
