# Bases indépendantes et transactions

`createDatabase(config, dialect)` crée un pool indépendant sans modifier la connexion globale utilisée par `connect` et les modèles. Le dialecte vaut `mysql` par défaut ou `postgres`. Fermez chaque pool avec `await db.close()`.

```js
const { createDatabase } = require('@mlagie/sql-connector');
const db = createDatabase({ host: 'localhost', user: 'app', password: process.env.DB_PASSWORD, database: 'app' }, 'postgres');
try {
    const resultat = await db.query('SELECT id FROM accounts WHERE email = $1', [email]);
    console.log(resultat.rows, resultat.rowCount);
    await db.transaction(async tx => {
        await tx.query('UPDATE accounts SET enabled = $1 WHERE id = $2', [true, id]);
        await tx.query('INSERT INTO audit (account_id) VALUES ($1)', [id]);
    });
} finally { await db.close(); }
```

Avec MySQL, utilisez `?` à la place de `$1`. Passez les valeurs séparément ; un paramètre ne remplace ni un identifiant ni une portion de syntaxe SQL. Le texte SQL doit être fiable : n’y interpolez pas de données utilisateur. `rows` contient toutes les lignes retournées ; `rowCount` contient le nombre fourni par le pilote, éventuellement `null` avec PostgreSQL. MySQL peut aussi retourner `insertId`. Les lignes PostgreSQL de `RETURNING` sont directement accessibles.

`withConnection(async session => ...)` réserve une connexion pendant le rappel. `session.transaction` utilise cette même connexion ; `db.transaction` en réserve une automatiquement. Un rappel rejeté annule la transaction, un rappel réussi la valide. Les transactions imbriquées sont refusées. N’exécutez pas vous-même de commandes de transaction dans ces rappels. Attendez chaque requête et ne réutilisez pas la session après le rappel. Si une erreur SQL est interceptée dans PostgreSQL, la transaction peut rester en échec ; le connecteur rejette la validation lorsque PostgreSQL indique une annulation.

Pour une lecture PostgreSQL cohérente et en lecture seule, exécutez `SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY` comme première instruction de la transaction. Deux instances peuvent gérer simultanément la source et la destination. Aucune transaction distribuée ne les lie.

Le SQL est transmis au moteur sans traduction. Les conversions PostgreSQL, JSONB, `RETURNING`, verrous consultatifs, CTE d’écriture, index partiels et requêtes de catalogue restent spécifiques à PostgreSQL. MySQL nécessite des requêtes compatibles et ne fournit pas d’équivalent atomique général à `RETURNING` ou aux CTE d’écriture. Le DDL MySQL peut provoquer une validation implicite ; ne le mélangez pas avec des opérations devant être annulées ensemble. Ne découpez pas une CTE d’écriture de Fault en appels indépendants. Le planificateur de migrations ne modélise pas toutes les contraintes composites et tous les index partiels ou fonctionnels de Fault : utilisez des migrations propres au moteur et relues. L’exécution portable de fichiers contenant plusieurs instructions n’est pas fournie par cette API ; ces fichiers ne doivent jamais contenir de SQL non fiable.

Une interruption pendant la validation peut laisser son résultat inconnu ; réconciliez alors l’opération à l’aide d’une clé d’idempotence. L’API ne vérifie ni les filtres d’organisation ni les autorisations : conservez ces conditions dans chaque requête.
