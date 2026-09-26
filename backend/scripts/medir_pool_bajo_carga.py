"""Mide si el pool de Postgres aguanta el chat con un modelo lento (R2-5 / E-1).

Por qué existe
--------------
La ronda 2 de la auditoría (`docs/AUDITORIA_CODIGO_2026-09-24.md`, §3) midió que
cada mensaje retenía una conexión del pool `idle in transaction` mientras el
modelo generaba. Con el pool de producción (5 + 10 conexiones, 30 s de espera),
la 16.ª petición simultánea moría a los 30 s, y como el pool es uno solo caían
con ella el inicio de sesión y el chequeo de salud. El cambio de OpenSpec
`capacidad-bajo-carga` suelta la conexión antes de llamar al modelo; esto mide el
techo antes y después del arreglo, en vez de suponerlo.

No es una prueba del CI porque el CI no tiene Postgres (Q-3). Cuando lo tenga,
esto se convierte en una prueba de integración.

Qué hace
--------
1. Levanta un proveedor falso compatible con OpenAI que tarda `--retraso`
   segundos en generar cada respuesta y `--retraso-salud` en contestar a
   `/models`, que es lo que sondea `/llm/health`.
2. Arranca el backend de ESTA copia del repositorio con uvicorn, en un solo
   proceso y con el pool de producción, contra una base local propia y apuntando
   al proveedor falso. Medir antes y después del arreglo es correrlo en los dos
   commits.
3. Prepara cuentas de estudiante por la API: registro, consentimiento
   `solo_uso`, preferencias y una conversación. Cada petición simultánea sale de
   una cuenta distinta, así que ninguna se acerca al límite de R-4 (20 llamadas
   al modelo por minuto y cuenta).
4. En cada escenario dispara las peticiones a la vez y muestrea
   `pg_stat_activity` cada 200 ms:
   - `salud`: `GET /llm/health` con la caché vencida (el backend recién
     arrancado aún no tiene ninguna entrada, y este escenario va primero).
   - `sin-historial` y `con-historial`: `POST /sessions/{id}/messages`.
5. Informa, por escenario, cuántas peticiones terminan bien, cuánto esperaron
   hasta recibir la cabecera (antes del arreglo, esa espera es la del pool),
   cuántos «QueuePool limit» dejó el backend en su registro y cuántas
   conexiones del backend estaban `idle in transaction` mientras el modelo
   generaba.

Seguridad
---------
- Solo contra un Postgres local: se niega si el `.env` apunta a otro servidor,
  y también si la base pedida es la de desarrollo del `.env`, porque las e2e
  dependen de sus datos.
- Usa la URL del `.env` cambiando solo el nombre de la base, y nunca la imprime.
- El backend bajo prueba no puede hablar con Modal ni con Google: su
  `LLM_BASE_URL` es el proveedor falso y sus claves son falsas o están vacías.

Uso
---
    cd backend
    .venv/bin/python -m scripts.medir_pool_bajo_carga --preparar
    .venv/bin/python -m scripts.medir_pool_bajo_carga --salida /tmp/antes.json

`--preparar` crea la base (por defecto `mabel_carga`) si no existe y le aplica
las migraciones; sin él, la base tiene que existir ya migrada.
"""

from __future__ import annotations

import argparse
import asyncio
import json
import os
import re
import socket
import statistics
import subprocess
import sys
import tempfile
import time
import uuid
from dataclasses import asdict, dataclass, field
from pathlib import Path

RAIZ_BACKEND = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(RAIZ_BACKEND))

import asyncpg  # noqa: E402
import httpx  # noqa: E402
import uvicorn  # noqa: E402
from sqlalchemy.engine import URL, make_url  # noqa: E402
from starlette.applications import Starlette  # noqa: E402
from starlette.requests import Request  # noqa: E402
from starlette.responses import JSONResponse, StreamingResponse  # noqa: E402
from starlette.routing import Route  # noqa: E402

from app.core.config import settings  # noqa: E402

ESCENARIOS = ("salud", "sin-historial", "con-historial")
_HOSTS_LOCALES = {"localhost", "127.0.0.1", "::1"}
_NOMBRE_DE_BASE = re.compile(r"^[a-z_][a-z0-9_]{0,62}$")

