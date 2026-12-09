const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { Migration, MigrationPlan, SchemaInspector } = require('../index');
const { PostgreSQLDialect } = require('../src/db/dialects');
const { cloneSnapshot, modelsToSnapshot, snapshotChecksum } = require('../src/migration/SchemaSnapshot');

const originalColumns = [{ column_name: 'id', udt_name: 'int4', is_nullable: 'YES' }];
const articles = { name: 'articles', schema: { schemaDict: { id: { type: Number } } } };
const withTitle = { name: 'articles', schema: { schemaDict: { id: { type: Number }, title: { type: String } } } };

describe('Migration public API', () => {
    let directory;

    beforeEach(async () => {
        directory = await fs.mkdtemp(path.join(os.tmpdir(), 'sql-connector-migration-'));
    });

    afterEach(async () => {
        await fs.rm(directory, { recursive: true, force: true });
    });

    function setup(models = [articles], retention = '1d') {
        const dialect = new PostgreSQLDialect();
        const queries = dialect.introspectionQueries();
        const originalRows = [{ id: 1 }];
        const applied = [];
        let columns = [...originalColumns];
        const addTitle = dialect.addColumn('articles', 'title', { type: String });
        const dropTitle = dialect.dropColumn('articles', 'title');

        const connection = {
            query: jest.fn(async (sql, parameters) => {
                switch (sql) {
                    case queries.tables:
                        return { rows: [{ TABLE_NAME: 'sql_connector_migrations' }, { table_name: 'articles' }, {}] };
                    case queries.columns:
                        return { rows: parameters[0] === 'articles' ? columns : [] };
                    case 'SELECT * FROM "articles"':
                        return { rows: originalRows };
                    case dialect.selectMigrations():
                        return { rows: [...applied] };
                    case dialect.insertMigration():
                        applied.push({ id: parameters[0], checksum: parameters[1] });
                        break;
                    case dialect.deleteMigration():
                        expect(parameters).toEqual([applied[0].id]);
                        applied.pop();
                        break;
                    case addTitle:
                        columns = [...originalColumns, { column_name: 'title', udt_name: 'varchar', is_nullable: 'YES' }];
                        break;
                    case dropTitle:
                        columns = [...originalColumns];
                        break;
                    case 'DELETE FROM "articles";':
                    case 'INSERT INTO "articles" ("id") VALUES ($1);':
                    case dialect.createMigrationTable():
                    case 'BEGIN':
                    case 'COMMIT':
                        break;
                    default:
                        throw new Error(`Unexpected test query: ${sql}`);
                }
                return { rows: [] };
            })
        };

        const options = { connection, dialect, directory, encryptionKey: 'test-key', models, retention };
        return { connection, queries, options, addTitle, dropTitle };
    }

    test('plans, approves, applies and rolls back a schema change with an encrypted backup', async () => {
        const { connection, queries, options, addTitle, dropTitle } = setup();
        const migration = new Migration(options);
        const plan = await migration.plan({ id: 'add_title', models: [withTitle] });

        expect(plan.toJSON()).toMatchObject({ id: 'add_title', dialect: 'postgres', hasChanges: true, destructive: false, sql: addTitle });
        expect(plan.previousSnapshot.tables.articles.columns).toHaveProperty('id');
        expect(plan.destructiveChanges()).toEqual([]);
        await expect(plan.execute()).rejects.toThrow('must be approved');
        expect(connection.query).toHaveBeenCalledWith(queries.columns, ['articles']);
        expect(connection.query).not.toHaveBeenCalledWith(addTitle, []);

        await expect(plan.approve().execute()).resolves.toMatchObject({ applied: true });
        await expect(migration.status()).resolves.toEqual([{ id: plan.id, checksum: plan.checksum }]);
        await expect(migration.store.readBackup(plan.id)).resolves.toMatchObject({ tables: { articles: [{ id: 1 }] } });
        await expect(migration.store.readSnapshot()).resolves.toEqual(JSON.parse(JSON.stringify(plan.snapshot)));

        await expect(Migration.rollback(plan.id, options)).resolves.toMatchObject({ rolledBack: true, migrationId: plan.id });
        expect(connection.query).toHaveBeenCalledWith(dropTitle, []);
        expect(connection.query).toHaveBeenCalledWith('INSERT INTO "articles" ("id") VALUES ($1);', [1]);
        await expect(Migration.status(options)).resolves.toEqual([]);
        await expect(migration.store.readSnapshot()).resolves.toEqual(JSON.parse(JSON.stringify(plan.previousSnapshot)));
        await expect(migration.cleanup()).resolves.toBe(0);
    });

    test('uses the saved snapshot as history and skips execution when the database matches', async () => {
        const { connection, options, addTitle } = setup();
        const migration = new Migration(options);
        const previousSnapshot = { version: 1, tables: {} };
        await migration.store.writeSnapshot(previousSnapshot);

        const outcome = await Migration.migrate({ ...options, name: 'existing schema' });
        expect(outcome.applied).toBe(false);
        expect(outcome.plan.id).toMatch(/_existing_schema$/);
        expect(outcome.plan.previousSnapshot).toEqual(previousSnapshot);
        expect(connection.query).not.toHaveBeenCalledWith(addTitle, []);
        await expect(migration.rollback()).rejects.toThrow('A migration id is required');
    });

    test('backs up only tables already present in the database', async () => {
        const { connection, options } = setup();
        const migration = new Migration(options);

        await migration.backupManager.backupTables(['articles', 'new_table'], 'existing_only');
        await expect(migration.store.readBackup('existing_only')).resolves.toMatchObject({
            tables: { articles: [{ id: 1 }] }
        });
        expect(connection.query).not.toHaveBeenCalledWith('SELECT * FROM "new_table"', []);
    });

    test('treats missing table or column rows as empty introspection results', async () => {
        const { options, queries } = setup();
        const connection = { query: jest.fn().mockResolvedValue({}) };
        const inspector = new SchemaInspector(connection, options.dialect);

        await expect(inspector.inspect()).resolves.toEqual({ version: 1, tables: {} });
        connection.query.mockResolvedValueOnce({ rows: [{ table_name: 'articles' }] });
        await expect(inspector.inspect()).resolves.toEqual({ version: 1, tables: { articles: { columns: {} } } });
        expect(connection.query).toHaveBeenCalledWith(queries.columns, ['articles']);
    });

    test('supports automatic approval and explicit approval bypass, with backups disabled', async () => {
        const automatic = setup([withTitle], null);
        const autoOutcome = await Migration.migrate({ ...automatic.options, id: 'automatic' });
        expect(autoOutcome).toMatchObject({ applied: true, backupPath: null, plan: { approved: true } });
        expect(automatic.connection.query).not.toHaveBeenCalledWith('SELECT * FROM "articles"', []);

        const manual = setup([withTitle], null);
        const options = { ...manual.options, dialect: 'postgres', id: 'manual', approve: false };
        await expect(Migration.migrate(options)).rejects.toThrow('must be approved');
        await expect(Migration.migrate({ ...options, requireApproval: false })).resolves.toMatchObject({
            applied: true, plan: { approved: false }
        });
    });

    test('validates inputs and supports plans detached from a runner', async () => {
        expect(() => new Migration()).toThrow('No database connection');
        expect(() => modelsToSnapshot([{ name: 'missingSchema' }])).toThrow('invalid Model');

        const { options } = setup();
        const snapshot = modelsToSnapshot([articles]);
        const cloned = cloneSnapshot(snapshot);
        expect(cloned).toEqual(snapshot);
        expect(cloned).not.toBe(snapshot);
        expect(snapshotChecksum(cloned)).toBe(snapshotChecksum(snapshot));

        const plan = new MigrationPlan({
            operations: [{ type: 'dropTable', table: 'articles', destructive: true }],
            sql: options.dialect.dropTable('articles'), snapshot, previousSnapshot: snapshot, dialect: options.dialect
        });
        expect(plan.hasDestructiveChanges()).toBe(true);
        expect(plan.destructiveChanges()).toEqual(plan.operations);
        await expect(plan.execute()).rejects.toThrow('not attached to a Migration runner');
        const connection = { promise: () => ({ query: jest.fn().mockResolvedValue([[]]) }) };
        await expect(Migration.plan({ ...options, connection, dialect: undefined })).resolves.toMatchObject({ dialect: 'mysql' });
    });
});
