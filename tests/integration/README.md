# Fault database integration checks

Start the disposable MySQL and PostgreSQL services from `examples/integration-smoke/compose.yml`. Obtain their published localhost ports with `docker compose port`, then run the test separately for each service:

```sh
SQLC_DIALECT=mysql SQLC_PORT=<mysql-port> node --test tests/integration/fault-database.cjs
SQLC_DIALECT=postgres SQLC_PORT=<postgres-port> node --test tests/integration/fault-database.cjs
```

These tests create and drop tables named `fault_probe`, `fault_parent`, `fault_child`, and `fault_cte` in the `connector_smoke` database. Use only a disposable database; they are not safe for an existing application database.