# Cumple la política de contraseñas del registro: 8 o más caracteres, una
# mayúscula, un número y un carácter especial.
CLAVE_DE_LAS_CUENTAS = "Medicion-Carga-2026!"
# Un mensaje corriente, sin ninguna palabra de riesgo: uno de riesgo pasaría
# por otro camino (no cuenta para R-4 y abre un evento de seguridad).
TEXTO_DEL_MENSAJE = "Hola Mabel, hoy tuve una semana larga en la universidad y quería contártelo."
# Con nombre puesto, `_maybe_title_session` no vuelve a llamar al modelo: el
# titulado no retiene conexiones y aquí solo alargaría cada petición.
NOMBRE_DE_LA_CONVERSACION = "Medición de carga"
_MUESTREO_CADA = 0.2


# ─────────────────────────────────────────────────────────────────────
# La base de medición
# ─────────────────────────────────────────────────────────────────────


def url_de_medicion(base: str) -> URL:
    """La URL del `.env` con otra base. Para en seco si no es seguro medir."""
    if not _NOMBRE_DE_BASE.fullmatch(base):
        raise SystemExit(f"Nombre de base no válido: {base!r} (solo minúsculas, dígitos y guiones bajos).")
    url = make_url(settings.DATABASE_URL)
    if url.host not in _HOSTS_LOCALES:
        raise SystemExit("La medición solo corre contra un Postgres local, y el .env apunta a otro servidor.")
    if url.database == base:
        raise SystemExit(
            f"«{base}» es la base de desarrollo del .env: las e2e dependen de sus datos. Usa otra (--base)."
        )
    return url.set(database=base)


def _dsn_asyncpg(url: URL) -> str:
    return url.set(drivername="postgresql").render_as_string(hide_password=False)


async def preparar_base(url: URL) -> None:
    """Crea la base si no existe y le aplica las migraciones."""
    mantenimiento = await asyncpg.connect(_dsn_asyncpg(url.set(database="postgres")))
    try:
        existe = await mantenimiento.fetchval("select 1 from pg_database where datname = $1", url.database)
        if not existe:
            # El nombre ya pasó por `_NOMBRE_DE_BASE`: no hay nada que escapar.
            await mantenimiento.execute(f'create database "{url.database}"')
            print(f"Base «{url.database}» creada.")
    finally:
        await mantenimiento.close()

    entorno = {**os.environ, "DATABASE_URL": url.render_as_string(hide_password=False)}
    resultado = subprocess.run(
        [sys.executable, "-m", "alembic", "upgrade", "head"],
        cwd=RAIZ_BACKEND,
        env=entorno,
        capture_output=True,
        text=True,
    )
    if resultado.returncode != 0:
        print(resultado.stderr[-2000:], file=sys.stderr)
        raise SystemExit("alembic upgrade head falló contra la base de medición.")
    print(f"Base «{url.database}» migrada a head.")


async def fijar_proveedor_activo(url: URL) -> None:
    """El backend lee el motor de `system_config`: tiene que ser el compatible con OpenAI.

    Con `gemini` usaría el adaptador de Google, que no pasa por `LLM_BASE_URL`.
    Solo se escribe en la base de medición, que es local y propia.
    """
    conexion = await asyncpg.connect(_dsn_asyncpg(url))
    try:
        await conexion.execute(
            """
            insert into system_config (key, value, description)
            values ('llm_provider_active', '"mabel_gemma4"'::jsonb, 'Fijado por scripts/medir_pool_bajo_carga.py')
            on conflict (key) do update set value = excluded.value
            """
        )
    finally:
        await conexion.close()


# ─────────────────────────────────────────────────────────────────────
# El proveedor falso
# ─────────────────────────────────────────────────────────────────────


def _evento(datos: dict) -> str:
    return f"data: {json.dumps(datos, ensure_ascii=False)}\n\n"


