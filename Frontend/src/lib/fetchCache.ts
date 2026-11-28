// A short memory of what the server answered, so going back to a page shows it at once (and refreshes quietly behind it) and
// two parts of a page asking for the same thing at the same moment send one request instead of two.
// Any change the person makes (every POST, PUT, PATCH, DELETE) empties it, so the next look is always fresh.

type Entry = { at: number; data: unknown };

const answers = new Map<string, Entry>();
const asking = new Map<string, Promise<unknown>>();

/** An answer newer than this is shown without asking again. */
export const FRESH_MS = 4000;

export const remembered = <T,>(path: string): Entry | undefined => answers.get(path) as (Entry & { data: T }) | undefined;
export const remember = (path: string, data: unknown) => {
  if (answers.size > 300) answers.clear();
  answers.set(path, { at: Date.now(), data });
};
export const forgetAll = () => {
  answers.clear();
  asking.clear();
};

/** Shares one request between everyone who asks for the same path while it is on its way. */
export const shared = <T,>(path: string, start: () => Promise<T>): Promise<T> => {
  const going = asking.get(path) as Promise<T> | undefined;
  if (going) return going;
  const p = start().finally(() => {
    if (asking.get(path) === p) asking.delete(path);
  });
  asking.set(path, p);
  return p;
};
