import { drizzle as drizzlePg, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { drizzle as drizzlePglite, type PgliteDatabase } from "drizzle-orm/pglite";
import { PGlite } from "@electric-sql/pglite";
import { Pool } from "pg";
import { sql } from "drizzle-orm";
import fs from "node:fs";
import path from "node:path";
import * as schema from "./schema";
import { INITIAL_SCHEMA_SQL, RLS_POLICIES_SQL } from "./sql-migrations";

export type SavDatabase = NodePgDatabase<typeof schema> | PgliteDatabase<typeof schema>;

interface DbState {
  db: SavDatabase;
  mode: "postgres" | "pglite";
  pglite?: PGlite;
  pool?: Pool;
  initialized: boolean;
  initPromise?: Promise<void>;
}

const globalForDb = globalThis as unknown as { __savDbState?: DbState };

function createDbState(): DbState {
  const databaseUrl = process.env.DATABASE_URL;
  if (databaseUrl && !process.env.VITEST) {
    const pool = new Pool({
      connectionString: databaseUrl,
      max: 10,
      idleTimeoutMillis: 30_000,
    });
    return {
      db: drizzlePg(pool, { schema }),
      mode: "postgres",
      pool,
      initialized: false,
    };
  }

  let dataDir: string | undefined;
  if (process.env.VITEST || process.env.SAV_DB_MEMORY === "1") {
    dataDir = undefined; // in-memory PostgreSQL
  } else if (process.env.VERCEL) {
    dataDir = "/tmp/sav-pglite";
    fs.mkdirSync(dataDir, { recursive: true });
  } else {
    dataDir = path.join(process.cwd(), ".sav-data", "pglite");
    fs.mkdirSync(dataDir, { recursive: true });
  }

  const pglite = dataDir ? new PGlite(dataDir) : new PGlite();
  return {
    db: drizzlePglite(pglite, { schema }),
    mode: "pglite",
    pglite,
    initialized: false,
  };
}

function getState(): DbState {
  if (!globalForDb.__savDbState) {
    globalForDb.__savDbState = createDbState();
  }
  return globalForDb.__savDbState;
}

export async function runRawSql(statement: string): Promise<void> {
  const state = getState();
  if (state.mode === "pglite" && state.pglite) {
    await state.pglite.exec(statement);
  } else if (state.pool) {
    await state.pool.query(statement);
  }
}

export async function ensureDbReady(options?: { seed?: boolean }): Promise<SavDatabase> {
  const state = getState();
  if (state.initialized) {
    return state.db;
  }
  if (!state.initPromise) {
    state.initPromise = (async () => {
      await runRawSql(INITIAL_SCHEMA_SQL);
      await runRawSql(RLS_POLICIES_SQL);
      const shouldSeed =
        options?.seed ?? (!process.env.VITEST && process.env.SAV_DISABLE_AUTO_SEED !== "1");
      if (shouldSeed) {
        const { seedDatabaseIfEmpty } = await import("./seed");
        await seedDatabaseIfEmpty(state.db);
      }
      state.initialized = true;
    })();
  }
  await state.initPromise;
  return state.db;
}

export async function resetTestDatabase(): Promise<SavDatabase> {
  if (globalForDb.__savDbState?.pglite) {
    await globalForDb.__savDbState.pglite.close();
  }
  globalForDb.__savDbState = undefined;
  return ensureDbReady({ seed: false });
}

export async function withOrgTransaction<T>(
  organizationId: string,
  fn: (tx: SavDatabase) => Promise<T>
): Promise<T> {
  const db = await ensureDbReady();
  // Drizzle transaction works identically on NodePgDatabase and PgliteDatabase
  return await (db as NodePgDatabase<typeof schema>).transaction(async (tx) => {
    await tx.execute(sql`SELECT set_config('app.current_org_id', ${organizationId}, true)`);
    return fn(tx);
  });
}

export function getDbMode(): "postgres" | "pglite" {
  return getState().mode;
}
