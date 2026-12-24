import { randomUUID } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { config } from 'dotenv';
import pg from 'pg';

// Only this key is taken from .env: tests must not run with its secrets or SMTP settings.
const SERVER_URL =
  process.env.TEST_DATABASE_URL ??
  config({ processEnv: {}, quiet: true }).parsed?.TEST_DATABASE_URL ??
  'postgresql://postgres:postgres@localhost:5433/postgres';
const MIGRATIONS = new URL('../../prisma/migrations/', import.meta.url);

async function withClient<T>(
  url: string,
  work: (client: pg.Client) => Promise<T>,
): Promise<T> {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    return await work(client);
  } finally {
    await client.end();
  }
}

export interface TestDatabase {
  url: string;
  /** Runs SQL as the database owner, outside Prisma (triggers, inspection). */
  sql(text: string): Promise<pg.QueryResult>;
  /** Makes every INSERT or UPDATE on a table fail until the returned undo runs. */
  failWrites(
    table: string,
    event: 'INSERT' | 'UPDATE',
  ): Promise<() => Promise<void>>;
  drop(): Promise<void>;
}

/**
 * A fresh database with every migration applied, on the PostgreSQL server of
 * TEST_DATABASE_URL, from the environment or .env (`npm run db:up` starts one).
 * Each test file gets its own, so files can run in parallel.
 */
export async function createTestDatabase(): Promise<TestDatabase> {
  const name = `mp_test_${randomUUID().replaceAll('-', '')}`;
  await withClient(SERVER_URL, (client) =>
    client.query(`CREATE DATABASE "${name}"`),
  );
  const target = new URL(SERVER_URL);
  target.pathname = `/${name}`;
  const url = target.toString();
  await withClient(url, async (client) => {
    const folders = (await readdir(MIGRATIONS, { withFileTypes: true }))
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();
    for (const folder of folders)
      await client.query(
        await readFile(new URL(`${folder}/migration.sql`, MIGRATIONS), 'utf8'),
      );
  });
  const sql = (text: string) =>
    withClient(url, (client) => client.query(text));
  return {
    url,
    sql,
    async failWrites(table, event) {
      const name = `fail_${table}_${event}`.toLowerCase();
      await sql(`
        CREATE FUNCTION ${name}() RETURNS trigger AS $$
        BEGIN RAISE EXCEPTION 'test write failure'; END
        $$ LANGUAGE plpgsql;
        CREATE TRIGGER ${name} BEFORE ${event} ON "${table}"
          FOR EACH ROW EXECUTE FUNCTION ${name}();
      `);
      return async () => {
        await sql(`DROP TRIGGER ${name} ON "${table}"; DROP FUNCTION ${name}();`);
      };
    },
    drop: () =>
      withClient(SERVER_URL, async (client) => {
        // Not WITH (FORCE): a role that is not a superuser may not stop an
        // autovacuum worker that way, while a plain DROP stops it by itself.
        await client.query(
          'SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND usename = current_user',
          [name],
        );
        await client.query(`DROP DATABASE IF EXISTS "${name}"`);
      }),
  };
}
