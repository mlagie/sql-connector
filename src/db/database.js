const mysql = require('mysql2');
const { Pool } = require('pg');

function createDatabase(config, dialect = 'mysql') {
    if (!['mysql', 'postgres'].includes(dialect)) throw new Error(`Unsupported dialect: ${dialect}`);
    const pool = dialect === 'postgres' ? new Pool(config) : mysql.createPool(config).promise();
    let closed = false;

    async function execute(connection, sql, values = []) {
        if (typeof sql !== 'string' || !sql.trim() || !Array.isArray(values)) {
            throw new TypeError('Queries require SQL text and an array of parameters.');
        }
        if (dialect === 'postgres') {
            const result = await connection.query(sql, values);
            return { rows: result.rows, rowCount: result.rowCount, command: result.command };
        }
        const [result] = values.length ? await connection.execute(sql, values) : await connection.query(sql);
        return { rows: Array.isArray(result) ? result : [], rowCount: Array.isArray(result) ? result.length : result.affectedRows, insertId: result.insertId };
    }

    async function withConnection(callback) {
        if (typeof callback !== 'function') throw new TypeError('A connection callback is required.');
        if (closed) throw new Error('Database is closed.');
        const connection = dialect === 'postgres' ? await pool.connect() : await pool.getConnection();
        let active = true;
        let discard = false;
        const session = {
            query(sql, values = []) {
                if (!active) throw new Error('Session is closed.');
                return execute(connection, sql, values);
            },
            async transaction(work) {
                if (!active) throw new Error('Session is closed.');
                if (typeof work !== 'function') throw new TypeError('A transaction callback is required.');
                if (session.inTransaction) throw new Error('Nested transactions are not supported.');
                session.inTransaction = true;
                try {
                    await execute(connection, 'BEGIN');
                    try {
                        const result = await work(session);
                        const commit = await execute(connection, 'COMMIT');
                        if (dialect === 'postgres' && commit.command !== 'COMMIT') throw new Error('Transaction was rolled back by PostgreSQL.');
                        return result;
                    } catch (error) {
                        try { await execute(connection, 'ROLLBACK'); } catch { discard = true; }
                        throw error;
                    }
                } finally { session.inTransaction = false; }
            }
        };
        try { return await callback(session); }
        finally {
            active = false;
            if (dialect === 'postgres') connection.release(discard);
            else if (discard) connection.destroy();
            else connection.release();
        }
    }

    return {
        query(sql, values = []) {
            if (closed) throw new Error('Database is closed.');
            return execute(pool, sql, values);
        },
        withConnection,
        transaction(callback) { return withConnection(session => session.transaction(callback)); },
        async close() { if (!closed) { closed = true; await pool.end(); } }
    };
}

module.exports = { createDatabase };
