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


def test_el_workflow_solo_puede_leer_el_repositorio():
    """El `GITHUB_TOKEN` de todos los jobs es de solo lectura, y ningún job pide más.

    Revisión de `ci-completo` (H3). Sin `permissions:` el token toma lo que el repositorio tenga
    por defecto (en uno viejo u organizacional, lectura y escritura), y estos jobs ejecutan código
    de la rama —el de un `feat/*`, el de un pull request— con ese token en el entorno. Ninguno
    necesita escribir: hacen checkout, instalan, prueban y suben un artefacto (que usa el servicio
    de caché de Actions, no el token).
    """
    flujo = _flujo()

    assert flujo.get("permissions") == {"contents": "read"}, (
        f"ci.yml no declara `permissions: contents: read` a nivel de workflow: {flujo.get('permissions')!r}"
    )
    for nombre, job in flujo["jobs"].items():
        permisos = job.get("permissions")
        if permisos is None:
            continue
        concedidos = [permisos] if isinstance(permisos, str) else list(permisos.values())
        assert not any("write" in str(valor) for valor in concedidos), (
            f"el job «{nombre}» pide más que lectura: {permisos!r}"
        )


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


# --- El job `e2e`, a demanda (Q-4) ---------------------------------------------------

# Lo que un job sin secretos ni modelo real no puede nombrar: los servidores de los proveedores.
PROVEEDORES_REALES = ("modal.run", "googleapis.com", "generativelanguage", "openai.com", "anthropic.com", "resend.com")
CONDICION_A_DEMANDA = ("github.event_name == 'workflow_dispatch'", "${{ github.event_name == 'workflow_dispatch' }}")


def test_el_job_e2e_solo_corre_a_demanda():
    """El job `e2e` solo se lanza a mano (`workflow_dispatch`), nunca en un push ni a una hora.

    Son de 21 a 25 minutos por corrida completa (de 15 a 16 el proyecto `chromium`, unos 6
    el `build`) contra la cuota de un repositorio privado, y un rojo ajeno al código
    enseñaría a ignorar el CI. Correrlo en cada
    push es un cambio de política que se decide, no se cuela: el `if` es lo que lo
    impide, y esta prueba lo que impide quitarlo.
    """
    flujo = _flujo()
    job = _job("e2e")

    assert job.get("if") in CONDICION_A_DEMANDA, (
        f"el job «e2e» ya no corre solo a demanda: su `if` es {job.get('if')!r}"
    )
    # Y el disparo manual existe, y nada lo programa.
    disparos = flujo.get("on") or flujo.get(True)  # YAML 1.1 lee `on:` como True
    assert "workflow_dispatch" in disparos, "ci.yml ya no admite workflow_dispatch: el job «e2e» no se podría lanzar"
    assert "schedule" not in disparos, "ci.yml programa una ejecución: el job «e2e» correría a una hora, no a demanda"
    # Ningún otro job depende de él: no puede bloquear nada.
    for nombre, otro in flujo["jobs"].items():
        necesita = otro.get("needs", [])
        necesita = [necesita] if isinstance(necesita, str) else necesita
        assert "e2e" not in necesita, f"el job «{nombre}» espera al job «e2e», que solo corre a demanda"


def test_los_demas_jobs_corren_como_siempre():
    """Añadir el job `e2e` no cambia cuándo corren los otros: ninguno lleva `if` y los disparos son los de siempre."""
    flujo = _flujo()

    for nombre in ("backend", "postgres", "frontend", "documentacion"):
        assert "if" not in _job(nombre), f"el job «{nombre}» lleva un `if`: ya no corre en cada push"
    disparos = flujo.get("on") or flujo.get(True)
    assert set(disparos) == {"push", "pull_request", "workflow_dispatch"}, f"cambiaron los disparos: {sorted(disparos)}"
    assert disparos["push"]["branches"] == ["master", "release/**", "feat/**"]
    assert disparos["pull_request"]["branches"] == ["master", "release/**"]


