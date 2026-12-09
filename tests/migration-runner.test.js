const { createDialect } = require("../src/db/dialects");
const { MigrationPlan } = require("../src/migration/MigrationPlan");
const { MigrationRunner } = require("../src/migration/MigrationRunner");

const migrationId = "20261209090000_accounts";
const idField = { type: "integer", primary_key: true };
const emailField = { type: "string", length: 120 };
const addEmail = { type: "addColumn", table: "accounts", column: "email", field: emailField };
const addEmailSql = 'ALTER TABLE "accounts" ADD COLUMN "email" VARCHAR(120);';
const renameAccounts = { type: "renameTable", oldName: "users", newName: "accounts" };
const renameAccountsSql = 'ALTER TABLE "users" RENAME TO "accounts";';
const previousSnapshot = { tables: { users: { columns: { id: idField } } } };
const snapshot = { tables: { accounts: { columns: { id: idField, email: emailField } } } };
const backupPath = "backups/accounts.json";

function setup() {
    const dialect = createDialect("postgres");
    jest.spyOn(dialect, "transaction").mockImplementation(async (_connection, run) => run());

    const connection = { query: jest.fn().mockResolvedValue({ rows: [] }) };
    const store = {
        writeMigration: jest.fn().mockResolvedValue(undefined),
        removeMigration: jest.fn().mockResolvedValue(undefined),
        writeSnapshot: jest.fn().mockResolvedValue(undefined),
        cleanup: jest.fn().mockResolvedValue(undefined),
        readMigration: jest.fn().mockResolvedValue(null),
        validateChecksum: jest.fn(),
        readBackup: jest.fn().mockResolvedValue(null)
    };
    const backupManager = { backupTables: jest.fn().mockResolvedValue(backupPath) };
    const runner = new MigrationRunner({ connection, dialect, store, backupManager });

    function makePlan(operations = [addEmail]) {
        return new MigrationPlan({
            id: migrationId,
            operations,
            sql: operations.map(operation => runner.sqlForOperation(operation)).join("\n"),
            snapshot,
            previousSnapshot,
            dialect,
            executor: (plan, options) => runner.execute(plan, options)
        });
    }

    function setApplied(rows) {
        connection.query.mockImplementation(async sql => ({
            rows: sql === dialect.selectMigrations() ? rows : []
        }));
    }

    return { runner, dialect, connection, store, backupManager, makePlan, setApplied };
}

function expectBefore(first, second) {
    expect(first.mock.invocationCallOrder[0]).toBeLessThan(second.mock.invocationCallOrder[0]);
}

afterEach(() => {
    jest.restoreAllMocks();
});

