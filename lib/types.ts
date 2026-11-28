export type FieldKind = "text" | "rich-text";
export type FieldSide = "front" | "back" | "both";

export type ShownField = {
  name: string;
  kind: FieldKind;
  value: string;
  safeHtml: string | null;
};

export type SessionCard = {
  id: number;
  front: ShownField[];
  back: ShownField[];
  extra: ShownField[];
  tags: string[];
  dueFront: boolean;
  dueBack: boolean;
  frontOrder: number;
  backOrder: number;
};

export type CardDirection = "front" | "back";

export type ReviewMode = "front" | "back" | "both";

export function parseReviewMode(value: string | undefined): ReviewMode | null {
  if (value === "front" || value === "back" || value === "both") return value;
  return null;
}

export type GradePreview = {
  again: string;
  good: string;
};