def app_del_proveedor(retraso: float, retraso_salud: float) -> Starlette:
    """Un servidor compatible con OpenAI que tarda lo que se le pide.

    Lo justo que usa el backend: `GET /v1/models` (el sondeo de `/llm/health`) y
    `POST /v1/chat/completions` en streaming, con el trozo final de `usage` que
    pide `stream_options.include_usage`. La respuesta se reparte a lo largo de
    `retraso` segundos, como un modelo que genera despacio.
    """
    palabras = ["Te ", "escucho. ", "Cuéntame ", "un ", "poco ", "más ", "de ", "cómo ", "te ", "sientes."]

    async def modelos(_: Request) -> JSONResponse:
        await asyncio.sleep(retraso_salud)
        return JSONResponse(
            {"object": "list", "data": [{"id": "mabel-falso", "object": "model", "owned_by": "medicion"}]}
        )

    async def completar(peticion: Request) -> StreamingResponse:
        cuerpo = await peticion.json()
        base = {
            "id": f"chatcmpl-{uuid.uuid4().hex[:12]}",
            "object": "chat.completion.chunk",
            "created": int(time.time()),
            "model": cuerpo.get("model", "mabel-falso"),
        }

        async def trozos():
            for palabra in palabras:
                await asyncio.sleep(retraso / len(palabras))
                yield _evento({**base, "choices": [{"index": 0, "delta": {"content": palabra}, "finish_reason": None}]})
            yield _evento({**base, "choices": [{"index": 0, "delta": {}, "finish_reason": "stop"}]})
            uso = {"prompt_tokens": 50, "completion_tokens": len(palabras), "total_tokens": 50 + len(palabras)}
            yield _evento({**base, "choices": [], "usage": uso})
            yield "data: [DONE]\n\n"

        return StreamingResponse(trozos(), media_type="text/event-stream")

    return Starlette(
        routes=[
            Route("/v1/models", modelos, methods=["GET"]),
            Route("/v1/chat/completions", completar, methods=["POST"]),
        ]
    )


def _puerto_libre(puerto: int) -> bool:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        return s.connect_ex(("127.0.0.1", puerto)) != 0


# ─────────────────────────────────────────────────────────────────────
# El backend bajo prueba
# ─────────────────────────────────────────────────────────────────────


def entorno_del_backend(url: URL, puerto_proveedor: int) -> dict[str, str]:
    entorno = dict(os.environ)
    # Un solo proceso, como producción (Dockerfile sin `--workers`).
    entorno.pop("WEB_CONCURRENCY", None)
    entorno.update(
        {
            "DATABASE_URL": url.render_as_string(hide_password=False),
            "LLM_PROVIDER": "openai_compat",
            "LLM_FLAVOR": "mabel_gemma4",
            "LLM_BASE_URL": f"http://127.0.0.1:{puerto_proveedor}/v1",
            "LLM_API_KEY": "clave-falsa-de-medicion",
            # Aunque algo cayera al adaptador de Google, no tendría clave con que llamarlo.
            "GEMINI_API_KEY": "",
            "LLM_MODEL": "mabel-falso",
            # Como producción: holgado para una respuesta lenta.
            "LLM_TIMEOUT_MS": "180000",
            "RESEND_API_KEY": "",
            "CANONICAL_HOST": "",
            "REDIRECT_HOSTS": "",
            "PYTHONDONTWRITEBYTECODE": "1",
        }
    )
    return entorno


async def esperar_al_backend(base_url: str, proceso: subprocess.Popen, limite: float = 60.0) -> None:
    fin = time.monotonic() + limite
    async with httpx.AsyncClient(base_url=base_url, timeout=2.0) as cliente:
        while time.monotonic() < fin:
            if proceso.poll() is not None:
                raise SystemExit("El backend terminó al arrancar; mira su registro.")
            try:
                if (await cliente.get("/api/v1/health")).status_code == 200:
                    return
            except httpx.HTTPError:
                pass
            await asyncio.sleep(0.3)
    raise SystemExit("El backend no respondió a /api/v1/health en 60 s.")


# ─────────────────────────────────────────────────────────────────────
# Cuentas de prueba
# ─────────────────────────────────────────────────────────────────────


@dataclass
class Cuenta:
    correo: str
    cabeceras: dict[str, str]
    sesion: str


