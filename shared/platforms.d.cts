import type { BookingTypeId, Words } from './booking-types.cjs';
export type Region = 'CN' | 'JP' | 'KR' | 'CN-TW' | 'CN-HK';
export type Platform = {
  id: string;
  name: [string, string, ...string[]];
  links: string[];
  maps?: true | string[];
  short?: string;
  region?: Region | 'none';
  types: BookingTypeId[];
  logo?: 'plain' | 'plate';
};
export const PLATFORMS: Platform[];
export function platformOf(link: string): Platform | undefined;
export function isMap(link: string): boolean;
export function isShort(link: string): boolean;
export function siteOf(link: string): Words;
