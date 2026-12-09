const { getSafe } = require("../utils/security/safe");
const { DestructiveMigrationError } = require("./errors");

function normalizeType(type) {
    const value = String(type ?? "").toLowerCase();

    const aliases = {
        string: "varchar",
        varchar: "varchar",
        character_varying: "varchar",
        "character varying": "varchar",

        integer: "integer",
        number: "integer",
        int: "integer",
        int4: "integer",

        bigint: "bigint",
        int8: "bigint",

        boolean: "boolean",
        bool: "boolean",

        float: "float",
        double: "float",
        double_precision: "float",
        numeric: "decimal",

        date: "date",
        datetime: "datetime",
        timestamp: "timestamp",

        text: "text",
        object: "jsonb",
        json: "jsonb",
        jsonb: "jsonb"
    };

    return getSafe(aliases, value) || value;
}

const NUMERIC_TYPES = new Set(['integer', 'bigint', 'smallint', 'decimal', 'float', 'real']);

function normalizeNumericDefault(value, type) {
    if (!NUMERIC_TYPES.has(type) || (typeof value !== 'number' && typeof value !== 'string')) return value;
    const text = String(value);
    const decimal = /^([+-]?)(\d+)(?:\.(\d+))?$/.exec(text);
    if (!decimal) return text;

    const [, sign, integral, fraction = ''] = decimal;
    const whole = integral.replace(/^0+(?=\d)/, '');
    const tail = fraction.replace(/0+$/, '');
    const negative = sign === '-' && (whole !== '0' || tail) ? '-' : '';
    return negative + whole + (tail ? `.${tail}` : '');
}

function normalizeField(field) {
    const type = normalizeType(field.type);
    return {
        type,
        length: field.length ?? null,
        required: Boolean(field.required || field.primary_key),
        default: normalizeNumericDefault(field.default ?? null, type),
        unique: Boolean(field.unique),
        auto_increment: Boolean(field.auto_increment) ||
            (typeof field.customize === "string" && /\bGENERATED\s+(?:ALWAYS|BY\s+DEFAULT)\s+AS\s+IDENTITY\b/i.test(field.customize)),
        primary_key: Boolean(field.primary_key)
    };
}

function equivalentField(a, b) {
    return JSON.stringify(normalizeField(a)) === JSON.stringify(normalizeField(b));
}

class SchemaDiffer {
    constructor(options = {}) {
        this.allowDestructiveChanges = Boolean(
            options.allowDestructiveChanges
        );

        this.allowDropTables = Boolean(
            options.allowDropTables
        );
    }

