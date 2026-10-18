"""El CI sigue verificando lo que dice verificar: pruebas estructurales de `ci.yml`.

Qué protege. Un job del CI que alguien debilita sin querer sigue en verde:
`continue-on-error` en el verificador de la documentación, una variable que se
cae del job de PostgreSQL, un paso de migración que se reordena. Ninguna de las
dos cosas rompe nada hoy; las dos quitan la red mañana. Es la misma historia de
R2-2 (el CI de backend no protegió ningún merge del 2026-09-15 al 2026-09-25 y
nadie lo vio) y la resuelve el mismo recurso que `test_dependencias_fijadas.py`:
leer `ci.yml` y fallar con un mensaje que diga qué falta.

Qué no mira. Que los jobs pasen: eso lo dice GitHub Actions. Aquí se comprueba
que la definición exige lo que tiene que exigir.

Cambio `ci-completo` (`openspec/changes/ci-completo/`), decisión 14 del diseño.
"""

from __future__ import annotations

import re
from pathlib import Path

import pytest
import yaml

RAIZ = Path(__file__).resolve().parents[2]
CI = RAIZ / ".github" / "workflows" / "ci.yml"

pytestmark = pytest.mark.skipif(not CI.exists(), reason="sin .github: no es un checkout del repositorio")


def _flujo() -> dict:
    return yaml.safe_load(CI.read_text(encoding="utf-8"))


def _job(nombre: str) -> dict:
    jobs = _flujo()["jobs"]
    assert nombre in jobs, f"ci.yml ya no tiene el job «{nombre}» (tiene {sorted(jobs)})"
    return jobs[nombre]


def _ordenes(job: dict) -> list[str]:
    """Las órdenes `run` del job, una por paso, en orden."""
    return [paso["run"] for paso in job["steps"] if "run" in paso]


def _bloquea(valor: object) -> bool:
    """`continue-on-error` puede ser un booleano o una expresión de texto."""
    return valor in (None, False, "false")


def test_el_job_de_documentacion_bloquea():
    """Una referencia muerta en la documentación tiene que poner el CI en rojo.

    Hasta el 2026-10-17 el job llevaba `continue-on-error: true` porque el
    verificador daba 48 avisos, 45 falsos. Ya no los da, y el aviso que no
    detiene nada es el que nadie lee.
    """
    job = _job("documentacion")

    assert _bloquea(job.get("continue-on-error")), "el job «documentacion» vuelve a llevar continue-on-error"
    for paso in job["steps"]:
        nombre = paso.get("name", paso.get("uses", paso.get("run")))
        assert _bloquea(paso.get("continue-on-error")), f"el paso «{nombre}» de «documentacion» lleva continue-on-error"

    ordenes = _ordenes(job)
    verifica = [o for o in ordenes if "scripts/verify_docs.py" in o]
    assert len(verifica) == 1, f"«documentacion» tendría que correr verify_docs.py una vez; corre {len(verifica)}"
    assert "--report-only" not in verifica[0], (
        "«documentacion» corre el verificador con --report-only: nunca saldría con 1"
    )

    # Sin PyYAML el verificador sale con 2: el job tiene que instalarlo del bloqueo.
    instala = [o for o in ordenes if "pip install" in o]
    assert instala, "«documentacion» no instala nada: el verificador saldría con 2 por falta de PyYAML"
    assert all("--require-hashes" in o and "requirements-dev.lock" in o for o in instala), (
        f"«documentacion» instala fuera del bloqueo con hashes: {instala}"
    )
    assert ordenes.index(instala[0]) < ordenes.index(verifica[0]), "«documentacion» verifica antes de instalar"

    # El verificador comprueba cada commit citado con `git cat-file`, y el
    # checkout por defecto es superficial (un solo commit): con él, todo commit
    # citado que no fuera el último sería una violación inventada.
    checkout = next((p for p in job["steps"] if str(p.get("uses", "")).startswith("actions/checkout")), None)
    assert checkout is not None, "«documentacion» no hace checkout del repositorio"
    assert (checkout.get("with") or {}).get("fetch-depth") == 0, (
        "«documentacion» hace un checkout superficial: sin la historia, los commits citados en docs/ no existen"
    )