async def preparar_cuenta(cliente: httpx.AsyncClient, correo: str, *, historial: bool) -> Cuenta:
    registro = await cliente.post(
        "/api/v1/auth/register",
        json={"email": correo, "password": CLAVE_DE_LAS_CUENTAS, "display_name": "Cuenta de medición"},
    )
    if registro.status_code not in (201, 409):  # 409: ya existía de una medición anterior
        raise SystemExit(f"El registro de una cuenta de medición respondió {registro.status_code}.")

    acceso = await cliente.post("/api/v1/auth/login", json={"email": correo, "password": CLAVE_DE_LAS_CUENTAS})
    acceso.raise_for_status()
    cabeceras = {"Authorization": f"Bearer {acceso.json()['access_token']}"}

    estado = await cliente.get("/api/v1/users/me/consent-status", headers=cabeceras)
    estado.raise_for_status()
    if estado.json().get("status") != "ok":
        version = await cliente.get("/api/v1/consent-versions/active", headers=cabeceras)
        version.raise_for_status()
        consentimiento = await cliente.post(
            "/api/v1/consents",
            json={"consent_version_id": version.json()["id"], "scope": "solo_uso"},
            headers=cabeceras,
        )
        consentimiento.raise_for_status()

    (await cliente.put("/api/v1/preferences", json={"save_history": historial}, headers=cabeceras)).raise_for_status()

    sesion = await cliente.post("/api/v1/sessions", json={"topic_hint": NOMBRE_DE_LA_CONVERSACION}, headers=cabeceras)
    sesion.raise_for_status()
    return Cuenta(correo=correo, cabeceras=cabeceras, sesion=sesion.json()["id"])


async def preparar_cuentas(cliente: httpx.AsyncClient, etiqueta: str, cuantas: int, *, historial: bool) -> list[Cuenta]:
    turnos = asyncio.Semaphore(4)

    async def una(indice: int) -> Cuenta:
        async with turnos:
            correo = f"medicion.{etiqueta}.{indice:02d}@academia.umb.edu.co"
            return await preparar_cuenta(cliente, correo, historial=historial)

    return list(await asyncio.gather(*(una(i) for i in range(cuantas))))


# ─────────────────────────────────────────────────────────────────────
# Las peticiones y el muestreo
# ─────────────────────────────────────────────────────────────────────


@dataclass
class Resultado:
    bien: bool
    detalle: str
    hasta_la_cabecera: float | None
    total: float


async def enviar_mensaje(cliente: httpx.AsyncClient, cuenta: Cuenta) -> Resultado:
    inicio = time.monotonic()
    cabecera: float | None = None
    try:
        async with cliente.stream(
            "POST",
            f"/api/v1/sessions/{cuenta.sesion}/messages",
            json={"content": TEXTO_DEL_MENSAJE},
            headers=cuenta.cabeceras,
        ) as respuesta:
            cabecera = time.monotonic() - inicio
            if respuesta.status_code != 200:
                await respuesta.aread()
                return Resultado(False, f"HTTP {respuesta.status_code}", cabecera, time.monotonic() - inicio)
            cierre, error = None, None
            async for linea in respuesta.aiter_lines():
                if not linea.startswith("data: "):
                    continue  # los latidos SSE (`: keepalive`) no traen datos
                datos = json.loads(linea[len("data: ") :])
                if "error" in datos:
                    error = datos["error"]
                if datos.get("done"):
                    cierre = datos
    except httpx.HTTPError as e:
        return Resultado(False, f"corte: {type(e).__name__}", cabecera, time.monotonic() - inicio)
    total = time.monotonic() - inicio
    if error:
        return Resultado(False, f"evento de error: {error[:80]}", cabecera, total)
    if cierre is None:
        return Resultado(False, "sin evento de cierre", cabecera, total)
    if cierre.get("aviso"):
        return Resultado(False, f"aviso: {cierre['aviso'][:80]}", cabecera, total)
    return Resultado(True, "bien", cabecera, total)


async def pedir_salud(cliente: httpx.AsyncClient, cuenta: Cuenta) -> Resultado:
    inicio = time.monotonic()
    try:
        respuesta = await cliente.get("/api/v1/llm/health", headers=cuenta.cabeceras)
    except httpx.HTTPError as e:
        return Resultado(False, f"corte: {type(e).__name__}", None, time.monotonic() - inicio)
    total = time.monotonic() - inicio
    if respuesta.status_code != 200:
        return Resultado(False, f"HTTP {respuesta.status_code}", total, total)
    estado = respuesta.json().get("status")
    return Resultado(estado == "warm", f"status={estado}", total, total)


@dataclass
class Muestra:
    t: float
    estados: dict[str, int] = field(default_factory=dict)


