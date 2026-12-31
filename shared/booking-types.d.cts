export type BookingTypeId = 'hotel' | 'restaurant' | 'event' | 'tour' | 'parking' | 'other';
// Chinese, then English.
export type Words = [string, string, ...string[]];
export type CriterionType = 'text' | 'number' | 'stars' | 'bool' | 'choice' | 'tags' | 'date' | 'money' | 'rating' | 'link';
export type BookingType = {
  id: BookingTypeId;
  name: Words;
  color: string;
  icon: string;
  stay: boolean;
  asks: ('date_to' | 'guests' | 'rooms')[];
  top: Words;
  example: Words;
  category: [icon: string, name: string];
  hours?: { meals: boolean; booked: Words; date: Words; time: Words };
  pictures: Words[];
  criteria: {
    label: Words;
    type: CriterionType;
    // Without one it has the icon of its type.
    icon?: string;
    options?: Words[];
    better?: 'low' | 'high';
    basis?: 'total' | 'person';
    unit?: string;
  }[];
};
export type StayTimes = Record<'check_in' | 'check_in_end' | 'check_out', string | null>;
export type BookingTimes = Record<'reservation_time' | 'reservation_end_time', string | null>;
type Dates = { date_from: string | null; date_to: string | null };

export const BOOKING_TYPES: BookingType[];
export const BUILT_IN: BookingType['criteria'];
export const PICTURES: Words[];
export function bookingType(id: BookingTypeId): BookingType;
export function pictureLabel(text: string): Words | undefined;
export function keptLabel(text: string): string;
export function datesFit(type: BookingType, from: string | null, to: string | null): boolean;
export function partsOf(moment: string | null): { date: string | null; time: string | null };
export function momentOf(date: string | null, time: string | null): string | null;
export function momentsFit(candidate: BookingTimes, comparison: Dates, day?: string | null): boolean;