def test_el_ci_busca_secretos_en_el_arbol():
    """Un secreto en cualquier archivo rastreado pone el CI en rojo (cambio `proteccion-de-secretos`).

    Va en el job `documentacion`: ya hace un checkout completo, tiene Python y no
    instala nada que el guion necesite (solo biblioteca estándar). Mira el árbol
    (`--arbol`) y no el rango de commits: un push de una rama nueva no trae `before`.
    Que el paso exista, con ese modo y sin una salida que lo apague, es lo que se
    comprueba; que encuentre lo que debe lo prueba `test_buscar_secretos.py`.
    """
    job = _job("documentacion")
    pasos = [paso for paso in job["steps"] if "scripts/buscar_secretos.py" in paso.get("run", "")]

    assert len(pasos) == 1, f"«documentacion» tendría que buscar secretos una vez; lo hace {len(pasos)} veces"
    orden = pasos[0]["run"]
    assert "--arbol" in orden and "--preparado" not in orden, f"el CI busca secretos con otro modo: {orden!r}"
    assert not re.search(r"\|\||;|&&|--help|\btrue\b", orden), (
        f"la orden de buscar secretos lleva una salida que puede apagarla: {orden!r}"
    )
    assert _bloquea(pasos[0].get("continue-on-error")), "el paso de buscar secretos lleva continue-on-error"


# --- El job `postgres` (Q-3) ----------------------------------------------------

# La versión mayor de producción (18.6). Subirla o bajarla es una decisión que
# se toma a propósito: la compose de desarrollo usa la 16, y la 16 es el piso
# (`pg_input_is_valid`, que usa el cron de las notas, es de la 16 en adelante).
IMAGEN_DE_POSTGRES = "postgres:18"

# Los cinco pasos y su orden: subir, comparar con los modelos, bajar hasta la
# base vacía, volver a subir y comparar otra vez.
PASOS_DE_MIGRACION = [
    "alembic upgrade head",
    "alembic check",
    "alembic downgrade base",
    "alembic upgrade head",
    "alembic check",
]


def _alembic_del_job(job: dict) -> list[str]:
    """Las órdenes `alembic …` del job, en orden, una por aparición."""
    encontradas = []
    for orden in _ordenes(job):
        encontradas += [f"alembic {m}" for m in re.findall(r"\balembic\s+(upgrade head|check|downgrade base)\b", orden)]
    return encontradas


def _base_de(url: str) -> str:
    return url.rsplit("/", 1)[-1]


