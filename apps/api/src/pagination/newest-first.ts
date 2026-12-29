import { decodeCursor, encodeCursor, isDateCursor } from "./cursor.js";

/** The ID makes the order the same on each request when two rows share a date. */
export const NEWEST_FIRST: [{ createdAt: "desc" }, { id: "desc" }] = [{ createdAt: "desc" }, { id: "desc" }];

/** The condition for rows after the cursor in `NEWEST_FIRST` order. */
export function afterCursor(cursor: string | undefined) {
  if (cursor === undefined) return {};
  const [createdAt, id] = decodeCursor(cursor, isDateCursor);
  return { OR: [{ createdAt: { lt: createdAt } }, { createdAt, id: { lt: id } }] };
}

/** `rows` must have been read with `take: limit + 1`. The extra one shows that there is another page. */
export function toPage<Row extends { id: string; createdAt: Date }, Item>(
  rows: Row[],
  limit: number,
  toItem: (row: Row) => Item,
): { items: Item[]; nextCursor: string | null } {
  const page = rows.slice(0, limit);
  const last = page.at(-1);
  return {
    items: page.map(toItem),
    nextCursor: last && rows.length > limit ? encodeCursor([last.createdAt.toISOString(), last.id]) : null,
  };
}
