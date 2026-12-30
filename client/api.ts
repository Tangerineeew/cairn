import { t } from './i18n';
import manifest from '../trek-plugin.json';
import type { PageInfo, Rating } from '../shared/page-info.cjs';
import { PICTURE, type Tax } from '../shared/values.cjs';
import type { BookingTimes, BookingTypeId, CriterionType, StayTimes } from '../shared/booking-types.cjs';

export type { CriterionType };
export type Basis = 'total' | 'person';
export type CriterionDraft = {
  label: string;
  type: CriterionType;
  options: string[];
  better: 'low' | 'high' | null;
  basis: Basis | null;
  unit: string | null;
  // As `shared/lines.cjs` has it.
  line: string;
};
// `colors` has the colour of each option, by its place.
export type Criterion = CriterionDraft & { id: string; colors: number[] };
export type Stay = { from: string | null; to: string | null; guests: number | null; rooms: number | null };
export type Money = Stay & { amount: number; currency: string; tax: Tax; source: string | null; at?: string };
export type RatingValue = Rating & { source: string | null };
export type Value = string | string[] | number | boolean | Money | RatingValue;
type Opinion = { user_id: number; score: number; comment: string | null };
// All three are null for a candidate that is not archived.
export type Filing = { archived_at: string | null; archived_by: number | null; archive_reason: string | null };
export type Picture = { id: string; label: string | null; width: number; height: number };
export type Candidate = Filing &
  StayTimes &
  BookingTimes & {
  id: string;
  name: string;
  website: string | null;
  site: string | null;
  address: string | null;
  lat: number | null;
  lng: number | null;
  // The first one is the cover.
  pictures: Picture[];
  notes: string | null;
  position: number;
  in_trip: 'none' | 'partial' | 'done';
  values: Record<string, Value>;
  opinions: Opinion[];
};
export type ComparisonFields = {
  title: string;
  type: BookingTypeId;
  date_from: string | null;
  date_to: string | null;
  guests: number | null;
  rooms: number | null;
};
export type Comparison = ComparisonFields & { id: string; criteria: Criterion[]; candidates: Candidate[] };
export type Member = { id: number; name: string };
export type TripState = {
  me: number;
  can_edit: boolean;
  members: Member[];
  trip: { title: string; start: string | null; end: string | null; currency: string };
  comparisons: { id: string; title: string; type: BookingTypeId }[];
  comparison: Comparison | null;
};
export type Rates = { base: string; rates: Record<string, number> | null };
export type Day = { id: number; date: string | null; title: string | null; number: number };
export type Category = { id: number; name: string; icon: string | null };
export type Choices = { days: Day[]; categories: Category[]; can_book: boolean };
// A place the search found: `local` is what is written on the building, `source` who knows it.
export type FoundPlace = { name: string; local: string; address: string; lat: number; lng: number; source: 'amap' | 'osm' | 'trek' };
export type ReadResult = Partial<PageInfo> & { platform: string | null; site: string; failed?: boolean; target?: string };

export type Context = { tripId: string | null; locale?: string; viewport?: { formFactor?: 'phone' | 'desktop' } };
declare global {
  interface Window {
    trek: {
      onContext(callback: (context: Context) => void): () => void;
      onEvent(callback: (event: string) => void): () => void;
      invoke<T>(path: string, options?: { method: string; body: unknown }): Promise<T>;
      confirm(options: {
        title?: string;
        message: string;
        confirmLabel?: string;
        cancelLabel?: string;
        danger?: boolean;
      }): Promise<boolean>;
      openExternal(url: string): void;
      session?: {
        get(key: string, options: { scope: 'trip' }): Promise<unknown>;
        set(key: string, value: unknown, options: { scope: 'trip' }): Promise<unknown>;
      };
    };
  }
}

