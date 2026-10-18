#!/usr/bin/env python3
"""verify_docs.py — Verificador automatizado de documentación Mabel IA.

Qué hace
--------
Para cada archivo `docs/*.md` + `CLAUDE.md` + `.claude/agents/AGENT_*.md`,
verifica:

1. **Dead pointers**: paths citados (`backend/X.py`, `frontend/src/Y.tsx`,
   `docs/Z.md`, `.claude/...`, etc.) deben existir en el repositorio. Una
   ruta incompleta (`admin/metrics_router.py`) existe si algún archivo del
   repositorio acaba en ella, alineada con los directorios.
2. **archivo:linea refs**: el archivo citado debe existir; la línea citada
   debe ser razonable (≤ total de líneas del archivo).
3. **Commit hashes**: hashes git citados con backticks deben estar
   publicados: un commit alcanzable desde HEAD o desde una rama remota
   (`commit_exists`), no un objeto que solo exista en esta copia.
   Un identificador de revisión de Alembic (`backend/alembic/versions/`)
   no es un commit.
4. **YAML frontmatter de agents**: `.claude/agents/AGENT_*.md` deben tener
   YAML válido con `name`, `description`, `model`.
5. **Cross-doc refs**: `docs/X.md §N.M` — verifica que la sección §N.M exista.
6. **Numbering gaps**: secciones §X.1, §X.2, §X.4 (sin §X.3) — flag.
7. **Excepciones** (`scripts/verify_docs_excepciones.txt`): las citas
   deliberadas de archivos retirados o planeados se declaran allí, una por
   línea, como `documento | ruta citada | motivo`. Una excepción que ya no
   hace falta (el archivo existe, o el documento ya no lo cita) es a su vez
   una violación: la lista no puede crecer en silencio.

Lo intencional es explícito: una cita a un archivo retirado o planeado se
declara en `scripts/verify_docs_excepciones.txt`. El verificador NO adivina la
intención por las palabras de la línea («pendiente», «eliminar», «wave»…): lo
hizo hasta el 2026-10-17, y una ruta muerta en una línea que decía «pendiente»
no fallaba nunca.

Qué archivos cuentan como existentes: los que `git ls-files` da (versionados
y sin versionar que no estén ignorados). Así el veredicto es el mismo en esta
máquina y en el CI, donde no hay `node_modules`, ni `.venv`, ni builds.

Sin documentos no hay veredicto: en el modo completo, que un patrón de
`DOC_GLOBS` no encuentre ningún archivo (un `docs/` movido, un `REPO_ROOT`
mal calculado) es un error del entorno, no un «todo bien».

Cómo usar
---------
    # Verificar todos los docs:
    python scripts/verify_docs.py

    # Verificar solo los staged en git (uso por pre-commit hook):
    python scripts/verify_docs.py --staged

    # Modo report (no exit 1 por violaciones; es el del gancho local):
    python scripts/verify_docs.py --report-only

Necesita PyYAML: `pip install --require-hashes -r backend/requirements-dev.lock`.

Exit codes
----------
0: OK (sin violations o --report-only)
1: violaciones encontradas (modo default). Es lo que pone en rojo el job
   `documentacion` del CI, que desde 2026-10-17 ya no es `continue-on-error`.
2: error del entorno, no de la documentación: git no disponible o fuera de un
   repositorio, PyYAML sin instalar, o un patrón de documentos que no
   encuentra ninguno (modo completo). Se sale con 2 también con --report-only.
"""
from __future__ import annotations

import argparse
import posixpath
import re
import subprocess
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent

# --- Doc files in scope ---
DOC_GLOBS = [
    "docs/*.md",
    "CLAUDE.md",
    ".claude/agents/AGENT_*.md",
]

# Las citas deliberadas, una por línea: `documento | ruta citada | motivo`.
EXCEPCIONES = "scripts/verify_docs_excepciones.txt"

# Dónde viven las migraciones: sus identificadores de revisión no son commits.
ALEMBIC_VERSIONES = "backend/alembic/versions/"

# --- Patrones de referencia ---
# Match `path/to/file.ext` o `path/to/file.ext:line` o `archivo.py:42-58`
# Solo paths que terminan en extensiones conocidas para reducir falsos
# positivos (cada extension agrega ruido).
PATH_EXT_RE = re.compile(
    r"`([a-zA-Z0-9_/\-.]+\.(py|tsx?|md|toml|json|yml|yaml|sql|sh|ini|cfg))(?::(\d+)(?:-(\d+))?)?`"
)

