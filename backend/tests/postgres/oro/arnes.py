"""El arnés de las respuestas de referencia: una base propia, el modelo falso, ajustes fijos y cómo se corre un caso.

Cómo se corre un caso (`Arnes.correr`):

1. Se vacía el estado del proceso que dura entre peticiones: los límites de
   intentos (R-4) y la caché de `/llm/health`.
2. Se firma un token para la cuenta del caso, como `scripts/token_de_prueba.py`.
3. Se llama a la aplicación entera (`app.main.app`, con sus middlewares) por ASGI.
4. Se lee la base y se compara con la siembra: lo que la ruta escribió es parte de
   lo que hizo. Una escritura que deja de confirmarse, o que confirma otra cosa,
   cambia ese «efecto» aunque la respuesta sea la misma.
5. Si escribió algo, se vuelve a sembrar: cada caso empieza de la misma base.

La aplicación no sabe nada de esto. Lo que se toca de ella son sus puntos de
configuración: `settings` (cada campo vuelve a su valor por defecto, como en una
copia limpia sin `.env`, y se fijan el secreto, la clave de los seudónimos y la
dirección del modelo falso) y la fábrica de sesiones de `app/core/database.py`, que
pasa a apuntar a la base de la red. Y dos estados del proceso, en
`vaciar_el_estado_del_proceso`, que un refactor puede mover: si los mueve, la red
cae diciendo cuál no encuentra.

Si el día cambia en Bogotá durante una corrida (medianoche), se siembra de nuevo con
el día nuevo y se repite el caso: las referencias son las mismas cualquier día.
"""

from __future__ import annotations

import asyncio
import csv
import io
import json
import os
import re
import subprocess
import sys
import uuid
from contextlib import asynccontextmanager
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import httpx
import pytest
from sqlalchemy import insert, null, select, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.engine import make_url
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app import models  # noqa: F401 — registra todas las tablas en `Base.metadata`
from app.core import database
from app.core.config import Settings, _coerce_async_pg_url, settings
from app.models.base import Base
from tests.postgres.oro.casos import ROL, SIN_CUERPO, Caso, Ruta
from tests.postgres.oro.modelo_falso import ModeloFalso
from tests.postgres.oro.normalizar import Normalizador
from tests.postgres.oro.siembra import TABLAS, Siembra, inicio_de_hoy_en_bogota, sembrar

BACKEND = Path(__file__).resolve().parents[3]

# Los ajustes que la red fija sobre los valores por defecto de `Settings`. Ninguno es un secreto.
SECRETO = "secreto-de-la-red-de-contratos-de-mabel"
CLAVE_DE_SEUDONIMOS = "clave-de-los-seudonimos-de-la-red-de-contratos"
CLAVE_DEL_MODELO = "clave-del-modelo-falso"
MODELO = "mabel-falso"

LATENCIAS_DE_UN_MENSAJE = frozenset({"latency_ms", "llm_latency_ms", "asr_latency_ms", "tts_latency_ms"})
MARGEN_TRAS_LA_MEDIANOCHE = timedelta(minutes=2)

RE_MARCADOR = re.compile(r"<([a-z]+(?::[^<>]+)?)>")
RE_DIA = re.compile(r"<d:([+-]?\d+)>")


def vaciar_el_estado_del_proceso() -> None:
    """Lo que la aplicación guarda en memoria entre peticiones, a cero.

    Si un refactor lo mueve, esto falla con un `AttributeError` que nombra lo que
    falta: hay que apuntarlo aquí a su sitio nuevo, sin tocar las referencias.
    """
    from app.core.limites import TODOS
    from app.routers import llm_health_router

    for limite in TODOS:
        limite.vaciar()
    llm_health_router._health_cache.clear()


def fijar_ajustes(parches: pytest.MonkeyPatch, url_del_modelo: str) -> None:
    """Cada campo de `Settings` a su valor por defecto, salvo la base, y los de la red encima.

    El `.env` del árbol principal o las variables del CI no pueden decidir una
    referencia: si un campo nuevo aparece en `Settings`, entra aquí con su defecto.
    """
    for nombre, campo in Settings.model_fields.items():
        if nombre == "DATABASE_URL" or campo.is_required():
            continue
        parches.setattr(settings, nombre, campo.get_default(call_default_factory=True))
    parches.setattr(settings, "JWT_SECRET", SECRETO)
    parches.setattr(settings, "EXPORT_PSEUDONYM_KEY", CLAVE_DE_SEUDONIMOS)
    parches.setattr(settings, "LLM_BASE_URL", url_del_modelo)
    parches.setattr(settings, "LLM_API_KEY", CLAVE_DEL_MODELO)
    parches.setattr(settings, "LLM_MODEL", MODELO)