function explain(code: string) {
  switch (code) {
    case 'no_access':
      return t('你不是这次旅行的成员，无法查看此内容。', 'You are not a member of this trip, so you cannot view this.');
    case 'read_only':
      return t('你没有编辑这次旅行的权限。', 'You do not have permission to edit this trip.');
    case 'no_booking':
      return t('你没有编辑预订的权限，可以只添加地点。', 'You do not have permission to edit bookings. You can add the place only.');
    case 'gone':
      return t('该内容已被删除，请刷新。', 'This was deleted. Please refresh.');
    case 'archived':
      return t(
        '该候选已归档，请先恢复，再加入行程。',
        'This candidate is archived. Restore it before adding it to the trip.',
      );
    case 'not_archived':
      return t('该候选当前未归档。', 'This candidate is not archived.');
    case 'writing':
      return t('正在加入行程，请稍候。', 'It is being added to the trip. Please wait a few seconds.');
    case 'stay_days':
      return t(
        '退房日须晚于入住日，且两天都在行程内。',
        'Check-out must be after check-in, and both days must be in the trip.',
      );
    case 'booking_times':
      return t('这项预订的结束时间早于开始时间，请先修改候选的时间。', 'This booking would end before it starts. Change the times of the candidate first.');
    case 'option_used':
      return t('其他人刚在此处填写了会被清除的内容，请重新打开后再保存。', 'Somebody just filled in something this would clear. Open it again before you save.');
    case 'too_many':
      return t('数量已达上限，归档的候选也计算在内。', 'You have reached the limit. Archived candidates count too.');
    case 'too_many_pictures':
      return t(`每个候选最多 ${PICTURE.candidate} 张图片。`, `A candidate takes up to ${PICTURE.candidate} pictures.`);
    case 'trip_full':
      return t('这次旅行的图片空间已用完，请先删除不需要的图片。', 'This trip has used up its room for pictures. Remove some first.');
    case 'full':
      return t(
        `${manifest.name} 的存储空间已用完，请删除不需要的图片或对比。`,
        `${manifest.name} has run out of storage. Delete pictures or comparisons you no longer need.`,
      );
    case 'invalid':
      return t('部分内容格式有误，请检查。', 'Something is not filled in correctly. Please check it.');
    case 'search_quota':
      return t('公共搜索的额度已用完，请稍后再试，或手动填写。', 'The shared search allowance is used up. Try again later, or fill it in by hand.');
    case 'search_failed':
      return t('地点搜索没有响应，请重试，或手动填写。', 'The place search did not answer. Try again, or fill it in by hand.');
    case 'busy':
      return t('TREK 正忙，请稍后再试。', 'TREK is busy. Please try again shortly.');
    default:
      return t('操作未完成，请重试。', 'That did not work. Please try again.');
  }
}

export class Refusal extends Error {
  constructor(readonly code: string) {
    super(explain(code));
  }
}

// TREK limits how often a plugin may call it, whoever is using it. A request it was too busy for changed nothing, so it is safe to
// ask again once that allowance has refilled.
const BUSY_PAUSES = [700, 1500, 3000];
async function call<T>(path: string, options?: { method: string; body: unknown }): Promise<T> {
  for (const pause of BUSY_PAUSES) {
    try {
      return await ask<T>(path, options);
    } catch (error) {
      if ((error as Refusal).code !== 'busy') throw error;
    }
    await new Promise((resolve) => setTimeout(resolve, pause));
  }
  return ask<T>(path, options);
}

async function ask<T>(path: string, options?: { method: string; body: unknown }): Promise<T> {
  let result;
  try {
    result = await window.trek.invoke<T | { error: string; status: number }>(path, options);
  } catch {
    throw new Refusal('failed');
  }
  if (typeof result === 'object' && result !== null && 'error' in result && 'status' in result)
    throw new Refusal(result.error);
  return result as T;
}

export const get = <T>(action: string, trip: string, query: Record<string, string> = {}) =>
  call<T>(`/${action}?${new URLSearchParams({ trip, ...query })}`);
export const post = <T>(action: string, trip: string, body: object) =>
  call<T>(`/${action}`, { method: 'POST', body: { trip, ...body } });
