// Remembers the signed-in user for a few seconds, so most requests do not have to ask the database who is calling again
// (a round trip to a remote database is the slowest thing a request does). Any change to any user empties it at once (see the
// hooks in User.model.js), so deactivating someone, changing roles or signing out everywhere takes effect on the next request.
// With several server processes another process can lag by at most the time below.
const entries = new Map(); // user id -> { at, raw }
const MAX = 5000;

// Seconds. 0 turns it off. Tests run without it unless they ask (AUTH_USER_CACHE_SECONDS), so every test sees the database.
const seconds = () => Number(process.env.AUTH_USER_CACHE_SECONDS ?? (process.env.NODE_ENV === "test" ? 0 : 10));

export const cachedUser = (id) => {
  const ttl = seconds() * 1000;
  if (!ttl) return null;
  const hit = entries.get(String(id));
  return hit && Date.now() - hit.at < ttl ? hit.raw : null;
};

export const rememberUser = (id, raw) => {
  if (!seconds()) return;
  if (entries.size >= MAX) entries.clear();
  entries.set(String(id), { at: Date.now(), raw });
};

export const forgetUsers = () => entries.clear();