def _a_json(valor: Any) -> Any:
    if isinstance(valor, uuid.UUID):
        return str(valor)
    if isinstance(valor, datetime):
        return valor.isoformat()
    return valor


def _filas_para_insertar(tabla, filas: list[dict]) -> list[dict]:
    """`None` en una columna JSONB es NULL de SQL, no el `null` de JSON (lo que no se escribió)."""
    jsonb = {c.name for c in tabla.columns if isinstance(c.type, JSONB)}
    return [{k: (null() if k in jsonb and v is None else v) for k, v in fila.items()} for fila in filas]


class Banco:
    """La base de la red: propia, con «prueba» en el nombre, migrada con Alembic y borrada al final."""

    def __init__(self, url_del_servidor: str) -> None:
        self.url_del_servidor = _coerce_async_pg_url(url_del_servidor)
        self.nombre = f"prueba_oro_{uuid.uuid4().hex[:10]}"
        self.url = make_url(self.url_del_servidor).set(database=self.nombre).render_as_string(hide_password=False)
        self.motor = None

    async def _orden_de_servicio(self, sql: str) -> None:
        gestor = create_async_engine(self.url_del_servidor, isolation_level="AUTOCOMMIT")
        try:
            async with gestor.connect() as conexion:
                await conexion.execute(text(sql))
        finally:
            await gestor.dispose()

    async def crear(self) -> None:
        await self._orden_de_servicio(f'CREATE DATABASE "{self.nombre}"')
        hijo = await asyncio.to_thread(
            subprocess.run,
            [sys.executable, "-B", "-m", "alembic", "upgrade", "head"],
            cwd=BACKEND,
            env={**os.environ, "DATABASE_URL": self.url, "PYTHONDONTWRITEBYTECODE": "1"},
            capture_output=True,
            text=True,
            timeout=300,
            check=False,
        )
        assert hijo.returncode == 0, f"`alembic upgrade head` falló:\n{hijo.stdout}\n{hijo.stderr}"
        self.motor = create_async_engine(self.url)

    async def borrar(self) -> None:
        if self.motor is not None:
            await self.motor.dispose()
        await self._orden_de_servicio(f'DROP DATABASE IF EXISTS "{self.nombre}" WITH (FORCE)')

    async def leer(self, tablas=TABLAS) -> dict[str, list[dict]]:
        salida: dict[str, list[dict]] = {}
        async with self.motor.connect() as conexion:
            for nombre in tablas:
                tabla = Base.metadata.tables[nombre]
                consulta = select(tabla).order_by(*tabla.primary_key.columns)
                salida[nombre] = [dict(fila._mapping) for fila in (await conexion.execute(consulta))]
        return salida

    async def foto(self) -> dict[str, dict[str, dict]]:
        """Cada tabla, por clave primaria, con valores que se pueden comparar y escribir en JSON."""
        foto: dict[str, dict[str, dict]] = {}
        for nombre, filas in (await self.leer()).items():
            columnas_clave = [c.name for c in Base.metadata.tables[nombre].primary_key.columns]
            foto[nombre] = {
                "|".join(str(fila[c]) for c in columnas_clave): {k: _a_json(v) for k, v in fila.items()}
                for fila in filas
            }
        return foto

    async def restaurar(self, siembra: Siembra) -> None:
        async with self.motor.begin() as conexion:
            # Ninguna conexión de la aplicación debería retener nada; si alguna lo hace, mejor un error que esperar.
            await conexion.execute(text("SET LOCAL lock_timeout = '10s'"))
            await conexion.execute(text("TRUNCATE " + ", ".join(TABLAS)))
            for nombre in TABLAS:
                filas = siembra.filas[nombre]
                if filas:
                    tabla = Base.metadata.tables[nombre]
                    await conexion.execute(insert(tabla), _filas_para_insertar(tabla, filas))