# Match commits inline: `4546308`, commit `4546308`, etc. (7-40 hex chars).
# Negative lookahead `(?!_)` evita matchear Alembic revision IDs como
# `08b6189ffc35` cuando les sigue `_descripcion.py`; los que se citan sueltos
# se reconocen leyendo `backend/alembic/versions/` (`ids_de_alembic`).
COMMIT_RE = re.compile(r"`([0-9a-f]{7,40})`(?!_)")
# Un identificador de objeto completo, SHA-1 o SHA-256, tal como lo da `git rev-list`.
OID_RE = re.compile(r"[0-9a-f]{40}|[0-9a-f]{64}")

# La declaración de una revisión dentro de una migración (`revision = "…"`,
# con o sin anotación de tipo).
REVISION_RE = re.compile(r"""^(?:down_)?revision\s*(?::[^=]+)?=\s*["']([^"']+)["']""", re.MULTILINE)

# Match cross-doc section: `docs/X.md §N.M` o `\`docs/X.md\` §N.M`
SECTION_REF_RE = re.compile(
    r"`?([a-zA-Z0-9_/\-.]+\.md)`?\s*§(\d+(?:\.\d+)*)"
)

# Numbering scan: títulos ### N.M Foo dentro de un doc; detecta gaps.
HEADING_RE = re.compile(r"^###\s+(\d+\.\d+)\s+")

# Common docs/components que un dev podría citar pero que también pueden
# ser literales sin path (ej. "TODO.md" en texto). Ignoramos warnings de
# rutas muy genéricas si NO existen como archivo.
GENERIC_FALSE_POSITIVES = {
    "TODO.md",
    "CHANGELOG.md",
    "README.md",  # solo si no hay path concreto
}


class EntornoError(Exception):
    """Algo del entorno impide verificar (git, PyYAML): se sale con 2, no con 1."""


def run(cmd: list[str], cwd: Path | None = None) -> tuple[int, str]:
    """Run a command and return (returncode, combined output)."""
    result = subprocess.run(
        cmd,
        cwd=cwd or REPO_ROOT,
        capture_output=True,
        text=True,
        check=False,
    )
    return result.returncode, (result.stdout + result.stderr).strip()


# Por raíz del repositorio: las pruebas apuntan el verificador a repositorios
# temporales, y cada uno tiene su índice.
_INDICES: dict[Path, tuple[frozenset[str], dict[str, list[str]]]] = {}


def indice_de_archivos() -> tuple[frozenset[str], dict[str, list[str]]]:
    """Los archivos del repositorio, y los mismos agrupados por nombre.

    Lo que `git ls-files` da: versionados, y sin versionar que no estén
    ignorados. No lo que haya en el disco: un `node_modules` o un build que
    esta máquina tiene y el CI no, haría que el veredicto dependiera de dónde
    se corra.
    """
    if REPO_ROOT not in _INDICES:
        code, out = run(["git", "ls-files", "-z", "--cached", "--others", "--exclude-standard"])
        if code != 0:
            raise EntornoError(f"git no pudo listar los archivos del repositorio ({REPO_ROOT}): {out}")
        # Un archivo que está en el índice pero ya no en el disco (borrado y
        # aún sin confirmar) no existe.
        archivos = frozenset(f for f in out.split("\0") if f and (REPO_ROOT / f).exists())
        por_nombre: dict[str, list[str]] = {}
        for archivo in archivos:
            por_nombre.setdefault(posixpath.basename(archivo), []).append(archivo)
        _INDICES[REPO_ROOT] = (archivos, por_nombre)
    return _INDICES[REPO_ROOT]


def ids_de_alembic() -> frozenset[str]:
    """Los identificadores de revisión de las migraciones.

    Salen del nombre del archivo (`08b6189ffc35_initial_schema.py`) y de las
    líneas `revision = "…"` y `down_revision = "…"` de dentro.
    """
    ids: set[str] = set()
    for archivo in indice_de_archivos()[0]:
        if not (archivo.startswith(ALEMBIC_VERSIONES) and archivo.endswith(".py")):
            continue
        ids.add(posixpath.basename(archivo).split("_", 1)[0])
        ids.update(REVISION_RE.findall((REPO_ROOT / archivo).read_text(errors="ignore")))
    return frozenset(ids)


