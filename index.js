const { Model } = require("./src/models/Model");
const { ModelInstance } = require("./src/models/ModelInstance");
const { connect, logout } = require("./src/db/connect");
const { createDatabase } = require("./src/db/database");
const {Schema} = require("./src/models/Schema");
const { sqlTypeMap } = require("./src/utils/sqlTypeMap");
const {
    Migration,
    MigrationPlan,
    MigrationStore,
    MigrationRunner,
    SchemaDiffer,
    SchemaInspector,
    } = require("./src/migration");
const { MigrationError, DestructiveMigrationError, MigrationChecksumError } = require("./src/migration/errors");

let client = {};

module.exports = {
    client,
    connect,
    createDatabase,
    logout,
    Schema,
    Model,
    ModelInstance,
    sqlTypeMap,
    Migration,
    MigrationPlan,
    MigrationStore,
    MigrationRunner,
    SchemaDiffer,
    SchemaInspector,
    MigrationError,
    DestructiveMigrationError,
    MigrationChecksumError
};