class Arnes:
    def __init__(self, banco: Banco, modelo: ModeloFalso, cliente: httpx.AsyncClient) -> None:
        self.banco = banco
        self.modelo = modelo
        self.cliente = cliente
        self.migraciones: dict[str, list[dict]] = {}
        self.siembra: Siembra | None = None
        self.foto_de_la_siembra: dict[str, dict[str, dict]] = {}
        self._hash_de_la_clave: str | None = None
        self.sustituciones = {modelo.url: "<url-del-modelo-falso>"}

    async def preparar(self) -> None:
        self.migraciones = await self.banco.leer(("consent_versions", "system_config"))
        await self.sembrar()

    async def sembrar(self) -> None:
        self.siembra = sembrar(inicio_de_hoy_en_bogota(), self.migraciones, self._hash_de_la_clave)
        self._hash_de_la_clave = next(iter(self.siembra.hashes))
        await self.banco.restaurar(self.siembra)
        self.foto_de_la_siembra = await self.banco.foto()

    # --- Las peticiones -------------------------------------------------------------

    def resolver(self, valor: Any) -> Any:
        """Los marcadores del catálogo (`<usuario:ana>`, `<d:-3>`) por sus valores de esta corrida."""
        if isinstance(valor, dict):
            return {k: self.resolver(v) for k, v in valor.items()}
        if isinstance(valor, list):
            return [self.resolver(v) for v in valor]
        if not isinstance(valor, str):
            return valor
        por_nombre = {nombre: ident for ident, nombre in self.siembra.nombres_de_ids.items()}
        valor = RE_DIA.sub(lambda m: (self.siembra.hoy + timedelta(days=int(m.group(1)))).isoformat(), valor)
        return RE_MARCADOR.sub(lambda m: por_nombre.get(m.group(1), m.group(0)), valor)

    def _token(self, quien: str) -> str:
        from app.services.auth_service import AuthService

        cuenta = next(
            f for f in self.siembra.filas["users"] if f["id"] == uuid.UUID(self.resolver(f"<usuario:{quien}>"))
        )
        return AuthService.create_jwt(cuenta["id"], cuenta["role"], version=cuenta["token_version"])

    async def correr(self, ruta: Ruta, caso: Caso) -> dict:
        # Lo de hoy se siembra en los primeros segundos del día: recién pasada la medianoche
        # aún no ha ocurrido. Se espera a que sí (como mucho dos minutos, una vez al día).
        recien = datetime.now(UTC) - inicio_de_hoy_en_bogota()
        if recien < MARGEN_TRAS_LA_MEDIANOCHE:
            await asyncio.sleep((MARGEN_TRAS_LA_MEDIANOCHE - recien).total_seconds())
        if inicio_de_hoy_en_bogota() != self.siembra.b0:
            await self.sembrar()
        resultado = await self._una_vez(ruta, caso)
        if inicio_de_hoy_en_bogota() != self.siembra.b0:
            # Medianoche en Bogotá durante el caso: con el día nuevo, otra vez.
            await self.sembrar()
            resultado = await self._una_vez(ruta, caso)
        return resultado

    async def _una_vez(self, ruta: Ruta, caso: Caso) -> dict:
        vaciar_el_estado_del_proceso()
        cuerpo = caso.cuerpo() if callable(caso.cuerpo) else caso.cuerpo
        desde = datetime.now(UTC)
        cabeceras = {"Authorization": f"Bearer {self._token(caso.quien)}"} if caso.quien else {}
        argumentos: dict[str, Any] = {"headers": cabeceras}
        if caso.consulta:
            argumentos["params"] = self.resolver(caso.consulta)
        if cuerpo is not SIN_CUERPO:
            argumentos["json"] = self.resolver(cuerpo)
        respuesta = await self.cliente.request(ruta.metodo, self.resolver(caso.ruta), **argumentos)
        hasta = datetime.now(UTC)
        foto = await self.banco.foto()

        normalizador = Normalizador(self.siembra, desde, hasta, self.sustituciones)
        salida = self._respuesta(respuesta, normalizador, ruta)
        efecto = self._efecto(foto, normalizador, ruta)
        if efecto:
            await self.banco.restaurar(self.siembra)

        peticion: dict[str, Any] = {"metodo": ruta.metodo, "ruta": caso.ruta}
        if caso.consulta:
            peticion["consulta"] = caso.consulta
        if cuerpo is not SIN_CUERPO:
            peticion["cuerpo"] = Normalizador(self.siembra, desde, hasta, self.sustituciones).valor(cuerpo)
        return {
            "caso": caso.nombre,
            "quien": f"{ROL[caso.quien]} ({caso.quien})" if caso.quien else ROL[None],
            "peticion": peticion,
            "respuesta": salida,
            "efecto": efecto,
        }

    # --- Lo que devolvió --------------------------------------------------------------

    def _respuesta(self, respuesta: httpx.Response, n: Normalizador, ruta: Ruta) -> dict:
        tipo = respuesta.headers.get("content-type")
        salida: dict[str, Any] = {"estado": respuesta.status_code, "tipo": tipo}
        if "content-disposition" in respuesta.headers:
            salida["disposicion"] = n.texto_con_fechas(respuesta.headers["content-disposition"])
        texto = respuesta.text
        if not texto:
            cuerpo: Any = None
        elif tipo and tipo.startswith("application/json"):
            cuerpo = n.valor(respuesta.json())
        elif tipo and tipo.startswith("text/event-stream"):
            cuerpo = self._eventos(texto, n)
        elif tipo and "csv" in tipo:
            cuerpo = [[n.texto_entero(celda) for celda in fila] for fila in csv.reader(io.StringIO(texto))]
        else:
            cuerpo = [n.texto(linea) for linea in texto.splitlines()]
        cuerpo = _sin_variables(cuerpo, ruta.variables)
        if ruta.ajustar is not None:
            cuerpo = ruta.ajustar(cuerpo)
        salida["cuerpo"] = cuerpo
        return salida

    @staticmethod
    def _eventos(texto: str, n: Normalizador) -> list:
        eventos: list = []
        for bloque in texto.split("\n\n"):
            for linea in bloque.split("\n"):
                if linea.startswith("data: "):
                    datos = linea[len("data: ") :]
                    try:
                        eventos.append(n.valor(json.loads(datos)))
                    except ValueError:
                        eventos.append(n.texto(datos))
                elif linea.startswith(":"):
                    eventos.append({"comentario": linea[1:].strip()})
                elif linea.strip():
                    eventos.append({"linea": n.texto(linea)})
        return eventos

    # --- Lo que escribió ---------------------------------------------------------------

    def _efecto(self, foto: dict[str, dict[str, dict]], n: Normalizador, ruta: Ruta) -> dict:
        salida: dict[str, dict] = {}
        for tabla in TABLAS:
            antes, despues = self.foto_de_la_siembra[tabla], foto[tabla]
            if antes == despues:
                continue
            cambios: dict[str, Any] = {}
            borradas = sorted(n.texto(k) for k in antes.keys() - despues.keys())
            if borradas:
                cambios["borradas"] = borradas
            cambiadas = []
            for clave in sorted(antes.keys() & despues.keys(), key=lambda k: n.texto(k)):
                a, d = antes[clave], despues[clave]
                if a != d:
                    columnas = {
                        col: [self._celda(tabla, col, a[col], n), self._celda(tabla, col, d[col], n)]
                        for col in sorted(d)
                        if a.get(col) != d[col]
                    }
                    cambiadas.append({"fila": n.texto(clave), "columnas": columnas})
            if cambiadas:
                cambios["cambiadas"] = cambiadas
            nuevas = [despues[k] for k in despues.keys() - antes.keys()]
            if nuevas:
                nuevas.sort(key=n.clave_de_orden)
                cambios["añadidas"] = [
                    {col: self._celda(tabla, col, fila[col], n, nueva=True) for col in sorted(fila)} for fila in nuevas
                ]
            salida[tabla] = cambios
        return _sin_variables(salida, ruta.variables)

    def _celda(self, tabla: str, columna: str, valor: Any, n: Normalizador, *, nueva: bool = False) -> Any:
        if tabla == "password_reset_tokens" and columna == "token_hash" and valor not in self.siembra.hashes:
            return "<hash de un enlace nuevo>"
        # Lo que tardó el modelo en esta corrida: se guarda, pero no es comportamiento. Que se guarde o no, sí.
        if nueva and tabla == "messages" and columna in LATENCIAS_DE_UN_MENSAJE and valor is not None:
            return "<variable>"
        return n.valor(valor)


