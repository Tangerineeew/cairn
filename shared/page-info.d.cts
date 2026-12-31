export type Rating = { score: number; max: number; count: number | null };
export type PageInfo = {
  name: string;
  address: string;
  lat: number | null;
  lng: number | null;
  phone: string;
  email: string;
  rating: Rating | null;
  image: string;
};
export function pageInfo(page: { url: string; title?: string; og?: Record<string, unknown>; ld?: unknown[]; at?: unknown }): PageInfo;
