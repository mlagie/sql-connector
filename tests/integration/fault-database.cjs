const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createDatabase } = require('../..');

const dialect = process.env.SQLC_DIALECT;
const db = typeof createDatabase === 'function' && createDatabase({ host: '127.0.0.1', port: Number(process.env.SQLC_PORT), user: 'connector', password: 'connector_test', database: 'connector_smoke' }, dialect);
const p = dialect === 'postgres' ? ['$1', '$2'] : ['?', '?'];

test('independent database connections execute parameterized SQL and preserve transaction atomicity', async t => {
    assert.equal(typeof createDatabase, 'function');
    t.after(async () => { await db.query('DROP TABLE IF EXISTS fault_probe'); await db.close(); });
    await db.query('DROP TABLE IF EXISTS fault_probe');
    await db.query('CREATE TABLE fault_probe (id INT PRIMARY KEY, value VARCHAR(100) NOT NULL)');
    const value = "x'); DROP TABLE fault_probe; --";
    const inserted = await db.query(`INSERT INTO fault_probe (id, value) VALUES (${p[0]}, ${p[1]})`, [1, value]);
    assert.equal(inserted.rowCount, 1);
    assert.deepEqual((await db.query(`SELECT value FROM fault_probe WHERE id = ${p[0]}`, [1])).rows[0].value, value);
    await assert.rejects(db.transaction(async tx => {
        await tx.query(`INSERT INTO fault_probe (id, value) VALUES (${p[0]}, ${p[1]})`, [2, 'rolled back']);
        await tx.query(`INSERT INTO fault_probe (id, value) VALUES (${p[0]}, ${p[1]})`, [1, 'duplicate']);
    }));
    assert.equal((await db.query(`SELECT id FROM fault_probe WHERE id = ${p[0]}`, [2])).rows.length, 0);
    await db.transaction(async tx => {
        await tx.query(`INSERT INTO fault_probe (id, value) VALUES (${p[0]}, ${p[1]})`, [3, 'committed']);
    });
    assert.equal((await db.query(`SELECT id FROM fault_probe WHERE id = ${p[0]}`, [3])).rows.length, 1);
});

test('reserved session retains its transaction and cannot be used after release', async () => {
    const local = createDatabase({ host: '127.0.0.1', port: Number(process.env.SQLC_PORT), user: 'connector', password: 'connector_test', database: 'connector_smoke' }, dialect);
    let saved;
    try {
        await local.withConnection(async session => {
            saved = session;
            await session.transaction(async tx => {
                assert.equal((await tx.query('SELECT 1 AS answer')).rows[0].answer, 1);
                await assert.rejects(tx.transaction(async () => {}), /Nested transactions/);
            });
        });
        assert.throws(() => saved.query('SELECT 1'), /closed/);
        assert.equal((await local.query('SELECT 2 AS answer')).rows[0].answer, 2);
    } finally { await local.close(); }
});

test('composite foreign keys reject cross-organization references', async t => {
    const local = createDatabase({ host: '127.0.0.1', port: Number(process.env.SQLC_PORT), user: 'connector', password: 'connector_test', database: 'connector_smoke' }, dialect);
    t.after(async () => { await local.query('DROP TABLE IF EXISTS fault_child'); await local.query('DROP TABLE IF EXISTS fault_parent'); await local.close(); });
    await local.query('DROP TABLE IF EXISTS fault_child');
    await local.query('DROP TABLE IF EXISTS fault_parent');
    await local.query('CREATE TABLE fault_parent (org INT NOT NULL, id INT NOT NULL, PRIMARY KEY (org, id))');
    await local.query('CREATE TABLE fault_child (org INT NOT NULL, id INT NOT NULL, FOREIGN KEY (org, id) REFERENCES fault_parent (org, id))');
    await local.query(`INSERT INTO fault_parent (org, id) VALUES (${p[0]}, ${p[1]})`, [1, 7]);
    await assert.rejects(local.query(`INSERT INTO fault_child (org, id) VALUES (${p[0]}, ${p[1]})`, [2, 7]));
    assert.equal((await local.query('SELECT * FROM fault_child')).rows.length, 0);
});

test('PostgreSQL executes a write CTE atomically and returns all modified rows', { skip: dialect !== 'postgres' }, async t => {
    const local = createDatabase({ host: '127.0.0.1', port: Number(process.env.SQLC_PORT), user: 'connector', password: 'connector_test', database: 'connector_smoke' }, dialect);
    t.after(async () => { await local.query('DROP TABLE IF EXISTS fault_cte'); await local.close(); });
    await local.query('DROP TABLE IF EXISTS fault_cte');
    await local.query('CREATE TABLE fault_cte (id INT PRIMARY KEY, value TEXT NOT NULL)');
    const result = await local.query('WITH added AS (INSERT INTO fault_cte VALUES ($1, $2), ($3, $2) RETURNING id) SELECT id FROM added ORDER BY id', [1, 'v', 2]);
    assert.deepEqual(result.rows, [{ id: 1 }, { id: 2 }]);
    await assert.rejects(local.query('WITH added AS (INSERT INTO fault_cte VALUES ($1, $2), ($1, $2) RETURNING id) SELECT id FROM added', [3, 'v']));
    assert.equal((await local.query('SELECT id FROM fault_cte WHERE id = $1', [3])).rows.length, 0);
});

test('PostgreSQL reports a transaction aborted after a caught SQL error', { skip: dialect !== 'postgres' }, async () => {
    const local = createDatabase({ host: '127.0.0.1', port: Number(process.env.SQLC_PORT), user: 'connector', password: 'connector_test', database: 'connector_smoke' }, dialect);
    try {
        await assert.rejects(local.transaction(async tx => {
            try { await tx.query('SELECT 1 / 0'); } catch {}
        }), /rolled back/);
        assert.equal((await local.query('SELECT 1 AS answer')).rows[0].answer, 1);
    } finally { await local.close(); }
});
