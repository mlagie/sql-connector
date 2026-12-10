# Comparaison de l’inventaire SQL de Fault

L’inventaire source compte 126 appels et 14 fichiers SQL. Le tableau classe chaque appel par son SQL historique. Il décrit la voie d’exécution, pas une validation de chaque requête sur le schéma Fault. Les requêtes PostgreSQL peuvent être transmises à `createDatabase(..., 'postgres').query` avec leurs paramètres, sauf le contrôle transactionnel et les scripts signalés. `Model.customRequest` accepte aussi du SQL paramétré, mais ne remplace pas les résultats complets et les sessions réservées. Le constructeur de requêtes couvre les filtres, jointures et agrégations courantes, pas toutes les expressions ci-dessous.

La présence d’un paramètre `$n` impose son adaptation pour MySQL ; les autres différences SQL peuvent aussi exiger une réécriture. Une étiquette PostgreSQL indique une dépendance au moteur, sans prétendre qu’une traduction MySQL équivalente conserve les mêmes garanties. Les requêtes de test Q071 à Q126 nécessitent elles aussi leurs tables et contraintes. Q053 charge des scripts multi-instructions : leur découpage sûr, leur exécution atomique et la planification automatique des 14 fichiers ne sont pas fournis. Le SQL dynamique doit provenir d’une source de confiance.

