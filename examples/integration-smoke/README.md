# Validation de SQL Connector sur deux bases réelles

Depuis la racine du dépôt, avec Node.js 22 ou 24, npm et Docker Compose disponibles, lancez cette commande.

```bash
bash examples/integration-smoke/run.sh
```

Le script construit une archive avec `npm pack`, l’installe dans un projet temporaire, puis exécute les mêmes scénarios sur MySQL 8.4 et PostgreSQL 16. Il démarre des bases vierges sur des ports locaux attribués par Docker. Il supprime les conteneurs, les volumes et le projet temporaire à la fin.

- Synchronisation de tables liées par une clé étrangère, insertion, lecture, mise à jour et suppression.
- Jointure, filtres combinés, agrégations, tri, pagination et requête personnalisée paramétrée.
- Planification et approbation des migrations, ajout, modification et renommage de colonnes et de tables, vérification du journal et des sauvegardes chiffrées.
- Refus d’une migration destructive sans autorisation, vérification de l’ordre des rollbacks et restauration des données.
- Annulation de la transaction PostgreSQL après un échec à mi-migration.

Le script échoue si l’un des deux moteurs échoue. Lancez-le avec `npm run test:coverage` et `npm run security` pour valider le paquet avant publication.

Les scénarios utilisent des identifiants de migration qui suivent l’ordre d’application. Avec des identifiants personnalisés, conservez cet ordre pour le contrôle du rollback. Le DDL MySQL peut valider une modification intermédiaire même si une instruction suivante échoue.