describe("applying migrations", () => {
    test("skips an empty plan before checking approval or accessing the database", async () => {
        const { runner, connection, backupManager, makePlan } = setup();
        const plan = makePlan([]);

        await expect(runner.execute(plan)).resolves.toEqual({ applied: false, reason: "no-changes", plan });
        expect(connection.query).not.toHaveBeenCalled();
        expect(backupManager.backupTables).not.toHaveBeenCalled();
    });

    test("requires approval by default", async () => {
        const { connection, makePlan } = setup();

        await expect(makePlan().execute()).rejects.toThrow("Migration must be approved");
        expect(connection.query).not.toHaveBeenCalled();
    });

    test("requires explicit permission for destructive operations even with approval", async () => {
        const { connection, makePlan } = setup();
        const plan = makePlan([{ type: "dropTable", table: "accounts", destructive: true }]).approve();

        await expect(plan.execute()).rejects.toThrow("Destructive migration requires allowDestructiveChanges=true");
        expect(connection.query).not.toHaveBeenCalled();
    });

    test("accepts explicitly disabling approval and permitting destructive operations", async () => {
        const { connection, makePlan } = setup();
        const plan = makePlan([{ type: "dropTable", table: "accounts", destructive: true }]);

        await expect(plan.execute({ requireApproval: false, allowDestructiveChanges: true }))
            .resolves.toEqual({ applied: true, plan, backupPath });
        expect(connection.query).toHaveBeenCalledWith('DROP TABLE "accounts";', []);
    });

    test.each([
        { description: "skips a migration with the same checksum", sameChecksum: true },
        { description: "rejects a migration with a different checksum", sameChecksum: false }
    ])("$description", async ({ sameChecksum }) => {
        const { dialect, backupManager, store, makePlan, setApplied } = setup();
        const plan = makePlan().approve();
        setApplied([{ id: "other", checksum: "other" }, {
            id: migrationId,
            checksum: sameChecksum ? plan.checksum : "previous-checksum"
        }]);

        if (sameChecksum) {
            await expect(plan.execute()).resolves.toEqual({ applied: false, reason: "already-applied", plan });
        } else {
            await expect(plan.execute()).rejects.toThrow("already applied with a different checksum");
        }
        expect(backupManager.backupTables).not.toHaveBeenCalled();
        expect(store.writeMigration).not.toHaveBeenCalled();
        expect(dialect.transaction).not.toHaveBeenCalled();
    });

    test("backs up each affected table and writes rollback metadata before executing SQL", async () => {
        const { dialect, connection, store, backupManager, makePlan, setApplied } = setup();
        const renameEmail = { type: "renameColumn", table: "accounts", oldName: "email", newName: "contact" };
        const plan = makePlan([renameAccounts, addEmail, renameEmail]).approve();
        setApplied([{ id: "previous", checksum: "previous-checksum" }]);

        await expect(plan.execute()).resolves.toEqual({ applied: true, plan, backupPath });

        expect(backupManager.backupTables).toHaveBeenCalledWith(["accounts", "users"], migrationId);
        expect(store.writeMigration).toHaveBeenCalledWith(plan);
        expect(dialect.transaction).toHaveBeenCalledWith(connection, expect.any(Function));
        expectBefore(backupManager.backupTables, store.writeMigration);
        expectBefore(store.writeMigration, dialect.transaction);
        expectBefore(dialect.transaction, store.writeSnapshot);
        expectBefore(store.writeSnapshot, store.cleanup);
        expect(store.writeSnapshot).toHaveBeenCalledWith(snapshot);
        const migrationQueries = connection.query.mock.calls.filter(([sql]) =>
            sql !== dialect.createMigrationTable() && sql !== dialect.selectMigrations()
        );
        const insert = migrationQueries.at(-1);
        const appliedAt = insert[1][2];
        expect(appliedAt).toBeInstanceOf(Date);
        expect(Number.isFinite(appliedAt.getTime())).toBe(true);
        expect(migrationQueries).toEqual([
            [renameAccountsSql, []],
            [addEmailSql, []],
            ['ALTER TABLE "accounts" RENAME COLUMN "email" TO "contact";', []],
            [dialect.insertMigration(), [migrationId, plan.checksum, appliedAt, appliedAt]]
        ]);
    });

    test("does not start a transaction if saving rollback metadata fails", async () => {
        const { dialect, store, backupManager, makePlan } = setup();
        const error = new Error("cannot write migration metadata");
        store.writeMigration.mockRejectedValue(error);

        await expect(makePlan().approve().execute()).rejects.toBe(error);
        expect(backupManager.backupTables).toHaveBeenCalledWith(["accounts"], migrationId);
        expect(dialect.transaction).not.toHaveBeenCalled();
        expect(store.writeSnapshot).not.toHaveBeenCalled();
    });

    test.each([
        ["metadata removal succeeds", undefined],
        ["metadata removal fails", new Error("cannot remove migration metadata")]
    ])("preserves the migration SQL error when %s", async (_description, removalError) => {
        const { dialect, connection, store, makePlan } = setup();
        const error = new Error("cannot add email");
        connection.query.mockImplementation(async sql => {
            if (sql === addEmailSql) throw error;
            return { rows: [] };
        });
        if (removalError) store.removeMigration.mockRejectedValue(removalError);

        await expect(makePlan().approve().execute()).rejects.toBe(error);
        expect(connection.query).not.toHaveBeenCalledWith(dialect.insertMigration(), expect.any(Array));
        expect(store.removeMigration).toHaveBeenCalledWith(migrationId);
        expect(store.writeSnapshot).not.toHaveBeenCalled();
        expect(store.cleanup).not.toHaveBeenCalled();
    });

    test("reports snapshot and cleanup failures without undoing an applied migration", async () => {
        const { store, makePlan } = setup();
        const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
        store.writeSnapshot.mockRejectedValue(new Error("disk full"));
        store.cleanup.mockRejectedValue(new Error("access denied"));
        const plan = makePlan().approve();
        const warnings = [
            "Migration applied but schema snapshot could not be written: disk full",
            "Migration applied but cleanup failed: access denied"
        ];

        await expect(plan.execute()).resolves.toEqual({ applied: true, plan, backupPath, warnings });
        expect(warn.mock.calls).toEqual(warnings.map(warning => [warning]));
        expect(store.removeMigration).not.toHaveBeenCalled();
    });
});

