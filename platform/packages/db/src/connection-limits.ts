/** Every request of an institution waits for one lock (repository.ts). PostgreSQL sets no limits of its own, so a stopped process
 * or an endless query would hold that lock, and the institution, for as long as its connection lives. Milliseconds. */
export type ConnectionLimits = { waitForLock: number; statement: number; idleInTransaction: number };
export const CONNECTION_LIMITS: ConnectionLimits = { waitForLock: 15_000, statement: 30_000, idleInTransaction: 30_000 };

/** Sent when the connection opens, so a pooled connection cannot be used without them. */
export const connectionLimits = (limits: ConnectionLimits = CONNECTION_LIMITS) => {
  // PostgreSQL reads 0 as "no limit".
  for (const value of Object.values(limits)) if (!Number.isSafeInteger(value) || value < 1) throw new Error("invalid_connection_limits");
  return { lock_timeout: limits.waitForLock, statement_timeout: limits.statement, idle_in_transaction_session_timeout: limits.idleInTransaction };
};

/** PostgreSQL gave up on the lock or the statement, ended a deadlock, or took no connection. The transaction was rolled back or never
 * began, so nothing was stored and a retry is safe. A connection lost at the commit is not here: nobody knows what happened to it. */
const RETRY_SAFE = ["55P03", "57014", "40P01", "53300", "57P03", "ECONNREFUSED", "CONNECT_TIMEOUT"];
export const databaseBusy = (error: unknown) => RETRY_SAFE.includes((error as { code?: string } | null)?.code ?? "");