async def muestrear(url: URL, parar: asyncio.Event, muestras: list[Muestra]) -> None:
    """Cuántas conexiones del backend hay en cada estado, cada 200 ms."""
    conexion = await asyncpg.connect(_dsn_asyncpg(url), server_settings={"application_name": "medicion-muestreo"})
    try:
        while not parar.is_set():
            filas = await conexion.fetch(
                """
                select coalesce(state, '?') as estado, count(*) as n
                from pg_stat_activity
                where datname = current_database()
                  and backend_type = 'client backend'
                  and pid <> pg_backend_pid()
                group by 1
                """
            )
            muestras.append(Muestra(time.monotonic(), {f["estado"]: f["n"] for f in filas}))
            try:
                await asyncio.wait_for(parar.wait(), _MUESTREO_CADA)
            except TimeoutError:
                pass
    finally:
        await conexion.close()


def _leer_desde(ruta: Path, desde: int) -> str:
    with ruta.open("rb") as f:
        f.seek(desde)
        return f.read().decode("utf-8", errors="replace")


def _tramos_con_transaccion_abierta(muestras: list[Muestra], inicio: float) -> list[dict]:
    """Los intervalos, en segundos desde el disparo, con alguna conexión `idle in transaction`.

    Distingue una transacción retenida durante la generación (un tramo largo)
    de los picos breves de la llegada simultánea y del guardado final.
    """
    tramos: list[dict] = []
    actual: dict | None = None
    for m in muestras:
        n = m.estados.get("idle in transaction", 0)
        t = round(m.t - inicio, 1)
        if n > 0:
            if actual is None:
                actual = {"desde_s": t, "hasta_s": t, "maximo": n}
            else:
                actual["hasta_s"] = t
                actual["maximo"] = max(actual["maximo"], n)
        elif actual is not None:
            tramos.append(actual)
            actual = None
    if actual is not None:
        tramos.append(actual)
    return tramos


async def correr_escenario(
    nombre: str,
    peticion,
    cliente: httpx.AsyncClient,
    cuentas: list[Cuenta],
    url: URL,
    registro: Path,
    ventana: tuple[float, float],
) -> dict:
    muestras: list[Muestra] = []
    parar = asyncio.Event()
    desde = registro.stat().st_size
    muestreo = asyncio.create_task(muestrear(url, parar, muestras))
    await asyncio.sleep(0.5)  # una muestra en reposo antes de disparar

    inicio = time.monotonic()
    resultados = await asyncio.gather(*(peticion(cliente, c) for c in cuentas))
    duracion = time.monotonic() - inicio

    await asyncio.sleep(0.5)
    parar.set()
    await muestreo

    texto_del_registro = _leer_desde(registro, desde)
    desde_v, hasta_v = inicio + ventana[0], inicio + ventana[1]
    durante = [m for m in muestras if desde_v <= m.t <= hasta_v]

    def serie(estado: str | None, conjunto: list[Muestra]) -> list[int]:
        if estado is None:
            return [sum(m.estados.values()) for m in conjunto] or [0]
        return [m.estados.get(estado, 0) for m in conjunto] or [0]

    fallos: dict[str, int] = {}
    for r in resultados:
        if not r.bien:
            fallos[r.detalle] = fallos.get(r.detalle, 0) + 1
    cabeceras = [r.hasta_la_cabecera for r in resultados if r.hasta_la_cabecera is not None]

    return {
        "escenario": nombre,
        "peticiones": len(resultados),
        "bien": sum(r.bien for r in resultados),
        "fallos": fallos,
        "duracion_del_escenario_s": round(duracion, 1),
        "hasta_la_cabecera_s": {
            "mediana": round(statistics.median(cabeceras), 2) if cabeceras else None,
            "maximo": round(max(cabeceras), 2) if cabeceras else None,
        },
        "total_por_peticion_s": {
            "mediana": round(statistics.median(r.total for r in resultados), 1),
            "maximo": round(max(r.total for r in resultados), 1),
        },
        # La excepción con la que SQLAlchemy abandona tras 30 s esperando una
        # conexión del pool agotado.
        "queuepool_limit_en_el_registro": texto_del_registro.count("TimeoutError: QueuePool limit"),
        "ventana_de_generacion_s": list(ventana),
        "durante_la_generacion": {
            "idle_in_transaction_maximo": max(serie("idle in transaction", durante)),
            "idle_in_transaction_mediana": statistics.median(serie("idle in transaction", durante)),
            "conexiones_del_backend_maximo": max(serie(None, durante)),
            "muestras": len(durante),
        },
        "todo_el_escenario": {
            "idle_in_transaction_maximo": max(serie("idle in transaction", muestras)),
            "conexiones_del_backend_maximo": max(serie(None, muestras)),
            "muestras": len(muestras),
            "tramos_con_idle_in_transaction": _tramos_con_transaccion_abierta(muestras, inicio),
        },
        "resultados": [asdict(r) for r in resultados],
        # [segundos desde el disparo, idle in transaction, conexiones del backend]
        "serie": [
            [round(m.t - inicio, 2), m.estados.get("idle in transaction", 0), sum(m.estados.values())] for m in muestras
        ],
    }