def collect_docs(staged_only: bool) -> list[Path]:
    """Devuelve la lista de archivos docs a verificar."""
    if staged_only:
        code, out = run(["git", "diff", "--cached", "--name-only", "--diff-filter=ACMR"])
        if code != 0:
            return []
        all_files = [REPO_ROOT / f for f in out.splitlines() if f.strip()]
        # Filtrar solo los que matchean nuestros globs
        scope = set()
        for glob in DOC_GLOBS:
            scope.update(REPO_ROOT.glob(glob))
        return [f for f in all_files if f in scope and f.exists()]
    docs = []
    for glob in DOC_GLOBS:
        encontrados = sorted(REPO_ROOT.glob(glob))
        # Sin documentos no hay veredicto. Que un patrón no encuentre ninguno
        # (un `docs/` movido, un `REPO_ROOT` mal calculado) hacía salir con 0 y
        # el job `documentacion` pasaba en verde sin haber leído una línea.
        if not encontrados:
            raise EntornoError(
                f"el patrón `{glob}` no encuentra ningún documento en {REPO_ROOT}: ¿cambió de sitio la "
                "documentación, o se calculó mal la raíz del repositorio? Sin documentos que verificar no hay veredicto."
            )
        docs.extend(encontrados)
    return sorted(docs)


# Por raíz del repositorio, como `_INDICES`: los commits publicados.
_PUBLICADOS: dict[Path, frozenset[str]] = {}


def commits_publicados() -> frozenset[str]:
    """Los commits publicados: los alcanzables desde HEAD o desde una rama remota.

    Se leen una sola vez (`git rev-list HEAD --remotes`) y se comparan por
    prefijo, así que un hash abreviado que en esta copia es ambiguo (un commit
    y un blob con el mismo comienzo) no falla: solo se compara con commits.
    Las etiquetas no cuentan: una creada aquí y nunca subida daría 0 aquí y 1
    en el CI. Lo que sí puede divergir es una rama remota que ya no existe en
    GitHub y que esta copia conserva porque no se ha hecho `git fetch --prune`.
    """
    if REPO_ROOT not in _PUBLICADOS:
        code, out = run(["git", "rev-list", "HEAD", "--remotes"])
        if code != 0:
            # HEAD sin nacer (un repositorio sin commits): solo las remotas.
            code, out = run(["git", "rev-list", "--remotes"])
        oids = (linea.strip() for linea in out.splitlines()) if code == 0 else ()
        _PUBLICADOS[REPO_ROOT] = frozenset(oid for oid in oids if OID_RE.fullmatch(oid))
    return _PUBLICADOS[REPO_ROOT]


def commit_exists(sha: str) -> bool:
    """Que el commit citado esté publicado, y no solo en esta copia.

    Cuenta si es alcanzable desde HEAD o desde una rama remota. Antes bastaba
    `git cat-file -e`, que da por bueno cualquier objeto de la copia local: un
    commit que solo vive en una rama sin publicar (la de un agente, integrada
    después con otro hash, o una rama que nunca se subió) pasaba aquí y fallaba
    en el CI, que solo tiene lo publicado. Así se rompió el job de
    documentación el 2026-10-18, con `docs/AUDITORIA_CODIGO_2026-09-27.md`.
    En el CI, `fetch-depth: 0` trae todas las ramas como `refs/remotes/origin/*`.

    Lo que cuenta es el veredicto en la rama que se sube: en el worktree de un
    agente, sus propios commits son HEAD y pasan; al integrarlos con otro hash
    dejan de serlo, y la ejecución sobre `release/testing` ya lo señala.
    """
    sha = sha.lower()
    return any(publicado.startswith(sha) for publicado in commits_publicados())


def commit_solo_en_esta_copia(sha: str) -> bool:
    """Que el hash sea un commit de esta copia, aunque no esté publicado (para el mensaje)."""
    code, _ = run(["git", "cat-file", "-e", f"{sha}^{{commit}}"])
    return code == 0


def file_line_count(path: Path) -> int:
    try:
        return sum(1 for _ in path.read_text(errors="ignore").splitlines())
    except OSError:
        return 0