def test_un_push_no_cancela_una_corrida_manual():
    """El grupo de concurrencia lleva el evento: un push a la misma rama no cancela una corrida manual en curso.

    El grupo era `workflow-rama`, y una corrida manual del job `e2e` (la que dura
    más) la cancelaba el primer push que llegara a esa rama.
    """
    concurrencia = _flujo()["concurrency"]

    assert "github.event_name" in str(concurrencia["group"]), (
        f"el grupo de concurrencia ({concurrencia['group']!r}) no distingue el evento: "
        "un push cancelaría una corrida manual"
    )
    assert "github.ref" in str(concurrencia["group"]), "el grupo de concurrencia ya no distingue la rama"
    # Lo de siempre: un push nuevo sobre la misma rama sigue cancelando al push anterior.
    assert concurrencia.get("cancel-in-progress") in (True, "true"), (
        "ya no se cancela la ejecución anterior de la misma rama"
    )


def test_el_job_e2e_no_usa_secretos_ni_un_modelo_real():
    """El job no lee ningún secreto y habla con el modelo falso: no puede llegar a Modal ni a Gemini.

    Aunque algo se configure mal, las pruebas no gastan una llamada real ni mandan un
    correo. Todo lo que hay en el job es ficticio y vive y muere con él (la base es el
    servicio del propio job).
    """
    job = _job("e2e")
    volcado = yaml.safe_dump(job)
    entorno = job.get("env", {})

    assert "secrets." not in volcado, "«e2e» usa un secreto: todo en este job tiene que ser ficticio"
    for proveedor in PROVEEDORES_REALES:
        assert proveedor not in volcado, (
            f"«e2e» nombra a un proveedor real ({proveedor}): tiene que hablar con el modelo falso"
        )
    assert str(entorno.get("LLM_BASE_URL", "")).startswith(("http://127.0.0.1", "http://localhost")), (
        f"LLM_BASE_URL de «e2e» ({entorno.get('LLM_BASE_URL')!r}) no apunta al modelo falso (escucha en esta máquina)"
    )
    assert entorno.get("LLM_API_KEY") == "clave-falsa", "LLM_API_KEY de «e2e» tiene que ser la ficticia"
    for clave in ("GEMINI_API_KEY", "RESEND_API_KEY"):
        assert entorno.get(clave, "") in ("", "clave-falsa"), f"«e2e» define {clave} con un valor que no es ficticio"
    # La base es la del servicio, desechable, y la siembra solo trabaja contra una así.
    url = entorno.get("DATABASE_URL", "")
    assert "localhost" in url and ("prueba" in _base_de(url) or "test" in _base_de(url)), (
        f"DATABASE_URL de «e2e» ({url!r}) no es la base desechable del servicio"
    )
    assert _base_de(url) == job["services"]["postgres"]["env"]["POSTGRES_DB"], (
        "«e2e» siembra una base que no es la del servicio"
    )
    assert not entorno.get("CANONICAL_HOST"), (
        "«e2e» define CANONICAL_HOST: la siembra y el token del personal se niegan ante un dominio público"
    )