| Appel | Comparaison avec les capacités du connecteur |
|---|---|
| Q001 | SQL natif SELECT |
| Q002 | SQL natif SELECT ; syntaxe ou fonctions PostgreSQL ; paramètres $n PostgreSQL ; adapter pour MySQL |
| Q003 | SQL natif SELECT ; syntaxe ou fonctions PostgreSQL |
| Q004 | SQL natif SELECT ; syntaxe ou fonctions PostgreSQL |
| Q005 | SQL natif SELECT ; paramètres $n PostgreSQL ; adapter pour MySQL |
| Q006 | SQL natif SELECT ; syntaxe ou fonctions PostgreSQL ; paramètres $n PostgreSQL ; adapter pour MySQL |
| Q007 | SQL natif SELECT |
| Q008 | SQL natif LOCK ; syntaxe ou fonctions PostgreSQL |
| Q009 | SQL natif SELECT ; paramètres $n PostgreSQL ; adapter pour MySQL |
| Q010 | SQL natif SELECT ; paramètres $n PostgreSQL ; adapter pour MySQL |
| Q011 | SQL natif SELECT ; paramètres $n PostgreSQL ; adapter pour MySQL |
| Q012 | contrôle de transaction : utiliser transaction/session |
| Q013 | SQL natif INSERT ; paramètres $n PostgreSQL ; adapter pour MySQL |
| Q014 | SQL natif INSERT ; paramètres $n PostgreSQL ; adapter pour MySQL |
| Q015 | SQL natif INSERT ; paramètres $n PostgreSQL ; adapter pour MySQL |
| Q016 | contrôle de transaction : utiliser transaction/session |
| Q017 | contrôle de transaction : utiliser transaction/session |
| Q018 | contrôle de transaction : utiliser transaction/session |
| Q019 | contrôle de transaction : utiliser transaction/session |
| Q020 | contrôle de transaction : utiliser transaction/session |
| Q021 | SQL natif SELECT ; syntaxe ou fonctions PostgreSQL ; paramètres $n PostgreSQL ; adapter pour MySQL |
| Q022 | SQL natif UPDATE ; RETURNING PostgreSQL ; paramètres $n PostgreSQL ; adapter pour MySQL |
| Q023 | SQL natif SELECT ; paramètres $n PostgreSQL ; adapter pour MySQL |
| Q024 | SQL natif INSERT ; RETURNING PostgreSQL ; conflit PostgreSQL ; syntaxe ou fonctions PostgreSQL ; paramètres $n PostgreSQL ; adapter pour MySQL |
| Q025 | SQL natif UPDATE ; RETURNING PostgreSQL ; paramètres $n PostgreSQL ; adapter pour MySQL |
| Q026 | SQL natif UPDATE ; RETURNING PostgreSQL ; syntaxe ou fonctions PostgreSQL ; paramètres $n PostgreSQL ; adapter pour MySQL |
| Q027 | SQL natif SELECT ; paramètres $n PostgreSQL ; adapter pour MySQL |
| Q028 | SQL natif SELECT ; syntaxe ou fonctions PostgreSQL ; paramètres $n PostgreSQL ; adapter pour MySQL |
| Q029 | SQL natif SELECT ; syntaxe ou fonctions PostgreSQL ; paramètres $n PostgreSQL ; adapter pour MySQL |
| Q030 | SQL natif SELECT ; paramètres $n PostgreSQL ; adapter pour MySQL |
| Q031 | SQL natif SELECT ; paramètres $n PostgreSQL ; adapter pour MySQL |
| Q032 | SQL natif SELECT ; syntaxe ou fonctions PostgreSQL ; paramètres $n PostgreSQL ; adapter pour MySQL |
| Q033 | SQL natif SELECT ; syntaxe ou fonctions PostgreSQL ; paramètres $n PostgreSQL ; adapter pour MySQL |
| Q034 | SQL natif SELECT ; syntaxe ou fonctions PostgreSQL ; paramètres $n PostgreSQL ; adapter pour MySQL |
| Q035 | SQL natif SELECT ; syntaxe ou fonctions PostgreSQL ; paramètres $n PostgreSQL ; adapter pour MySQL |
| Q036 | SQL natif SELECT ; paramètres $n PostgreSQL ; adapter pour MySQL |
| Q037 | SQL natif INSERT ; RETURNING PostgreSQL ; syntaxe ou fonctions PostgreSQL ; paramètres $n PostgreSQL ; adapter pour MySQL |
| Q038 | SQL natif SELECT ; syntaxe ou fonctions PostgreSQL ; paramètres $n PostgreSQL ; adapter pour MySQL |
| Q039 | SQL natif INSERT ; RETURNING PostgreSQL ; conflit PostgreSQL ; paramètres $n PostgreSQL ; adapter pour MySQL |
| Q040 | SQL natif DELETE ; RETURNING PostgreSQL ; paramètres $n PostgreSQL ; adapter pour MySQL |
| Q041 | SQL natif INSERT ; RETURNING PostgreSQL ; paramètres $n PostgreSQL ; adapter pour MySQL |
| Q042 | SQL natif SELECT ; paramètres $n PostgreSQL ; adapter pour MySQL |
| Q043 | SQL natif WITH ; RETURNING PostgreSQL ; conflit PostgreSQL ; CTE d’écriture atomique PostgreSQL ; syntaxe ou fonctions PostgreSQL ; paramètres $n PostgreSQL ; adapter pour MySQL |
| Q044 | SQL natif SELECT ; paramètres $n PostgreSQL ; adapter pour MySQL |
| Q045 | SQL natif UPDATE ; RETURNING PostgreSQL ; paramètres $n PostgreSQL ; adapter pour MySQL |
| Q046 | SQL natif WITH ; RETURNING PostgreSQL ; syntaxe ou fonctions PostgreSQL ; paramètres $n PostgreSQL ; adapter pour MySQL |
| Q047 | SQL natif UPDATE ; RETURNING PostgreSQL ; paramètres $n PostgreSQL ; adapter pour MySQL |
| Q048 | SQL natif INSERT ; conflit PostgreSQL ; syntaxe ou fonctions PostgreSQL ; paramètres $n PostgreSQL ; adapter pour MySQL |
| Q049 | contrôle de transaction : utiliser transaction/session |
| Q050 | SQL natif SELECT ; syntaxe ou fonctions PostgreSQL |
| Q051 | SQL natif CREATE |
| Q052 | SQL natif SELECT |
| Q053 | fichier SQL dynamique : traitement manuel, voir limites |
| Q054 | SQL natif INSERT ; paramètres $n PostgreSQL ; adapter pour MySQL |
| Q055 | contrôle de transaction : utiliser transaction/session |
| Q056 | contrôle de transaction : utiliser transaction/session |
| Q057 | SQL natif SELECT |
| Q058 | SQL natif SELECT ; syntaxe ou fonctions PostgreSQL ; paramètres $n PostgreSQL ; adapter pour MySQL |
| Q059 | SQL natif SELECT |
| Q060 | SQL natif SELECT ; syntaxe ou fonctions PostgreSQL |
| Q061 | SQL natif SELECT |
| Q062 | SQL natif SELECT ; syntaxe ou fonctions PostgreSQL ; paramètres $n PostgreSQL ; adapter pour MySQL |
| Q063 | SQL natif WITH ; RETURNING PostgreSQL ; conflit PostgreSQL ; syntaxe ou fonctions PostgreSQL ; paramètres $n PostgreSQL ; adapter pour MySQL |
| Q064 | SQL natif SELECT ; syntaxe ou fonctions PostgreSQL ; paramètres $n PostgreSQL ; adapter pour MySQL |
| Q065 | SQL natif UPDATE ; RETURNING PostgreSQL ; paramètres $n PostgreSQL ; adapter pour MySQL |
| Q066 | SQL natif UPDATE ; paramètres $n PostgreSQL ; adapter pour MySQL |
| Q067 | SQL natif SELECT ; syntaxe ou fonctions PostgreSQL ; paramètres $n PostgreSQL ; adapter pour MySQL |
| Q068 | SQL natif SELECT ; paramètres $n PostgreSQL ; adapter pour MySQL |
| Q069 | SQL natif UPDATE ; paramètres $n PostgreSQL ; adapter pour MySQL |
| Q070 | SQL natif UPDATE ; syntaxe ou fonctions PostgreSQL ; paramètres $n PostgreSQL ; adapter pour MySQL |
| Q071 | SQL natif CREATE |
| Q072 | SQL natif INSERT ; paramètres $n PostgreSQL ; adapter pour MySQL |
| Q073 | SQL natif INSERT ; conflit PostgreSQL ; paramètres $n PostgreSQL ; adapter pour MySQL |
| Q074 | SQL natif CREATE |
| Q075 | SQL natif INSERT ; conflit PostgreSQL ; paramètres $n PostgreSQL ; adapter pour MySQL |
| Q076 | SQL natif INSERT ; conflit PostgreSQL ; paramètres $n PostgreSQL ; adapter pour MySQL |
| Q077 | SQL natif INSERT ; conflit PostgreSQL ; paramètres $n PostgreSQL ; adapter pour MySQL |
| Q078 | SQL natif INSERT ; conflit PostgreSQL ; paramètres $n PostgreSQL ; adapter pour MySQL |
| Q079 | SQL natif SELECT ; paramètres $n PostgreSQL ; adapter pour MySQL |
| Q080 | SQL natif SELECT ; paramètres $n PostgreSQL ; adapter pour MySQL |
| Q081 | SQL natif INSERT ; conflit PostgreSQL ; paramètres $n PostgreSQL ; adapter pour MySQL |
| Q082 | SQL natif DELETE ; paramètres $n PostgreSQL ; adapter pour MySQL |
| Q083 | SQL natif INSERT ; paramètres $n PostgreSQL ; adapter pour MySQL |
| Q084 | SQL natif INSERT ; paramètres $n PostgreSQL ; adapter pour MySQL |
| Q085 | SQL natif INSERT ; paramètres $n PostgreSQL ; adapter pour MySQL |
| Q086 | SQL natif SELECT ; paramètres $n PostgreSQL ; adapter pour MySQL |
| Q087 | SQL natif SELECT ; paramètres $n PostgreSQL ; adapter pour MySQL |
| Q088 | SQL natif SELECT ; paramètres $n PostgreSQL ; adapter pour MySQL |
| Q089 | SQL natif UPDATE ; paramètres $n PostgreSQL ; adapter pour MySQL |
| Q090 | SQL natif UPDATE ; paramètres $n PostgreSQL ; adapter pour MySQL |
| Q091 | SQL natif DELETE ; paramètres $n PostgreSQL ; adapter pour MySQL |
| Q092 | SQL natif INSERT ; paramètres $n PostgreSQL ; adapter pour MySQL |
| Q093 | SQL natif INSERT ; RETURNING PostgreSQL ; paramètres $n PostgreSQL ; adapter pour MySQL |
| Q094 | SQL natif DELETE ; paramètres $n PostgreSQL ; adapter pour MySQL |
| Q095 | SQL natif SELECT ; paramètres $n PostgreSQL ; adapter pour MySQL |
| Q096 | SQL natif INSERT ; paramètres $n PostgreSQL ; adapter pour MySQL |
| Q097 | SQL natif INSERT ; paramètres $n PostgreSQL ; adapter pour MySQL |
| Q098 | SQL natif INSERT ; paramètres $n PostgreSQL ; adapter pour MySQL |
| Q099 | SQL natif INSERT ; paramètres $n PostgreSQL ; adapter pour MySQL |
| Q100 | SQL natif SELECT ; paramètres $n PostgreSQL ; adapter pour MySQL |
| Q101 | SQL natif INSERT ; paramètres $n PostgreSQL ; adapter pour MySQL |
| Q102 | SQL natif INSERT ; paramètres $n PostgreSQL ; adapter pour MySQL |
| Q103 | SQL natif INSERT ; paramètres $n PostgreSQL ; adapter pour MySQL |
| Q104 | SQL natif INSERT ; paramètres $n PostgreSQL ; adapter pour MySQL |
| Q105 | SQL natif INSERT ; paramètres $n PostgreSQL ; adapter pour MySQL |
| Q106 | SQL natif INSERT ; paramètres $n PostgreSQL ; adapter pour MySQL |
| Q107 | SQL natif INSERT ; paramètres $n PostgreSQL ; adapter pour MySQL |
| Q108 | SQL natif INSERT ; paramètres $n PostgreSQL ; adapter pour MySQL |
| Q109 | SQL natif SELECT ; paramètres $n PostgreSQL ; adapter pour MySQL |
| Q110 | SQL natif INSERT ; paramètres $n PostgreSQL ; adapter pour MySQL |
| Q111 | SQL natif SELECT ; syntaxe ou fonctions PostgreSQL ; paramètres $n PostgreSQL ; adapter pour MySQL |
| Q112 | SQL natif UPDATE ; RETURNING PostgreSQL ; syntaxe ou fonctions PostgreSQL ; paramètres $n PostgreSQL ; adapter pour MySQL |
| Q113 | SQL natif SELECT ; paramètres $n PostgreSQL ; adapter pour MySQL |
| Q114 | SQL natif SELECT ; paramètres $n PostgreSQL ; adapter pour MySQL |
| Q115 | SQL natif SELECT ; paramètres $n PostgreSQL ; adapter pour MySQL |
| Q116 | SQL natif SELECT ; paramètres $n PostgreSQL ; adapter pour MySQL |
| Q117 | SQL natif SELECT ; paramètres $n PostgreSQL ; adapter pour MySQL |
| Q118 | SQL natif INSERT ; paramètres $n PostgreSQL ; adapter pour MySQL |
| Q119 | SQL natif UPDATE ; paramètres $n PostgreSQL ; adapter pour MySQL |
| Q120 | SQL natif SELECT ; paramètres $n PostgreSQL ; adapter pour MySQL |
| Q121 | SQL natif SELECT ; paramètres $n PostgreSQL ; adapter pour MySQL |
| Q122 | SQL natif SELECT ; paramètres $n PostgreSQL ; adapter pour MySQL |
| Q123 | SQL natif SELECT ; paramètres $n PostgreSQL ; adapter pour MySQL |
| Q124 | SQL natif SELECT |
| Q125 | SQL natif SELECT ; syntaxe ou fonctions PostgreSQL |
| Q126 | SQL natif INSERT ; RETURNING PostgreSQL ; paramètres $n PostgreSQL ; adapter pour MySQL |

## Contraintes des migrations

Les fichiers 001 à 013 utilisent des clés composites, des références composites, des contraintes CHECK, des valeurs calculées et des index partiels ou fonctionnels ; `db/test/bootstrap.sql` crée des bases. Le planificateur de schéma ne représente pas l’ensemble de ces objets et ne doit pas être considéré comme une conversion automatique de ces scripts. Appliquer des migrations PostgreSQL relues par un mécanisme adapté ; la compatibilité MySQL demande une conception et des tests séparés. Les migrations MySQL peuvent valider implicitement les transactions.

Les requêtes d’invitation Q043 et de réconciliation Q063 utilisent des CTE d’écriture : elles doivent rester des instructions atomiques PostgreSQL. Les filtres d’organisation, les contraintes de clés étrangères et les verrous doivent rester en place. La double connexion source/destination ne constitue pas une transaction distribuée. Voir [les limites et exemples de l’API](fr/BASES_ET_TRANSACTIONS.md).