def _sin_variables(valor: Any, claves: tuple[str, ...]) -> Any:
    if not claves:
        return valor
    if isinstance(valor, dict):
        return {
            k: ("<variable>" if k in claves and isinstance(v, int | float) else _sin_variables(v, claves))
            for k, v in valor.items()
        }
    if isinstance(valor, list):
        return [_sin_variables(v, claves) for v in valor]
    return valor


@asynccontextmanager
async def abrir_la_red(url_del_servidor: str):
    """La base creada y sembrada, el modelo falso escuchando y la aplicación apuntando a los dos."""
    from app.main import app

    banco = Banco(url_del_servidor)
    modelo = ModeloFalso()
    parches = pytest.MonkeyPatch()
    motor_de_la_app = None
    await banco.crear()
    try:
        url_del_modelo = await modelo.arrancar()
        fijar_ajustes(parches, url_del_modelo)
        # Como `app/core/database.py`, contra la base de la red.
        motor_de_la_app = create_async_engine(banco.url, echo=False, pool_pre_ping=True, pool_recycle=1800)
        parches.setattr(database, "engine", motor_de_la_app)
        parches.setattr(
            database, "async_session", async_sessionmaker(motor_de_la_app, class_=AsyncSession, expire_on_commit=False)
        )
        # La aplicación entera, sin las dependencias que otra prueba haya dejado sustituidas.
        parches.setattr(app, "dependency_overrides", {})
        transporte = httpx.ASGITransport(app=app, raise_app_exceptions=False)
        async with httpx.AsyncClient(transport=transporte, base_url="http://prueba") as cliente:
            arnes = Arnes(banco, modelo, cliente)
            await arnes.preparar()
            yield arnes
    finally:
        parches.undo()
        if motor_de_la_app is not None:
            await motor_de_la_app.dispose()
        await modelo.parar()
        await banco.borrar()