def _coma(valor) -> str:
    return "—" if valor is None else f"{valor}".replace(".", ",")


def imprimir(informe: dict, retraso: float) -> None:
    g = informe["durante_la_generacion"]
    t = informe["todo_el_escenario"]
    desde, hasta = informe["ventana_de_generacion_s"]
    fallos = ", ".join(f"{d} ×{n}" for d, n in informe["fallos"].items()) or "ninguno"
    print(
        f"\n== {informe['escenario']} · {informe['peticiones']} peticiones simultáneas · "
        f"espera del proveedor {retraso:g} s"
    )
    print(f"  Terminan bien:                   {informe['bien']} de {informe['peticiones']}")
    print(f"  Fallos:                          {fallos}")
    cab = informe["hasta_la_cabecera_s"]
    print(f"  Hasta la cabecera:               mediana {_coma(cab['mediana'])} s · máx. {_coma(cab['maximo'])} s")
    tot = informe["total_por_peticion_s"]
    print(f"  Total por petición:              mediana {_coma(tot['mediana'])} s · máx. {_coma(tot['maximo'])} s")
    print(f"  «QueuePool limit» en el registro: {informe['queuepool_limit_en_el_registro']}")
    print(f"  Mientras el modelo genera ({_coma(desde)}-{_coma(hasta)} s, {g['muestras']} muestras):")
    print(
        f"    idle in transaction:           máx. {g['idle_in_transaction_maximo']} · "
        f"mediana {_coma(g['idle_in_transaction_mediana'])}"
    )
    print(f"    conexiones del backend:        máx. {g['conexiones_del_backend_maximo']}")
    print(
        f"  En todo el escenario:            idle in transaction máx. {t['idle_in_transaction_maximo']} · "
        f"conexiones máx. {t['conexiones_del_backend_maximo']}"
    )
    tramos = ", ".join(
        f"{_coma(tr['desde_s'])}-{_coma(tr['hasta_s'])} s (máx. {tr['maximo']})"
        for tr in t["tramos_con_idle_in_transaction"]
    )
    print(f"  Tramos con idle in transaction:  {tramos or 'ninguno'}")


# ─────────────────────────────────────────────────────────────────────
# Orquestación
# ─────────────────────────────────────────────────────────────────────


