export const AUTO: string;
export const WHOLE: string;
export function isLine(value: unknown): value is string;
export function isShared(line: string): boolean;
export function settled<T extends { line: string }>(list: T[], nameOf: (one: T) => string): T[];