def resolver_ruta(cited_path: str, doc: Path) -> tuple[Path | None, bool]:
    """Resuelve una ruta citada contra los archivos del repositorio.

    Estrategia (primer hit gana):
    1. Como está, relativa a la raíz del repo.
    2. Relativa al directorio del doc (para refs `../`).
    3. Por sufijo: algún archivo del repo acaba en `/<ruta citada>`, alineada
       con los directorios (`admin/metrics_router.py` es
       `backend/app/routers/admin/metrics_router.py`; `api/admin.ts` no es
       `frontend/src/types/admin.ts`). Sin lista de prefijos que se rompa con
       la siguiente carpeta.

    Devuelve `(ruta, única)`: `ruta` es None si no existe; `única` es False si
    varios archivos acaban igual. La ruta existe, pero no se sabe contra cuál
    medir una línea citada.
    """
    archivos, por_nombre = indice_de_archivos()
    relativa_al_doc = posixpath.normpath(posixpath.join(posixpath.dirname(doc.relative_to(REPO_ROOT).as_posix()), cited_path))
    for candidata in (posixpath.normpath(cited_path), relativa_al_doc):
        if candidata in archivos:
            return REPO_ROOT / candidata, True
    sufijo = "/" + posixpath.normpath(cited_path).lstrip("/")
    coincidencias = [f for f in por_nombre.get(posixpath.basename(cited_path), []) if ("/" + f).endswith(sufijo)]
    if not coincidencias:
        return None, True
    return REPO_ROOT / sorted(coincidencias)[0], len(coincidencias) == 1


# Una cita declarada: (documento, ruta citada) -> motivo.
Excepciones = dict[tuple[str, str], str]


def leer_excepciones() -> tuple[Excepciones, list[str]]:
    """Lee `scripts/verify_docs_excepciones.txt`: `documento | ruta | motivo`.

    Sin motivo no hay excepción: es lo que lee quien revisa la lista. Una línea
    mal formada es una violación, y la cita que quería declarar sigue contando.
    """
    declaradas: Excepciones = {}
    errores: list[str] = []
    archivo = REPO_ROOT / EXCEPCIONES
    if not archivo.exists():
        return declaradas, errores
    for numero, linea in enumerate(archivo.read_text(encoding="utf-8").splitlines(), start=1):
        limpia = linea.strip()
        if not limpia or limpia.startswith("#"):
            continue
        partes = [p.strip() for p in limpia.split("|", 2)]
        if len(partes) != 3 or not all(partes):
            errores.append(
                f"  excepcion-mal-formada: línea {numero} de {EXCEPCIONES}: se espera "
                "«documento | ruta citada | motivo», con los tres campos"
            )
            continue
        clave = (partes[0], partes[1])
        if clave in declaradas:
            errores.append(f"  excepcion-mal-formada: línea {numero} de {EXCEPCIONES} repite `{partes[0]}` | `{partes[1]}`")
            continue
        declaradas[clave] = partes[2]
    return declaradas, errores


def excepciones_obsoletas(declaradas: Excepciones, usadas: set[tuple[str, str]], verificados: set[str]) -> list[str]:
    """Las excepciones que ya no hacen falta: caducan solas, como violación."""
    violaciones = []
    for (documento, ruta), _motivo in sorted(declaradas.items()):
        if (documento, ruta) in usadas:
            continue
        if documento not in verificados:
            motivo = "el documento no existe o no está entre los que se verifican"
        elif resolver_ruta(ruta, REPO_ROOT / documento)[0] is not None:
            motivo = "el archivo existe"
        else:
            motivo = "el documento ya no la cita"
        violaciones.append(f"  excepcion-obsoleta: `{documento}` | `{ruta}` ya no hace falta: {motivo}. Quitar la línea")
    return violaciones


