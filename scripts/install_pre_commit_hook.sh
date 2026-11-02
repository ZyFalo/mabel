#!/usr/bin/env bash
# install_pre_commit_hook.sh — instala el hook pre-commit del repositorio.
#
# El hook hace dos cosas antes de cada commit:
#   1. BLOQUEA el commit si lo preparado trae un secreto
#      (`scripts/buscar_secretos.py --preparado`; cambio `proteccion-de-secretos`).
#      Corre siempre, toque o no documentos.
#   2. Si el commit toca documentos, verifica sus referencias
#      (`scripts/verify_docs.py --staged --report-only`). Esa parte avisa y no
#      bloquea: las violaciones las bloquea el CI.
#
# Uso:
#   bash scripts/install_pre_commit_hook.sh
#
# Idempotente: re-ejecutar sobre-escribe el hook existente.
# Un hook no se versiona: hay que instalarlo en cada clon (el CI vuelve a
# comprobar los secretos sobre el árbol, así que un clon sin hook no es una
# brecha, pero sí avisa tarde).
# Para desinstalar: rm "$(git rev-parse --git-path hooks/pre-commit)"

set -euo pipefail

REPO_ROOT="$(git rev-parse --show-toplevel)"
# `--git-path` y no `$REPO_ROOT/.git/hooks`: en un worktree `.git` es un archivo,
# y los hooks viven en el directorio común. Puede devolver una ruta relativa, y lo
# es al directorio desde el que se pregunta: por eso se pregunta desde la raíz.
HOOK="$(git -C "$REPO_ROOT" rev-parse --git-path hooks/pre-commit)"
case "$HOOK" in
    /*) ;;
    *) HOOK="$REPO_ROOT/$HOOK" ;;
esac
mkdir -p "$(dirname "$HOOK")"

cat > "$HOOK" <<'EOF'
#!/usr/bin/env bash
# Pre-commit hook generado por scripts/install_pre_commit_hook.sh.
#
# 1. Secretos: BLOQUEA. Corre `scripts/buscar_secretos.py --preparado` sobre lo
#    que está en el índice. Sale con 1 si encuentra algo y con 2 si no pudo
#    comprobar; las dos cosas detienen el commit, porque una comprobación que no
#    se pudo hacer no es una comprobación hecha. El aviso nunca imprime el valor.
# 2. Documentos: verifica que no haya dead pointers, line refs out-of-range,
#    YAML frontmatter inválido en agents, ni numbering gaps en sections.
#    Modo --report-only (avisa, no bloquea): las violaciones las bloquea el CI.

set -e

REPO_ROOT="$(git rev-parse --show-toplevel)"
cd "$REPO_ROOT"

PYTHON="$REPO_ROOT/backend/.venv/bin/python"
if [ ! -x "$PYTHON" ]; then
    PYTHON="$(command -v python3 || command -v python || true)"
fi

# --- 1. Secretos --------------------------------------------------------------
if [ -f "$REPO_ROOT/scripts/buscar_secretos.py" ]; then
    if [ -z "$PYTHON" ]; then
        echo "[pre-commit] COMMIT BLOQUEADO: no hay Python con el que buscar secretos, y lo que no se pudo mirar no está mirado." >&2
        echo "[pre-commit] Instala Python 3 o crea backend/.venv. Saltar el hook (git commit --no-verify) solo mueve el aviso al CI." >&2
        exit 1
    fi
    ESTADO=0
    "$PYTHON" "$REPO_ROOT/scripts/buscar_secretos.py" --preparado || ESTADO=$?
    if [ "$ESTADO" -ne 0 ]; then
        echo "" >&2
        echo "[pre-commit] COMMIT BLOQUEADO: la búsqueda de secretos salió con $ESTADO (arriba, qué y dónde)." >&2
        echo "[pre-commit] Quita el valor del archivo y vuelve a prepararlo (git add). Si era real, rótalo." >&2
        echo "[pre-commit] Un marcador (<contraseña>) no se bloquea. Saltar el hook (git commit --no-verify)" >&2
        echo "[pre-commit] solo mueve el aviso al CI, que mira el árbol entero y también bloquea." >&2
        exit 1
    fi
fi

# --- 2. Documentos ------------------------------------------------------------
TOUCHED=$(git diff --cached --name-only --diff-filter=ACMR | grep -E '^(docs/.*\.md|CLAUDE\.md|\.claude/agents/AGENT_.*\.md)$' || true)
if [ -z "$TOUCHED" ]; then
    exit 0
fi

echo "[pre-commit] verificando docs..."

if [ -z "$PYTHON" ]; then
    echo "[pre-commit] WARNING: Python no encontrado. Saltando verify_docs."
    exit 0
fi

# Salida 2 = error del entorno (falta PyYAML o git): se avisa y no se bloquea.
# Las violaciones las bloquea el CI, no este gancho.
ESTADO=0
"$PYTHON" "$REPO_ROOT/scripts/verify_docs.py" --staged --report-only || ESTADO=$?
if [ "$ESTADO" -ne 0 ]; then
    echo "[pre-commit] WARNING: verify_docs no pudo ejecutarse (salida $ESTADO); ver el mensaje de arriba."
fi

echo "[pre-commit] OK (verify_docs no bloqueante)"
EOF

chmod +x "$HOOK"

echo "✓ Pre-commit hook instalado en: $HOOK"
echo ""
echo "Qué hace:"
echo "  - Bloquea el commit si lo preparado trae un secreto (scripts/buscar_secretos.py --preparado)."
echo "  - Si el commit toca documentos, avisa de referencias rotas (no bloquea)."
echo ""
echo "Pruébalo sin hacer un commit:"
echo "  cd $REPO_ROOT"
echo "  python3 scripts/buscar_secretos.py --preparado   # lo que está en el índice"
echo "  python3 scripts/buscar_secretos.py --arbol       # todo lo rastreado en HEAD (lo que mira el CI)"
echo ""
echo "Para desinstalar:"
echo "  rm \"$HOOK\""
