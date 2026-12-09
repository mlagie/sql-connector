function escapeOrderDirection(direction) {
    const normalized = String(direction ?? "ASC").toUpperCase();

    if (normalized !== "ASC" && normalized !== "DESC") {
        throw new Error(`Invalid SQL sort direction: ${direction}`);
    }

    return normalized;
}

function schemaInteger(value, fallback, label, minimum = 1) {
    if (value === undefined || value === null) return fallback;
    if (!Number.isSafeInteger(value) || value < minimum) {
        throw new TypeError(`Invalid SQL ${label}. Expected an integer greater than or equal to ${minimum}.`);
    }
    return value;
}

module.exports = {
    escapeOrderDirection,
    schemaInteger
};