def check_paths(
    doc: Path,
    content: str,
    declaradas: Excepciones | None = None,
    usadas: set[tuple[str, str]] | None = None,
) -> list[str]:
    """Verifica que los paths citados existan.

    Solo flag paths que contengan `/` (paths con directorio separador) —
    los filenames bare como `config.py` o `prompts.py` son demasiado
    comunes como menciones contextuales y generan falsos positivos.

    Skip solo los declarados en `scripts/verify_docs_excepciones.txt` para
    este documento: los archivos retirados o planeados que se citan a
    propósito. Las palabras de la línea no cuentan (hasta el 2026-10-17 una
    línea con «pendiente» u «eliminar» ocultaba su ruta, muerta o no).
    """
    declaradas = declaradas or {}
    doc_relativo = doc.relative_to(REPO_ROOT).as_posix()
    violations = []
    for m in PATH_EXT_RE.finditer(content):
        cited_path = m.group(1)
        line_start = int(m.group(3)) if m.group(3) else None
        line_end = int(m.group(4)) if m.group(4) else line_start

        # Skip bare filenames sin directorio.
        if "/" not in cited_path:
            continue
        if cited_path in GENERIC_FALSE_POSITIVES:
            continue
        if cited_path.endswith(doc.name):
            continue
        resolved, unica = resolver_ruta(cited_path, doc)
        if resolved is None:
            if (doc_relativo, cited_path) in declaradas:
                if usadas is not None:
                    usadas.add((doc_relativo, cited_path))
                continue
            violations.append(
                f"  dead-path: `{cited_path}` no existe (citado con backticks)"
            )
            continue

        # Verificar rango de líneas si aplica. Con varios archivos que acaban
        # igual no se sabe contra cuál medir.
        if line_start is not None and unica:
            total = file_line_count(resolved)
            ref_line = line_end or line_start
            if ref_line > total:
                violations.append(
                    f"  line-out-of-range: `{cited_path}:{line_start}` "
                    f"(archivo tiene {total} líneas, citada {ref_line})"
                )
    return violations


def check_commits(content: str) -> list[str]:
    """Verifica que hashes git citados existan en el repo.

    Un identificador de revisión de Alembic no es un commit: se reconoce por
    las migraciones del repositorio, no por un patrón.
    """
    violations = []
    seen = set()
    revisiones = ids_de_alembic()
    for m in COMMIT_RE.finditer(content):
        sha = m.group(1)
        # Solo verificar hashes que parecen commits (>=7 chars)
        # y que sean hex puro. El regex ya garantiza ambos.
        # Skip: muy cortos pueden ser hash de otra cosa (sha256 truncado, IDs)
        if len(sha) < 7 or sha in seen:
            continue
        seen.add(sha)
        # Heurística: ignorar si parece UUID partial o si es claramente
        # ejemplo (ej. todos zeros, todos efes)
        if sha == "0" * len(sha) or sha == "f" * len(sha):
            continue
        if any(revision.startswith(sha) for revision in revisiones):
            continue
        if not commit_exists(sha):
            if commit_solo_en_esta_copia(sha):
                violations.append(
                    f"  dead-commit: `{sha}` existe en esta copia pero no está publicado "
                    "(ni en HEAD ni en una rama remota): el CI no lo verá"
                )
            else:
                violations.append(f"  dead-commit: `{sha}` no existe en git history")
    return violations


def check_cross_doc_sections(doc: Path, content: str, all_docs: dict[str, str]) -> list[str]:
    """Verifica refs '`docs/X.md` §N.M' — sección debe existir en X.md."""
    violations = []
    for m in SECTION_REF_RE.finditer(content):
        target_doc = m.group(1)
        section = m.group(2)
        # Resolver path: si es relativo a docs/
        if not target_doc.startswith("docs/") and not target_doc.startswith("/"):
            # Asumir que está en la misma carpeta
            target_doc = f"docs/{target_doc.lstrip('./')}"
        target_path = REPO_ROOT / target_doc
        if not target_path.exists():
            # Ya se reporta en check_paths; skip
            continue
        target_content = all_docs.get(target_doc) or target_path.read_text(errors="ignore")
        all_docs[target_doc] = target_content
        # Buscar la sección. Aceptamos:
        #  - cualquier nivel (## N.M, ### N.M, etc.)
        #  - terminación `.` o ` ` después del número (`## 10.` o `## 10 `)
        section_re = re.compile(
            rf"^#+\s+{re.escape(section)}[.\s]",
            re.MULTILINE,
        )
        if not section_re.search(target_content):
            violations.append(
                f"  dead-section: `{target_doc}` §{section} no existe en el doc destino"
            )
    return violations


