const fs = require("fs/promises");
const os = require("os");
const path = require("path");
const { MigrationStore } = require("../src/migration/MigrationStore");
const { decrypt } = require("../src/migration/crypto");
const { MigrationChecksumError } = require("../src/migration/errors");

describe("MigrationStore identifier validation", () => {
    const store = new MigrationStore();

    test.each(["../outside", "sub/path", "..", "", "contains.dot", 123])(
        "rejects unsafe file identifier %s",
        id => expect(() => store.validateId(id)).toThrow("Invalid migration or backup identifier.")
    );

    test("accepts generated timestamp and slug identifiers", () => {
        expect(() => store.validateId("20261026091530_create_schema-v2")).not.toThrow();
    });
});

describe("MigrationStore filesystem lifecycle", () => {
    const encryptionKey = "migration-store-test-key";
    const backupContent = { users: [{ id: 1, name: "Ada Lovelace" }] };
    const plan = {
        id: "002_create_users",
        dialect: "postgres",
        sql: 'CREATE TABLE "users" ("id" INTEGER PRIMARY KEY);\n',
        checksum: "users-checksum",
        operations: [{ type: "createTable", table: "users" }],
        previousSnapshot: { tables: {} },
        snapshot: { tables: { users: { columns: { id: { type: "integer" } } } } }
    };

    let tempDirectory;
    let directory;

    beforeEach(async () => {
        tempDirectory = await fs.mkdtemp(path.join(os.tmpdir(), "migration-store-"));
        directory = path.join(tempDirectory, "migrations");
    });

    afterEach(async () => {
        jest.restoreAllMocks();
        await fs.rm(tempDirectory, { recursive: true, force: true });
    });

    test("writes encrypted SQL and metadata, lists sorted migrations, and removes both files", async () => {
        const store = new MigrationStore({ directory, encryptionKey });
        expect(await store.listMigrationFiles()).toEqual([]);

        const sqlPath = path.join(directory, `${plan.id}.sql.enc`);
        const metadataPath = path.join(directory, `${plan.id}.meta.json.enc`);
        expect(await store.writeMigration(plan)).toBe(sqlPath);
        await store.writeMigration({ ...plan, id: "001_prepare_schema" });
        await fs.writeFile(path.join(directory, "notes.txt"), "migration notes");

        const sqlPayload = await fs.readFile(sqlPath, "utf8");
        expect(sqlPayload).not.toContain(plan.sql.trim());
        expect(decrypt(sqlPayload, encryptionKey)).toBe(plan.sql);
        expect(await fs.readFile(metadataPath, "utf8")).not.toContain(plan.checksum);
        expect(await store.readMigration(plan.id)).toEqual({
            version: 1,
            id: plan.id,
            dialect: plan.dialect,
            checksum: plan.checksum,
            operations: plan.operations,
            previousSnapshot: plan.previousSnapshot,
            snapshot: plan.snapshot
        });
        expect(await store.listMigrationFiles()).toEqual(["001_prepare_schema.sql.enc", "002_create_users.sql.enc"]);

        await store.removeMigration(plan.id);
        await store.removeMigration(plan.id);
        expect(await store.readMigration(plan.id)).toBeNull();
        await expect(fs.stat(sqlPath)).rejects.toMatchObject({ code: "ENOENT" });
        await expect(fs.stat(metadataPath)).rejects.toMatchObject({ code: "ENOENT" });
        expect(await store.listMigrationFiles()).toEqual(["001_prepare_schema.sql.enc"]);
    });

    test("writes encrypted backups to the configured directory and removes expired backups", async () => {
        const backupDirectory = path.join(tempDirectory, "archive");
        const store = new MigrationStore({ directory, backupDirectory, encryptionKey, retention: "1h" });
        const now = Date.UTC(2026, 0, 1, 12);
        jest.spyOn(Date, "now").mockReturnValue(now);

        const expiredPath = await store.writeBackup("expired", backupContent);
        const freshPath = await store.writeBackup("fresh", backupContent);
        expect(expiredPath).toBe(path.join(backupDirectory, "expired.json.enc"));
        expect(freshPath).toBe(path.join(backupDirectory, "fresh.json.enc"));
        expect(await fs.readFile(freshPath, "utf8")).not.toContain(backupContent.users[0].name);
        expect(await store.readBackup("fresh")).toEqual(backupContent);
        await fs.utimes(expiredPath, new Date(now - 3_600_000), new Date(now - 3_600_000));
        await fs.utimes(freshPath, new Date(now - 60_000), new Date(now - 60_000));

        expect(await store.cleanup()).toBe(1);
        expect(await store.readBackup("expired")).toBeNull();
        expect(await store.readBackup("fresh")).toEqual(backupContent);
        expect(await store.cleanup(now)).toBe(0);
    });

    test("skips backup writes and cleanup when retention is disabled", async () => {
        const store = new MigrationStore({ directory, encryptionKey });

        expect(await store.writeBackup("skipped", backupContent)).toBeNull();
        const backupDirectory = path.join(directory, "backups");
        expect(await fs.readdir(backupDirectory)).toEqual([]);
        const existingBackup = path.join(backupDirectory, "existing.json.enc");
        await fs.writeFile(existingBackup, "existing backup");

        expect(await store.cleanup()).toBe(0);
        expect(await fs.readFile(existingBackup, "utf8")).toBe("existing backup");
    });

    test("reads a missing snapshot and round-trips a saved snapshot", async () => {
        const store = new MigrationStore({ directory, encryptionKey });

        expect(await store.readSnapshot()).toBeNull();
        const snapshotPath = path.join(directory, "schema.snapshot.json");
        expect(await store.writeSnapshot(plan.snapshot)).toBe(snapshotPath);
        expect(JSON.parse(await fs.readFile(snapshotPath, "utf8"))).toEqual(plan.snapshot);
        expect(await store.readSnapshot()).toEqual(plan.snapshot);
        await fs.writeFile(snapshotPath, "{");
        await expect(store.readSnapshot()).rejects.toThrow(SyntaxError);
    });

    test("uses the environment key when no encryption key is provided", async () => {
        jest.replaceProperty(process, "env", {
            ...process.env,
            SQL_CONNECTOR_MIGRATION_KEY: encryptionKey
        });
        const store = new MigrationStore({ directory, retention: "1h" });

        const backupPath = await store.writeBackup("environment-key", backupContent);
        const payload = await fs.readFile(backupPath, "utf8");
        expect(JSON.parse(decrypt(payload, encryptionKey))).toEqual(backupContent);
    });

    test("rejects encrypted reads and writes without an encryption key", async () => {
        jest.replaceProperty(process, "env", { ...process.env });
        delete process.env.SQL_CONNECTOR_MIGRATION_KEY;
        const store = new MigrationStore({ directory, retention: "1h" });

        await expect(store.writeMigration(plan)).rejects.toThrow("An encryption key is required to write migration files.");
        await expect(store.readMigration(plan.id)).rejects.toThrow("An encryption key is required to read migration files.");
        await expect(store.writeBackup("backup", backupContent)).rejects.toThrow("An encryption key is required to write backups.");
        await expect(store.readBackup("backup")).rejects.toThrow("An encryption key is required to read backups.");
    });

    test("reports invalid encrypted files", async () => {
        const store = new MigrationStore({ directory, encryptionKey });
        await store.ensureDirectories();
        await fs.writeFile(path.join(directory, `${plan.id}.meta.json.enc`), "invalid metadata");
        await fs.writeFile(path.join(directory, "backups", "invalid.json.enc"), "invalid backup");

        await expect(store.readMigration(plan.id)).rejects.toThrow("Unsupported encrypted migration format.");
        await expect(store.readBackup("invalid")).rejects.toThrow("Unsupported encrypted migration format.");
    });
});

describe("MigrationStore checksum validation", () => {
    const store = new MigrationStore();

    test("accepts a matching checksum", () => {
        expect(() => store.validateChecksum("same", "same")).not.toThrow();
    });

    test("reports the expected and actual checksums on mismatch", () => {
        const validate = () => store.validateChecksum("actual", "expected");

        expect(validate).toThrow(MigrationChecksumError);
        expect(validate).toThrow("Migration checksum mismatch. Expected expected, got actual.");
    });
});
