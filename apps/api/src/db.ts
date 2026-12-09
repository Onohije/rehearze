import pg from 'pg';

export type Db = pg.Pool;

export function createDb(connectionString: string, max: number): Db {
  return new pg.Pool({ connectionString, max });
}

// Runs fn inside one database transaction: all of it happens, or none of it.
export async function withTx<T>(db: Db, fn: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}