def check_numbering_gaps(content: str) -> list[str]:
    """Detecta gaps en secciones ### X.Y (ej. 9.1, 9.2, 9.4 sin 9.3)."""
    violations = []
    # Agrupar headings por prefijo (9 -> [1, 2, 4])
    by_prefix: dict[str, list[int]] = {}
    for m in HEADING_RE.finditer(content):
        parts = m.group(1).split(".")
        if len(parts) != 2:
            continue
        prefix, sub = parts
        try:
            sub_n = int(sub)
        except ValueError:
            continue
        by_prefix.setdefault(prefix, []).append(sub_n)

    for prefix, subs in by_prefix.items():
        subs_sorted = sorted(set(subs))
        if not subs_sorted:
            continue
        expected = list(range(min(subs_sorted), max(subs_sorted) + 1))
        missing = [n for n in expected if n not in subs_sorted]
        if missing:
            violations.append(
                f"  numbering-gap: §{prefix} salta {missing} "
                f"(presentes: {subs_sorted})"
            )
    return violations


def check_agent_yaml(doc: Path) -> list[str]:
    """Para .claude/agents/AGENT_*.md verificar YAML frontmatter válido."""
    if not doc.name.startswith("AGENT_") or doc.parent.name != "agents":
        return []
    import yaml  # type: ignore[import-untyped]  # `main()` ya comprobó que está instalado

    text = doc.read_text(errors="ignore")
    m = re.match(r"^---\n(.*?)\n---\n", text, re.DOTALL)
    if not m:
        return ["  agent-yaml: no se encontró frontmatter `---` al inicio"]
    try:
        data = yaml.safe_load(m.group(1))
    except yaml.YAMLError as exc:
        return [f"  agent-yaml: frontmatter inválido: {exc}"]
    violations = []
    for required in ("name", "description", "model"):
        if not isinstance(data, dict) or required not in data:
            violations.append(f"  agent-yaml: falta campo `{required}`")
    return violations


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--staged", action="store_true", help="Solo verificar archivos staged en git"
    )
    parser.add_argument(
        "--report-only",
        action="store_true",
        help="Imprimir violations pero exit 0 (no bloqueante)",
    )
    args = parser.parse_args()

    # Sin PyYAML no se puede leer el frontmatter de los agentes: es un fallo
    # del entorno y se dice como tal, en vez de sumar una violación por agente.
    try:
        import yaml  # noqa: F401
    except ImportError:
        print(
            "verify_docs: PyYAML no está instalado, y hace falta para leer el frontmatter de los agentes.\n"
            "  pip install --require-hashes -r backend/requirements-dev.lock",
            file=sys.stderr,
        )
        return 2

    try:
        return _verificar(args)
    except EntornoError as exc:
        print(f"verify_docs: {exc}", file=sys.stderr)
        return 2


def _verificar(args: argparse.Namespace) -> int:
    docs = collect_docs(args.staged)
    if not docs:
        print("verify_docs: nada que verificar.")
        return 0

    print(f"verify_docs: revisando {len(docs)} archivos…\n")

    total_violations = 0
    all_docs_cache: dict[str, str] = {}
    declaradas, errores_de_excepciones = leer_excepciones()
    usadas: set[tuple[str, str]] = set()

    for doc in docs:
        try:
            content = doc.read_text(errors="ignore")
        except OSError as exc:
            print(f"⚠ {doc.relative_to(REPO_ROOT)}: no se pudo leer ({exc})")
            continue

        v: list[str] = []
        v += check_paths(doc, content, declaradas, usadas)
        v += check_commits(content)
        v += check_cross_doc_sections(doc, content, all_docs_cache)
        v += check_numbering_gaps(content)
        v += check_agent_yaml(doc)

        if v:
            print(f"✗ {doc.relative_to(REPO_ROOT)}")
            for line in v:
                print(line)
            print()
            total_violations += len(v)
        else:
            print(f"✓ {doc.relative_to(REPO_ROOT)}")

    # Las excepciones caducan solas. Con --staged solo se miran algunos
    # documentos, y que una excepción no se use no dice nada de los demás.
    de_las_excepciones = list(errores_de_excepciones)
    if not args.staged:
        verificados = {d.relative_to(REPO_ROOT).as_posix() for d in docs}
        de_las_excepciones += excepciones_obsoletas(declaradas, usadas, verificados)
    if de_las_excepciones:
        print(f"✗ {EXCEPCIONES}")
        for line in de_las_excepciones:
            print(line)
        print()
        total_violations += len(de_las_excepciones)

    print()
    print(f"Total violaciones: {total_violations}")

    if total_violations == 0:
        return 0
    if args.report_only:
        print("(--report-only: no bloqueante)")
        return 0
    return 1


if __name__ == "__main__":
    sys.exit(main())
