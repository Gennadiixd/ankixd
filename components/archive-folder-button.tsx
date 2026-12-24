"use client";

import { Archive } from "lucide-react";
import { archiveFolder } from "@/lib/actions";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export function ArchiveFolderButton({ id, name }: { id: number; name: string }) {
  return (
    <button
      type="button"
      className={cn(buttonVariants({ variant: "outline", size: "icon" }))}
      aria-label="В архив"
      title="В архив"
      onClick={() => {
        if (!window.confirm(`Убрать папку «${name}» в архив?`)) return;
        const data = new FormData();
        data.set("id", String(id));
        void archiveFolder(data);
      }}
    >
      <Archive />
    </button>
  );
}
