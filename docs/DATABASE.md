# Independent databases and transactions

`createDatabase(config, dialect)` creates an independent pool without changing the global connection used by `connect` and models. `dialect` is `mysql` (default) or `postgres`. Close each pool with `await db.close()`.

```js
const { createDatabase } = require('@mlagie/sql-connector');
const db = createDatabase({ host: 'localhost', user: 'app', password: process.env.DB_PASSWORD, database: 'app' }, 'postgres');
try {
    const result = await db.query('SELECT id FROM accounts WHERE email = $1', [email]);
    console.log(result.rows, result.rowCount);
    await db.transaction(async tx => {
        await tx.query('UPDATE accounts SET enabled = $1 WHERE id = $2', [true, id]);
        await tx.query('INSERT INTO audit (account_id) VALUES ($1)', [id]);
    });
} finally { await db.close(); }
```

MySQL uses `?` placeholders instead of `$1`. Values must be supplied separately; placeholders do not represent identifiers or SQL syntax. SQL text must be trusted. Never interpolate user input into it. `rows` contains all returned rows; `rowCount` is the driver count (which may be `null` on PostgreSQL). MySQL also returns `insertId` where supplied by the driver. PostgreSQL `RETURNING` rows are available without an additional read.

`withConnection(async session => ...)` reserves a connection until its callback settles. `session.transaction` uses that same connection; `db.transaction` reserves one automatically. A rejected callback rolls back, and a successful callback commits. Nested transactions are rejected. Do not issue transaction control statements or release the connection yourself inside these callbacks. Await all queries and never keep the session after the callback returns. Do not catch a query error and then assume the transaction committed: PostgreSQL may abort the transaction; the helper rejects if PostgreSQL reports a rollback on commit.

For a PostgreSQL read-only snapshot, execute `SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY` as the first statement inside the transaction. Separate `createDatabase` instances can hold the source and destination pools concurrently. There is no distributed transaction across them.

SQL is passed to the selected database, not translated. PostgreSQL casts, JSONB, `RETURNING`, advisory locks, data-modifying CTEs, partial indexes and catalog queries remain PostgreSQL-specific. MySQL requires compatible SQL, and does not provide equivalent atomic `RETURNING` or data-modifying CTE behavior. MySQL DDL can commit implicitly; do not mix it with operations that must roll back atomically. Do not split Fault's write CTE into independent calls. The structured schema migration planner does not model all composite constraints, expression or partial indexes in Fault; use reviewed, dialect-specific migrations. Script files with multiple statements are not supported by this API as a portable operation and must not contain untrusted SQL.

An interrupted commit can leave its outcome unknown; reconcile using an application-specific idempotency key. These APIs do not enforce tenant filters or application authorization: preserve those predicates in every statement.
