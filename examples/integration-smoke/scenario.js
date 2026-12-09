const assert = require('node:assert/strict');
const { mkdtemp, readFile, readdir, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { test } = require('node:test');
const { connect, logout, Model, Schema, Migration, DestructiveMigrationError } = require('@mlagie/sql-connector');

const dialect = process.env.SQLC_SMOKE_DIALECT;
const port = Number(process.env.SQLC_SMOKE_PORT);
const nameWithPunctuation = "O'Reilly \\ Archive";
const primaryKey = { type: Number, primary_key: true };
const teamSchema = new Schema({ id: primaryKey, label: { type: String, length: 120 } });
const memberFields = {
    id: primaryKey,
    team_id: { type: Number, required: true, foreignKey: 'teams(id)' },
    label: { type: String, length: 100, required: true },
    points: { type: Number, required: true, default: 0 }
};
const noteSchema = new Schema({ id: primaryKey, body: { type: String, length: 120 } });

async function checkQueries(teams, members) {
    await teams.save({ id: 1, label: 'Engineering' });
    await assert.rejects(members.save({ id: 99, team_id: 99, label: 'Orphan' }), error =>
        error.code === '23503' || error.code === 'ER_NO_REFERENCED_ROW_2');
    await members.save({ id: 1, team_id: 1, label: nameWithPunctuation, points: 4 });
    await members.save({ id: 2, team_id: 1, label: 'Ada', points: 8 });
    await members.save({ id: 3, team_id: 1, label: 'Grace', points: 2 });

    const [joined] = await members.find({
        select: ['members.id', { col: 'teams.label', as: 'team_label' }],
        join: { table: 'teams', on: 'members.team_id = teams.id' },
        where: { 'members.label': nameWithPunctuation }
    });
    assert.deepEqual(joined.toJSON(), { id: 1, team_label: 'Engineering' });

    const filtered = await members.find({
        where: { AND: [{ points: { BETWEEN: [2, 8] } }, { NOT: { id: { IN: [3] } } }] },
        orderBy: [{ field: 'points', direction: 'DESC' }],
        limit: 1,
        offset: 1
    });
    assert.deepEqual(filtered.map(row => row.id), [1]);

    const [aggregate] = await members.find({
        select: ['team_id', { sum: 'points', as: 'total_points' }, { count: { label: nameWithPunctuation }, as: 'matching' }],
        where: { id: { '>': 0 } },
        groupBy: ['team_id'],
        having: { team_id: { '=': 1 } }
    });
    assert.equal(Number(aggregate.total_points), 14);
    assert.equal(Number(aggregate.matching), 1);
    assert.equal(await members.count({ where: { OR: [{ label: { ILIKE: 'ad%' } }, { id: 1 }] } }), 2);

    const parameter = dialect === 'postgres' ? '$1' : '?';
    const raw = await members.customRequest(`SELECT label FROM members WHERE id = ${parameter}`, [1]);
    assert.equal(raw.label, nameWithPunctuation);
    const [ada] = await members.find({ where: { id: 2 } });
    const [instanceResult] = await ada.customRequest(`SELECT points FROM members WHERE id = ${parameter}`, [2]);
    assert.equal(instanceResult.points, 8);
    assert.equal(await ada.updateOne({ points: 9 }), 1);
    assert.equal((await members.find({ where: { id: 2 } }))[0].points, 9);
    assert.equal(await ada.delete(), 1);
    assert.equal(await members.delete({ id: 3 }), 1);
    await assert.rejects(members.delete({ where: {} }), /non-empty WHERE/);
    await assert.rejects(members.find({ join: { table: 'teams', on: 'members.team_id > teams.id' } }), /Invalid JOIN/);
    assert.equal(await members.count(), 1);
}

async function checkTemporalQueries() {
    const events = new Model('events', new Schema({ uuid: { type: 'Uuid', primary_key: true }, recorded_at: Date }));
    await Model.syncAllTables();
    const uuid = await events.generate_uuid();
    assert.match(uuid, /^[0-9a-f-]{36}$/i);
    await events.save({ uuid, recorded_at: new Date('2026-01-15T12:00:00Z') });
    const [event] = await events.find({ select: [{ dateFormat: ['recorded_at', '%Y-%m'], as: 'period' }] });
    assert.equal(event.period, '2026-01');
    await events.dropTable();
}

async function applyFirstMigration(migration, teams, members, directory) {
    const upgraded = new Model('members', new Schema({
        ...memberFields,
        label: { ...memberFields.label, length: 180 },
        title: { type: String, length: 80 }
    }));
    const notes = new Model('notes', noteSchema);
    const plan = await migration.plan({ id: '001_expand', models: [teams, upgraded, notes] });
    assert.deepEqual(plan.operations.map(operation => operation.type).sort(), ['addColumn', 'alterColumn', 'createTable'], JSON.stringify(plan.operations));
    await assert.rejects(plan.execute(), /must be approved/);
    assert.equal((await plan.approve().execute()).applied, true);
    assert.equal(await upgraded.count(), 1);
    const [member] = await upgraded.find({ where: { id: 1 } });
    assert.equal(member.label, nameWithPunctuation);
    assert.equal(await member.updateOne({ title: 'Maintainer' }), 1);
    await notes.save({ id: 1, body: 'Keep this after rollback' });
    assert.equal(await members.count(), 1);

    const [history] = await migration.status();
    assert.equal(history.id, plan.id);
    assert.equal(history.checksum, plan.checksum);
    assert.ok(Number.isFinite(new Date(history.applied_at).getTime()));
    assert.ok((await readdir(directory)).includes('001_expand.meta.json.enc'));
    assert.ok((await readdir(join(directory, 'backups'))).includes('001_expand.json.enc'));
    const encrypted = await readFile(join(directory, '001_expand.sql.enc'), 'utf8');
    assert.ok(!encrypted.includes('ALTER TABLE'));
    assert.equal((await migration.plan()).hasChanges(), false);
    return { upgraded, notes };
}

async function checkRenamesAndRollback(migration, teams, upgraded, notes) {
    const renamed = new Model('members', new Schema({
        id: memberFields.id,
        team_id: memberFields.team_id,
        display_label: { ...memberFields.label, length: 180, oldname: 'label' },
        points: memberFields.points,
        title: { type: String, length: 80 }
    }));
    const archived = new Model('archived_notes', noteSchema, { oldname: 'notes' });
    const renamePlan = await migration.plan({ id: '002_rename', models: [teams, renamed, archived] });
    assert.deepEqual(renamePlan.operations.map(operation => operation.type).sort(), ['renameColumn', 'renameTable']);
    await renamePlan.approve().execute();
    assert.equal((await renamed.find())[0].display_label, nameWithPunctuation);
    assert.equal((await archived.find())[0].body, 'Keep this after rollback');
    assert.equal((await migration.plan()).hasChanges(), false);

    const reduced = new Model('members', new Schema({
        id: memberFields.id,
        team_id: memberFields.team_id,
        display_label: { ...memberFields.label, length: 180 },
        points: memberFields.points
    }));
    await assert.rejects(migration.plan({ models: [teams, reduced] }), DestructiveMigrationError);
    const dropPlan = await migration.plan({
        id: '003_drop', models: [teams, reduced], allowDestructiveChanges: true, allowDropTables: true
    });
    assert.deepEqual(dropPlan.operations.map(operation => operation.type).sort(), ['dropColumn', 'dropTable']);
    await assert.rejects(dropPlan.approve().execute(), /allowDestructiveChanges=true/);
    await dropPlan.execute({ allowDestructiveChanges: true });
    await assert.rejects(migration.rollback(renamePlan.id), /not the latest applied migration/);
    assert.equal((await migration.rollback(dropPlan.id)).rolledBack, true);
    assert.equal((await renamed.find())[0].title, 'Maintainer');
    assert.equal((await archived.find())[0].body, 'Keep this after rollback');
    assert.equal((await migration.rollback(renamePlan.id)).rolledBack, true);
    assert.equal((await upgraded.find())[0].label, nameWithPunctuation);
    assert.equal((await notes.find())[0].body, 'Keep this after rollback');
    assert.deepEqual((await migration.status()).map(row => row.id), ['001_expand']);
    assert.equal((await migration.rollback('001_expand')).rolledBack, true);
    assert.equal((await upgraded.find())[0].label, nameWithPunctuation);
    assert.equal((await upgraded.find())[0].title, undefined);
    assert.deepEqual(await migration.status(), []);
}

test(`packed SQL Connector on ${dialect}`, { timeout: 45_000 }, async t => {
    assert.ok(['mysql', 'postgres'].includes(dialect));
    assert.ok(Number.isInteger(port) && port > 0);
    const directory = await mkdtemp(join(tmpdir(), 'sqlc-example-migrations-'));
    t.after(() => rm(directory, { recursive: true, force: true }));
    await connect({ host: '127.0.0.1', port, user: 'connector', password: 'connector_test', database: 'connector_smoke' }, dialect);
    t.after(() => logout());

    const teams = new Model('teams', teamSchema);
    const members = new Model('members', new Schema(memberFields));
    await t.test('creates related tables and runs real CRUD and parameterized queries', async () => {
        await Model.syncAllTables();
        await Model.syncAllTables();
        await checkQueries(teams, members);
        await checkTemporalQueries();
    });
    const migration = new Migration({ directory, encryptionKey: 'smoke-test-key', retention: '1d', models: [teams, members] });
    await t.test('applies and rolls back real schema and data migrations', async () => {
        const { upgraded, notes } = await applyFirstMigration(migration, teams, members, directory);
        await checkRenamesAndRollback(migration, teams, upgraded, notes);
        assert.equal((await migration.plan({ models: [teams, members] })).hasChanges(), false);
    });
    if (dialect === 'postgres') {
        await t.test('reverts earlier DDL if a PostgreSQL migration fails halfway through', async () => {
            const incompatible = new Model('members', new Schema({
                ...memberFields,
                temporary_label: { type: String, length: 40 },
                missing_required_data: { type: String, required: true }
            }));
            const plan = await migration.plan({ models: [teams, incompatible], id: '004_atomicity' });
            assert.deepEqual(plan.operations.map(operation => operation.column), ['temporary_label', 'missing_required_data']);
            await assert.rejects(plan.approve().execute(), error => error.code === '23502');
            assert.ok(!Object.hasOwn((await members.find())[0].toJSON(), 'temporary_label'));
            assert.deepEqual(await migration.status(), []);
        });
    }
});
