import type { ShownField } from "@/lib/types";

export function FieldView({ field, prominent = false }: { field: ShownField; prominent?: boolean }) {
  const compact = prominent && isCompact(field.value);
  const valueClass = compact
    ? "text-center text-[3.75rem] leading-none font-medium"
    : prominent
      ? "text-[1.40625rem] leading-relaxed"
      : "text-[1.09375rem] leading-relaxed";

  return (
    <div className="flex flex-col gap-1">
      <div className="text-[0.9375rem] text-muted-foreground">{field.name}</div>
      {field.kind === "rich-text" ? (
        <div
          className={`${valueClass} overflow-x-auto [&_a]:underline [&_img]:my-2 [&_img]:h-auto [&_img]:max-h-[70vh] [&_img]:max-w-full [&_img]:rounded-lg [&_img]:object-contain [&_table]:my-2 [&_table]:w-full [&_table]:border-collapse [&_table]:text-left [&_th]:border [&_td]:border [&_th]:border-foreground/15 [&_td]:border-foreground/15 [&_th]:bg-muted/60 [&_th]:px-2 [&_td]:px-2 [&_th]:py-1.5 [&_td]:py-1.5 [&_th]:align-top [&_td]:align-top [&_th]:font-medium`}
          dangerouslySetInnerHTML={{ __html: field.safeHtml ?? "" }}
        />
      ) : (
        <p className={`whitespace-pre-wrap ${valueClass}`}>{field.value}</p>
      )}
    </div>
  );
}

function isCompact(value: string) {
  const text = value
    .replace(/<[^>]*>/g, "")
    .replace(/&nbsp;/g, " ")
    .trim();
  return text.length > 0 && text.length <= 40 && !text.includes("\n") && !/<img\b/i.test(value);
}
