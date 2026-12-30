import { runsOf } from './derive';
import { AUTO, isShared, settled, WHOLE } from '../shared/lines.cjs';
import type { Candidate, Criterion } from './api';

// What the order and the lines of criteria become when one is moved. Each gives a new list, in which a line is always made of neighbours.
export type Lined = Pick<Criterion, 'type' | 'label' | 'line'> & { key: string; id?: string };
type Values = Pick<Candidate, 'values'>[];

const named = <T extends Lined>(rows: T[]) => settled(rows, ({ key }) => key);
const without = <T extends Lined>(rows: T[], key: string) =>
  [rows.find((row) => row.key === key)!, rows.filter((row) => row.key !== key)] as const;
const put = <T extends Lined>(rest: T[], at: number, row: T) => named([...rest.slice(0, at), row, ...rest.slice(at)]);

export const removed = <T extends Lined>(rows: T[], key: string) => named(without(rows, key)[1]);

// To another place in the order. Between two that share a line it is on that line too; away from its own it is on none.
export function placed<T extends Lined>(rows: T[], key: string, to: number) {
  const [row, rest] = without(rows, key);
  const [before, after] = [rest[to - 1]?.line, rest[to]?.line];
  const within = before === after && before !== undefined && isShared(before);
  const stays = !isShared(row.line) || [before, after].includes(row.line);
  return put(rest, to, { ...row, line: within ? before : stays ? row.line : AUTO });
}

// Onto the line of `mates`, as the one at `at` among them.
export function joined<T extends Lined>(rows: T[], key: string, mates: string[], at: number) {
  const [row, rest] = without(rows, key);
  const first = rest.findIndex((one) => one.key === mates[0]);
  const line = 'joined';
  const all = rest.map((one) => (mates.includes(one.key) ? { ...one, line } : one));
  return put(all, first + at, { ...row, line });
}

// To a line of its own, in front of the one that is at `to` without it. Where its content would bring it back beside a neighbour, it is
// set to have the whole line.
export function apart<T extends Lined>(rows: T[], candidates: Values, key: string, to: number) {
  const [row, rest] = without(rows, key);
  const next = put(rest, to, { ...row, line: isShared(row.line) ? AUTO : row.line });
  const shares = runsOf(next, candidates).some(({ criteria }) => criteria.length > 1 && criteria.some((one) => one.key === key));
  return shares ? next.map((one) => (one.key === key ? { ...one, line: WHOLE } : one)) : next;
}

// Off the line it shares, if it does, or as wide as `line` says. From the middle of a line it goes below, so the others stay together.
export function widened<T extends Lined>(rows: T[], key: string, line: string) {
  const at = rows.findIndex((row) => row.key === key);
  const own = rows[at].line;
  const inside = isShared(own) && rows[at - 1]?.line === own && rows[at + 1]?.line === own;
  const [row, rest] = without(rows, key);
  return put(rest, inside ? rest.map((one) => one.line).lastIndexOf(own) + 1 : at, { ...row, line });
}
