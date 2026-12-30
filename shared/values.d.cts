type Limit =
  | 'title'
  | 'label'
  | 'option'
  | 'unit'
  | 'name'
  | 'url'
  | 'website'
  | 'address'
  | 'notes'
  | 'text'
  | 'source'
  | 'query'
  | 'reason'
  | 'tripNotes';
export type Tax = 'unknown' | 'included' | 'excluded';
export const RANKED: string[];
export const STARS: number;
export const MAX_SCORE: number;
export const LENGTHS: Record<Limit, number>;
export const SELECTABLE: string[];
export const OPTIONS: Record<'max' | 'colours', number>;
export const PICTURE: Record<'side' | 'chars' | 'part' | 'small' | 'smallChars' | 'label' | 'candidate' | 'all' | 'trip', number>;
export function whole(value: unknown, min: number, max: number): number | undefined;
export function websiteOf(link: string | null): string | null;
export function checkValue(criterion: { type: string; options: string[] }, value: unknown): unknown;
export function carried(
  criterion: { type: string; options: string[] },
  value: unknown,
  names?: Map<unknown, string>,
): { value: unknown; whole: boolean };