def test_el_job_e2e_monta_la_pila_y_guarda_lo_que_falla():
    """PostgreSQL 18, el backend de producción (Python 3.11 del bloqueo), Node 20, el navegador, y un informe si falla.

    Sin el navegador instalado o sin la base, la corrida moriría en el primer paso de
    Playwright; sin el artefacto, un rojo en GitHub no se podría investigar.
    """
    job = _job("e2e")
    ordenes = _ordenes(job)

    assert job["services"]["postgres"]["image"] == IMAGEN_DE_POSTGRES, (
        f"«e2e» usa {job['services']['postgres']['image']}, y producción es PostgreSQL 18"
    )
    assert "pg_isready" in job["services"]["postgres"].get("options", ""), (
        "«e2e» no espera a que la base acepte conexiones"
    )
    python = next(p for p in job["steps"] if str(p.get("uses", "")).startswith("actions/setup-python"))
    assert str(python["with"]["python-version"]) == "3.11", "«e2e» tiene que correr con Python 3.11, el de producción"
    node = next(p for p in job["steps"] if str(p.get("uses", "")).startswith("actions/setup-node"))
    assert str(node["with"]["node-version"]) == "20", "«e2e» tiene que correr con Node 20, el del Dockerfile"
    instala = [o for o in ordenes if "pip install" in o]
    assert instala and all("--require-hashes" in o and "requirements-dev.lock" in o for o in instala), (
        f"«e2e» instala el backend fuera del bloqueo con hashes: {instala}"
    )
    assert any(o.strip() == "npm ci" for o in ordenes), "«e2e» no instala el frontend con `npm ci`"
    assert any("playwright install" in o and "chromium" in o and "--with-deps" in o for o in ordenes), (
        "«e2e» no instala el navegador de Playwright con sus dependencias del sistema"
    )
    corre = [o for o in ordenes if "playwright test" in o]
    assert corre, "«e2e» no corre `playwright test`"
    assert all("--retries" not in o and "--grep " not in o for o in corre), (
        "«e2e» reintenta o filtra pruebas: un reintento esconde la dependencia del orden que la suite busca"
    )
    assert str(job.get("env", {}).get("E2E_PYTHON")), "«e2e» no dice con qué Python siembra el globalSetup (E2E_PYTHON)"
    # El informe sube si algo falla, y se conserva 7 días.
    subida = next((p for p in job["steps"] if str(p.get("uses", "")).startswith("actions/upload-artifact")), None)
    assert subida is not None, "«e2e» no sube el informe ni las trazas cuando falla"
    assert str(subida.get("if", "")).replace(" ", "") in ("failure()", "${{failure()}}", "${{!cancelled()}}"), (
        f"la subida del informe de «e2e» no depende de que falle: if={subida.get('if')!r}"
    )
    assert str(subida["with"].get("retention-days")) == "7", "el informe de «e2e» tiene que conservarse 7 días"


def test_el_ci_exige_el_formato_de_los_dos_lados():
    """`ruff format --check` y `prettier --check` corren en los jobs que ya corren ruff y ESLint, y bloquean.

    Cambio `convenciones-y-herramientas`, decisión 88 del plan (2026-11-03). Antes de ese día 35
    archivos de Python y 22 del cliente no tenían formato y `CLAUDE.md` tenía que decir «nunca
    sobre carpetas» para que nadie lanzara el formateador. Lo que ninguna herramienta vigila
    retrocede: este paso es lo que mantiene el árbol entero formateado.
    """
    backend = _job("backend")
    ordenes = _ordenes(backend)
    lint = [o for o in ordenes if o.startswith("ruff check ")]
    formato = [o for o in ordenes if o.startswith("ruff format --check ")]
    assert len(lint) == 1 and len(formato) == 1, f"«backend» tiene que correr ruff check y ruff format: {ordenes}"
    # Las mismas carpetas: el formato no puede dejar fuera lo que el linter mira.
    assert formato[0].split()[3:] == lint[0].split()[2:] == ["app", "tests", "scripts"], (
        f"ruff check ({lint[0]!r}) y ruff format ({formato[0]!r}) no miran las mismas carpetas"
    )

    frontend = _job("frontend")
    ordenes = _ordenes(frontend)
    prettier = [o for o in ordenes if o.startswith("npx prettier --check ")]
    assert len(prettier) == 1, f"«frontend» tiene que correr `npx prettier --check` una vez: {ordenes}"
    rutas = prettier[0].split()[3:]
    for obligatoria in ("src", "e2e", "vite", "scripts"):
        assert obligatoria in rutas, f"`prettier --check` ya no mira «{obligatoria}»: {rutas}"
    for ruta in rutas:
        assert (RAIZ / "frontend" / ruta).exists(), f"`prettier --check` nombra «{ruta}», que no existe en frontend/"
    # Los archivos de configuración del cliente que están en la raíz de frontend/.
    for config in sorted((RAIZ / "frontend").glob("*.config.*")):
        assert config.name in rutas, f"`prettier --check` no mira el archivo de configuración {config.name}"

    for nombre in ("backend", "frontend"):
        for paso in _job(nombre)["steps"]:
            orden = paso.get("run", "")
            if "ruff format" in orden or "prettier --check" in orden:
                assert _bloquea(paso.get("continue-on-error")), f"el paso «{paso['name']}» no bloquea"
                assert "if" not in paso, f"el paso «{paso['name']}» es condicional: {paso['if']!r}"
                assert "||" not in orden, f"el paso «{paso['name']}» ignora su resultado: {orden}"