describe("rolling back migrations", () => {
    test("rejects an unapplied migration without reading rollback metadata", async () => {
        const { runner, store, setApplied } = setup();
        setApplied([{ id: "other", checksum: "other" }]);

        await expect(runner.rollback(migrationId)).rejects.toThrow("is not applied");
        expect(store.readMigration).not.toHaveBeenCalled();
    });

    test("rejects an older migration without reading rollback metadata", async () => {
        const { runner, store, setApplied } = setup();
        setApplied([{ id: migrationId, checksum: "applied" }, { id: "newer", checksum: "newer" }]);

        await expect(runner.rollback(migrationId)).rejects.toThrow("is not the latest applied migration");
        expect(store.readMigration).not.toHaveBeenCalled();
    });

    test("rejects an applied migration without rollback metadata", async () => {
        const { runner, dialect, store, setApplied } = setup();
        setApplied([{ id: migrationId, checksum: "applied" }]);

        await expect(runner.rollback(migrationId)).rejects.toThrow("Rollback metadata");
        expect(store.readMigration).toHaveBeenCalledWith(migrationId);
        expect(store.readBackup).not.toHaveBeenCalled();
        expect(dialect.transaction).not.toHaveBeenCalled();
    });

    test("checks the stored checksum before loading a backup", async () => {
        const { runner, store, setApplied } = setup();
        setApplied([{ id: migrationId, checksum: "applied" }]);
        store.readMigration.mockResolvedValue({ checksum: "mismatch", operations: [addEmail] });
        const error = new Error("checksum mismatch");
        store.validateChecksum.mockImplementation(() => { throw error; });

        await expect(runner.rollback(migrationId)).rejects.toBe(error);
        expect(store.validateChecksum).toHaveBeenCalledWith("mismatch", "applied");
        expect(store.readBackup).not.toHaveBeenCalled();
    });

    test("does not touch the schema without a backup when the inverse would drop a column", async () => {
        const { runner, dialect, store, setApplied } = setup();
        setApplied([{ id: migrationId, checksum: "applied" }]);
        store.readMigration.mockResolvedValue({ checksum: "applied", operations: [addEmail] });

        await expect(runner.rollback(migrationId)).rejects.toThrow("Rollback aborted");
        expect(dialect.transaction).not.toHaveBeenCalled();
        expect(store.writeSnapshot).not.toHaveBeenCalled();
    });

    test("can reverse a rename without a backup and roll back out of order when requested", async () => {
        const { runner, dialect, connection, store, setApplied } = setup();
        setApplied([{ id: migrationId, checksum: "applied" }, { id: "newer", checksum: "newer" }]);
        store.readMigration.mockResolvedValue({ checksum: "applied", operations: [renameAccounts] });

        await expect(runner.rollback(migrationId, { allowOutOfOrder: true })).resolves.toEqual({
            rolledBack: true,
            migrationId,
            operations: [{ type: "renameTable", oldName: "accounts", newName: "users" }],
            backupPath: null
        });
        expect(connection.query.mock.calls.slice(-2)).toEqual([
            ['ALTER TABLE "accounts" RENAME TO "users";', []],
            [dialect.deleteMigration(), [migrationId]]
        ]);
        expect(store.writeSnapshot).toHaveBeenCalledWith({ tables: {} });
    });

    test("reverses operations in order, restores backed-up rows and clears the applied record", async () => {
        const { runner, dialect, connection, store, setApplied } = setup();
        const operations = [renameAccounts, addEmail];
        setApplied([{ id: migrationId, checksum: "applied" }]);
        store.readMigration.mockResolvedValue({ checksum: "applied", operations, previousSnapshot });
        store.readBackup.mockResolvedValue({
            tables: {
                users: [{ id: 1, handle: "first" }, { handle: "second", id: 2 }],
                empty_table: []
            }
        });

        await expect(runner.rollback(migrationId)).resolves.toEqual({
            rolledBack: true,
            migrationId,
            operations: [
                { type: "dropColumn", table: "accounts", column: "email", destructive: true },
                { type: "renameTable", oldName: "accounts", newName: "users" }
            ],
            backupPath: null
        });
        expect(connection.query.mock.calls.slice(-7)).toEqual([
            ['ALTER TABLE "accounts" DROP COLUMN "email";', []],
            ['ALTER TABLE "accounts" RENAME TO "users";', []],
            ['DELETE FROM "users";', []],
            ['INSERT INTO "users" ("id", "handle") VALUES ($1, $2);', [1, "first"]],
            ['INSERT INTO "users" ("id", "handle") VALUES ($1, $2);', [2, "second"]],
            ['DELETE FROM "empty_table";', []],
            [dialect.deleteMigration(), [migrationId]]
        ]);
        expectBefore(dialect.transaction, store.writeSnapshot);
        expect(store.writeSnapshot).toHaveBeenCalledWith(previousSnapshot);
    });

    test("keeps the applied migration record when backup rows are invalid", async () => {
        const { runner, dialect, connection, store, setApplied } = setup();
        setApplied([{ id: migrationId, checksum: "applied" }]);
        store.readMigration.mockResolvedValue({ checksum: "applied", operations: [], previousSnapshot });
        store.readBackup.mockResolvedValue({ tables: { users: { id: 1 } } });

        await expect(runner.rollback(migrationId)).rejects.toThrow("Invalid backup rows for table 'users'");
        expect(connection.query).not.toHaveBeenCalledWith('DELETE FROM "users";', []);
        expect(connection.query).not.toHaveBeenCalledWith(dialect.deleteMigration(), [migrationId]);
        expect(store.writeSnapshot).not.toHaveBeenCalled();
    });

    test("accepts a backup without a tables property", async () => {
        const { runner, connection } = setup();

        await expect(runner.restoreBackup({})).resolves.toBeUndefined();
        expect(connection.query).not.toHaveBeenCalled();
    });
});

