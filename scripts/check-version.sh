#!/bin/bash
set -euo pipefail

PACKAGE_NAME=$(jq -er '.name' ./package.json)
LOCAL_VERSION=$(jq -er '.version' ./package.json)

echo "[INFO] Vérification de la version pour $PACKAGE_NAME..."

# Une version dépréciée peut figurer dans le registre sans porter le tag latest.
if ! REGISTRY=$(npm view "$PACKAGE_NAME" dist-tags versions --json); then
    if jq -e '.error.code == "E404"' <<< "$REGISTRY" > /dev/null; then
        echo "Le package est absent du registre npm."
        exit 0
    fi
    echo "Impossible de vérifier les versions sur npm." >&2
    exit 1
fi

if ! REGISTRY=$(jq -ce '
    if type == "array" and length == 1 then .[0] else . end
    | select(type == "object" and (.versions | type == "array"))
' <<< "$REGISTRY"); then
    echo "Liste des versions npm invalide." >&2
    exit 1
fi

if jq -e --arg version "$LOCAL_VERSION" '.versions | index($version) != null' <<< "$REGISTRY" > /dev/null; then
    echo "La version $LOCAL_VERSION a déjà été publiée sur npm. Choisissez un nouveau numéro de version." >&2
    exit 1
fi

REMOTE_VERSION=$(jq -r '."dist-tags".latest // empty' <<< "$REGISTRY")
if [ -z "$REMOTE_VERSION" ]; then
    echo "Le package n'a pas de tag latest et la version $LOCAL_VERSION est disponible."
    exit 0
fi

echo "[INFO] Version locale (./package.json) : $LOCAL_VERSION"
echo "[INFO] Dernière version sur npm       : $REMOTE_VERSION"

# 3. Fonction pour comparer les versions sémantiques (SemVer)
# Utilise la commande 'sort -V' (version sort) intégrée sous Linux
function version_gt() {
    # Teste si la version locale est égale à la version la plus haute après un tri "version"
    [ "$1" = "$(echo -e "$1\n$2" | sort -V | tail -n1)" ] && [ "$1" != "$2" ]
}

# 4. Comparaison
if version_gt "$LOCAL_VERSION" "$REMOTE_VERSION"; then
    echo "✅ Succès : La version locale est supérieure. Prêt pour la publication."
    exit 0
else
    echo "❌ Erreur : La version locale ($LOCAL_VERSION) doit être STRICTEMENT supérieure à la version sur npm ($REMOTE_VERSION)."
    echo "👉 Pensez à lancer : npm version patch"
    exit 1 # Fait planter la pipeline GitHub Actions
fi