def test_el_job_postgres_migra_revierte_y_compara():
    """Cada push sube las migraciones, las compara con los modelos, las baja y las vuelve a subir.

    `alembic check` ve que un modelo cambió sin su migración; `downgrade base`
    ve una migración que no se deshace (y la siguiente, SEG-07, trae una). Si
    alguien quita o reordena un paso, el job sigue en verde y deja de decir lo
    que decía.
    """
    job = _job("postgres")

    imagen = job["services"]["postgres"]["image"]
    assert imagen == IMAGEN_DE_POSTGRES, (
        f"el servicio de «postgres» usa {imagen}, y producción es PostgreSQL 18 ({IMAGEN_DE_POSTGRES}): "
        "probar contra otra versión probaría lo que no se despliega"
    )
    opciones = job["services"]["postgres"].get("options", "")
    assert "pg_isready" in opciones, (
        "el servicio no espera a que la base acepte conexiones (--health-cmd pg_isready): "
        "los pasos arrancarían antes que ella"
    )

    pasos = _alembic_del_job(job)
    assert pasos == PASOS_DE_MIGRACION, (
        "los pasos de migración del job «postgres» tienen que ser, en este orden:\n  "
        + "\n  ".join(PASOS_DE_MIGRACION)
        + "\ny son:\n  "
        + "\n  ".join(pasos or ["(ninguno)"])
    )

    # Todos antes de las pruebas, y las pruebas son las de `tests/postgres`.
    ordenes = _ordenes(job)
    pruebas = [i for i, o in enumerate(ordenes) if "pytest" in o]
    assert len(pruebas) == 1 and "tests/postgres" in ordenes[pruebas[0]], (
        f"«postgres» tiene que correr `pytest tests/postgres` una vez; corre {[ordenes[i] for i in pruebas]}"
    )
    ultima_migracion = max(i for i, o in enumerate(ordenes) if "alembic" in o)
    assert ultima_migracion < pruebas[0], "«postgres» corre las pruebas antes de terminar de migrar"

    assert _bloquea(job.get("continue-on-error")), "«postgres» lleva continue-on-error: no pondría el CI en rojo"
    assert all(_bloquea(p.get("continue-on-error")) for p in job["steps"]), (
        "un paso de «postgres» lleva continue-on-error"
    )

    # Python 3.11 y las dependencias del bloqueo con hashes, como el resto del CI.
    python = next(p for p in job["steps"] if str(p.get("uses", "")).startswith("actions/setup-python"))
    assert str(python["with"]["python-version"]) == "3.11", (
        "«postgres» tiene que correr con Python 3.11, el de producción"
    )
    instala = [o for o in ordenes if "pip install" in o]
    assert instala and all("--require-hashes" in o and "requirements-dev.lock" in o for o in instala), (
        f"«postgres» instala fuera del bloqueo con hashes: {instala}"
    )
    assert ordenes.index(instala[0]) < ordenes.index(next(o for o in ordenes if "alembic" in o)), (
        "«postgres» migra antes de instalar"
    )


def test_el_job_postgres_exige_sus_pruebas():
    """En el job una prueba `postgres` que se saltara es un fallo, y todo en él es ficticio.

    Sin `PRUEBAS_POSTGRES_OBLIGATORIAS` o sin `PRUEBAS_POSTGRES_URL`, las 37
    pruebas se saltarían y el job saldría en verde sin haber probado nada.
    `DATABASE_URL` apunta a la misma base: la prueba de conexiones usa el motor
    de la aplicación, que se crea con ella.
    """
    job = _job("postgres")
    entorno = job.get("env", {})

    assert str(entorno.get("PRUEBAS_POSTGRES_OBLIGATORIAS")) == "1", (
        "«postgres» ya no define PRUEBAS_POSTGRES_OBLIGATORIAS=1: las pruebas se saltarían en silencio"
    )
    url = entorno.get("PRUEBAS_POSTGRES_URL")
    assert url, "«postgres» ya no define PRUEBAS_POSTGRES_URL: las pruebas se saltarían en silencio"
    base = _base_de(url)
    assert "prueba" in base or "test" in base, (
        f"PRUEBAS_POSTGRES_URL apunta a «{base}», que no se llama como una base desechable (con «prueba» o «test»)"
    )
    assert _base_de(entorno.get("DATABASE_URL", "")) == base, (
        "DATABASE_URL tiene que apuntar a la misma base que PRUEBAS_POSTGRES_URL: "
        "la prueba de conexiones usa el motor de la aplicación"
    )
    assert entorno.get("JWT_SECRET"), "«postgres» no define JWT_SECRET: la aplicación no importaría"

    # La base del servicio es la de las variables, y es de usar y tirar.
    servicio = job["services"]["postgres"]
    assert servicio["env"]["POSTGRES_DB"] == base, (
        f"el servicio crea la base «{servicio['env']['POSTGRES_DB']}» y las pruebas van a «{base}»"
    )
    assert "localhost" in url and "localhost" in entorno["DATABASE_URL"], "«postgres» sale del servicio del propio job"

    # Ningún secreto en todo el job: variables, servicio y pasos.
    assert "secrets." not in yaml.safe_dump(job), "«postgres» usa un secreto, y todo en él tiene que ser ficticio"