describe("converting migration operations", () => {
    test.each([
        [
            { type: "createTable", table: "users", schema: { id: idField } },
            { type: "dropTable", table: "users", destructive: true },
            'DROP TABLE "users";'
        ],
        [
            { type: "renameColumn", table: "users", oldName: "email", newName: "contact" },
            { type: "renameColumn", table: "users", oldName: "contact", newName: "email" },
            'ALTER TABLE "users" RENAME COLUMN "contact" TO "email";'
        ],
        [
            { type: "alterColumn", table: "users", column: "email", previous: emailField },
            { type: "alterColumn", table: "users", column: "email", field: emailField },
            'ALTER TABLE "users" ALTER COLUMN "email" TYPE VARCHAR(120), ALTER COLUMN "email" DROP NOT NULL, ALTER COLUMN "email" DROP DEFAULT;'
        ],
        [
            { type: "alterColumn", table: "users", column: "id" },
            { type: "alterColumn", table: "users", column: "id", field: idField },
            'ALTER TABLE "users" ALTER COLUMN "id" TYPE INTEGER, ALTER COLUMN "id" SET NOT NULL, ALTER COLUMN "id" DROP DEFAULT;'
        ],
        [
            { type: "dropColumn", table: "users", column: "id" },
            { type: "addColumn", table: "users", column: "id", field: idField },
            'ALTER TABLE "users" ADD COLUMN "id" INTEGER NOT NULL PRIMARY KEY;'
        ],
        [
            { type: "dropTable", table: "users" },
            { type: "createTable", table: "users", schema: { id: idField } },
            'CREATE TABLE IF NOT EXISTS "users" ("id" INTEGER NOT NULL PRIMARY KEY);'
        ],
        [
            { type: "dropTable", table: "accounts" },
            { type: "createTable", table: "accounts", schema: { email: emailField } },
            'CREATE TABLE IF NOT EXISTS "accounts" ("email" VARCHAR(120));'
        ]
    ])("reverses %j using metadata and produces SQL", (operation, expected, sql) => {
        const { runner } = setup();
        const metadata = {
            previousSnapshot: { tables: { ...previousSnapshot.tables, accounts: { email: emailField } } },
            operations: [operation]
        };

        const inverse = runner.buildRollbackOperations(metadata);
        expect(inverse).toEqual([expected]);
        expect(runner.sqlForOperation(inverse[0])).toBe(sql);
    });

    test.each([
        [{ type: "alterColumn", table: "users", column: "email" }, "previous definition is missing"],
        [{ type: "dropColumn", table: "users", column: "email" }, "previous schema is missing"],
        [{ type: "dropTable", table: "users" }, "previous schema is missing"],
        [{ type: "unknown" }, "Unsupported rollback operation: unknown"]
    ])("rejects %j when it cannot be reversed", (operation, message) => {
        const { runner } = setup();

        expect(() => runner.buildRollbackOperations({ operations: [operation] })).toThrow(message);
    });

    test("rejects unsupported SQL operations", () => {
        const { runner } = setup();

        expect(() => runner.sqlForOperation({ type: "unknown" })).toThrow("Unsupported migration operation: unknown");
    });
});