async def medir(args: argparse.Namespace) -> dict:
    url = url_de_medicion(args.base)
    if args.preparar:
        await preparar_base(url)
    await fijar_proveedor_activo(url)

    for puerto in (args.puerto_proveedor, args.puerto_backend):
        if not 8020 <= puerto <= 8099:
            raise SystemExit(f"Puerto {puerto} fuera del rango reservado para mediciones (8020-8099).")
        if not _puerto_libre(puerto):
            raise SystemExit(f"El puerto {puerto} está ocupado.")

    proveedor = uvicorn.Server(
        uvicorn.Config(
            app_del_proveedor(args.retraso, args.retraso_salud),
            host="127.0.0.1",
            port=args.puerto_proveedor,
            log_level="warning",
            lifespan="off",
        )
    )
    tarea_del_proveedor = asyncio.create_task(proveedor.serve())
    while not proveedor.started:
        if tarea_del_proveedor.done():
            raise SystemExit("El proveedor falso no arrancó.")
        await asyncio.sleep(0.05)

    carpeta = Path(tempfile.mkdtemp(prefix="medir-pool-"))
    registro = carpeta / "backend.log"
    base_url = f"http://127.0.0.1:{args.puerto_backend}"
    with registro.open("wb") as salida_del_backend:
        backend = subprocess.Popen(
            [
                sys.executable,
                "-m",
                "uvicorn",
                "app.main:app",
                "--host",
                "127.0.0.1",
                "--port",
                str(args.puerto_backend),
                "--log-level",
                "warning",
            ],
            cwd=RAIZ_BACKEND,
            env=entorno_del_backend(url, args.puerto_proveedor),
            stdout=salida_del_backend,
            stderr=subprocess.STDOUT,
        )
    try:
        await esperar_al_backend(base_url, backend)
        informes: dict[str, dict] = {}
        # Holgado frente a la espera del modelo y la del pool (30 s), para que el
        # cliente nunca sea quien corta.
        limites = httpx.Timeout(args.retraso * 4 + 60, connect=10.0)
        async with httpx.AsyncClient(base_url=base_url, timeout=limites) as cliente:
            con_historial = sin_historial = []
            if "salud" in args.escenarios or "sin-historial" in args.escenarios:
                sin_historial = await preparar_cuentas(cliente, "sinhist", args.envios, historial=False)
            if "con-historial" in args.escenarios:
                con_historial = await preparar_cuentas(cliente, "conhist", args.envios, historial=True)
            print(f"Cuentas listas: {len(sin_historial)} sin historial y {len(con_historial)} con historial.")

            # `salud` va primero: con el backend recién arrancado la caché de
            # `/llm/health` está vacía, así que todas las peticiones la encuentran
            # vencida.
            if "salud" in args.escenarios:
                informes["salud"] = await correr_escenario(
                    "salud",
                    pedir_salud,
                    cliente,
                    sin_historial,
                    url,
                    registro,
                    ventana=(1.0, max(1.5, args.retraso_salud - 1.0)),
                )
                imprimir(informes["salud"], args.retraso_salud)
            for nombre, cuentas in (("sin-historial", sin_historial), ("con-historial", con_historial)):
                if nombre not in args.escenarios:
                    continue
                informes[nombre] = await correr_escenario(
                    nombre,
                    enviar_mensaje,
                    cliente,
                    cuentas,
                    url,
                    registro,
                    ventana=(3.0, max(3.5, args.retraso - 3.0)),
                )
                imprimir(informes[nombre], args.retraso)
        return {
            "fecha": time.strftime("%Y-%m-%d %H:%M:%S"),
            "base": args.base,
            "envios": args.envios,
            "retraso_del_modelo_s": args.retraso,
            "retraso_de_models_s": args.retraso_salud,
            "registro_del_backend": str(registro),
            "escenarios": informes,
        }
    finally:
        backend.terminate()
        try:
            backend.wait(timeout=15)
        except subprocess.TimeoutExpired:
            backend.kill()
        proveedor.should_exit = True
        await tarea_del_proveedor
        print(f"\nRegistro del backend: {registro}")


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--base", default="mabel_carga", help="base local de medición (nunca la de desarrollo)")
    ap.add_argument("--preparar", action="store_true", help="crea la base si falta y le aplica las migraciones")
    ap.add_argument("--envios", type=int, default=20, help="peticiones simultáneas por escenario")
    ap.add_argument("--retraso", type=float, default=30.0, help="segundos que tarda el modelo falso en responder")
    ap.add_argument("--retraso-salud", type=float, default=10.0, help="segundos que tarda /models en contestar")
    ap.add_argument("--puerto-backend", type=int, default=8031)
    ap.add_argument("--puerto-proveedor", type=int, default=8032)
    ap.add_argument(
        "--escenarios",
        nargs="+",
        choices=ESCENARIOS,
        default=list(ESCENARIOS),
        help="qué escenarios correr (por defecto, los tres)",
    )
    ap.add_argument("--salida", type=Path, help="escribe el informe completo en este JSON")
    args = ap.parse_args()

    informe = asyncio.run(medir(args))
    if args.salida:
        args.salida.write_text(json.dumps(informe, ensure_ascii=False, indent=2))
        print(f"Informe: {args.salida}")


if __name__ == "__main__":
    main()