    diff(desired, current) {
        const operations = [];

        const desiredTables = desired.tables || {};
        const currentTables = current.tables || {};
        const renamedTables = new Set();

        for (const [tableName, desiredTable] of Object.entries(desiredTables)) {
            const desiredColumns = desiredTable.columns || {};
            let currentTableName = tableName;
            let currentTable = getSafe(currentTables, tableName);

            if (!currentTable && desiredTable.oldname) {
                if (desiredTable.oldname === tableName) {
                    throw new Error(`Table '${tableName}' cannot have oldname equal to itself.`);
                }
                const oldTable = getSafe(currentTables, desiredTable.oldname);
                if (oldTable) {
                    if (renamedTables.has(desiredTable.oldname)) {
                        throw new Error(`Table '${desiredTable.oldname}' is used by multiple oldname declarations.`);
                    }
                    operations.push({ type: "renameTable", oldName: desiredTable.oldname, newName: tableName });
                    renamedTables.add(desiredTable.oldname);
                    currentTableName = tableName;
                    currentTable = oldTable;
                }
            } else if (currentTable && desiredTable.oldname && desiredTable.oldname !== tableName && getSafe(currentTables, desiredTable.oldname)) {
                throw new Error(`Cannot rename table '${desiredTable.oldname}' to '${tableName}' because '${tableName}' already exists.`);
            }

            // Table does not exist yet.
            if (!currentTable) {
                operations.push({
                    type: "createTable",
                    table: currentTableName,
                    schema: desiredColumns
                });

                continue;
            }

            const currentColumns = getSafe(currentTable, "columns") || {};

            /*
             * First pass:
             * detect explicit renames using `oldname`.
             *
             * We deliberately do not guess renames.
             */
            const renameOperations = [];
            const renamedFrom = new Set();
            const renamedTo = new Set();

            for (const [newName, field] of Object.entries(desiredColumns)) {
                const oldName = field?.oldname;

                if (!oldName) {
                    continue;
                }

                if (oldName === newName) {
                    throw new Error(
                        `Column '${newName}' cannot have oldname equal to itself.`
                    );
                }

                if (!getSafe(currentColumns, oldName)) {
                    if (getSafe(currentColumns, newName)) continue;
                    throw new Error(
                        `Column '${oldName}' specified by oldname for '${tableName}.${newName}' does not exist.`
                    );
                }

                if (getSafe(currentColumns, newName)) {
                    throw new Error(
                        `Cannot rename '${tableName}.${oldName}' to '${newName}' because '${newName}' already exists.`
                    );
                }

                if (renamedFrom.has(oldName)) {
                    throw new Error(
                        `Column '${tableName}.${oldName}' is used by multiple oldname declarations.`
                    );
                }
                const operation = {
                    type: "renameColumn",
                    table: currentTableName,
                    oldName,
                    newName
                };

                renameOperations.push(operation);
                renamedFrom.add(oldName);
                renamedTo.add(newName);
            }

            /*
             * Add rename operations first.
             */
            operations.push(...renameOperations);

            /*
             * Build a virtual representation of the current schema
             * after applying the renames.
             *
             * This is important because:
             *
             * email -> email_address
             *
             * followed by:
             *
             * email_address VARCHAR(255) -> VARCHAR(512)
             *
             * must generate:
             *
             * RENAME COLUMN
             * ALTER COLUMN
             */
            const virtualCurrentColumns = {
                ...currentColumns
            };

            for (const operation of renameOperations) {
                virtualCurrentColumns[operation.newName] =
                    virtualCurrentColumns[operation.oldName];

                delete virtualCurrentColumns[operation.oldName];
            }

            /*
             * Second pass:
             * detect removed columns.
             *
             * Deletions are emitted BEFORE additions/alterations so that a
             * dropped primary key column (e.g. `uuid`) releases its PRIMARY KEY
             * before a new one (e.g. `id`) is added; otherwise PostgreSQL fails
             * with "multiple primary keys for table".
             *
             * Renamed columns are excluded because their old name
             * intentionally disappears from the desired schema.
             */
            for (const currentName of Object.keys(currentColumns)) {
                if (renamedFrom.has(currentName)) {
                    continue;
                }

                if (!getSafe(desiredColumns, currentName)) {
                    const operation = {
                        type: "dropColumn",
                        table: currentTableName,
                        column: currentName,
                        destructive: true
                    };

                    if (!this.allowDestructiveChanges) {
                        throw new DestructiveMigrationError(
                            `Dropping column '${tableName}.${currentName}' requires allowDestructiveChanges=true.`,
                            operation
                        );
                    }

                    operations.push(operation);
                }
            }
            /*
             * Third pass:
             * detect additions and modifications (after the deletions).
             */
            for (const [columnName, field] of Object.entries(desiredColumns)) {
                const currentField = getSafe(virtualCurrentColumns, columnName);

                if (!currentField) {
                    operations.push({
                        type: "addColumn",
                        table: currentTableName,
                        column: columnName,
                        field
                    });

                    continue;
                }

                if (!equivalentField(field, currentField)) {
                    operations.push({
                        type: "alterColumn",
                        table: currentTableName,
                        column: columnName,
                        field,
                        previous: currentField
                    });
                }
            }

        }

        /*
         * Detect removed tables.
         */
        for (const tableName of Object.keys(currentTables)) {
            if (!getSafe(desiredTables, tableName) && !renamedTables.has(tableName)) {
                const operation = {
                    type: "dropTable",
                    table: tableName,
                    destructive: true
                };

                if (!this.allowDropTables) {
                    throw new DestructiveMigrationError(
                        `Dropping table '${tableName}' requires allowDropTables=true.`,
                        operation
                    );
                }

                operations.push(operation);
            }
        }

        return operations;
    }
}

module.exports = {
    SchemaDiffer
};
