const { getDialect } = require("../../db/dialects");

module.exports = (aggregateType, field, values) => {
    if (typeof field === 'string') return `${aggregateType}(${getDialect().escape(field)})`;
    if (field instanceof Array && field !== null) return field.map(col => `${aggregateType}(${getDialect().escape(col)})`).join(' + ');
    if (field instanceof Object) {
        const [key, value] = Object.entries(field)[0];
        const dialect = getDialect();
        const column = dialect.escape(key);
        if (value === null) return `${aggregateType}(CASE WHEN ${column} IS NULL THEN 1 END)`;
        const placeholder = dialect.getPlaceholder(values.length);
        values.push(value);
        return `${aggregateType}(CASE WHEN ${column} = ${placeholder} THEN 1 END)`;
    }
    throw new Error(`Invalid field type for ${aggregateType}. Must be a string, array, or object.`);
}
