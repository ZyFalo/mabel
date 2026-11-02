"""La versión de la app es una sola, y la misma a los dos lados (decisión 26 del PO).

Qué protege. Hasta el 2026-10-17 el backend escribía «0.1.0» dos veces, en
`FastAPI(version=…)` y en la respuesta de `/api/v1/health`, y el frontend
decía «0.0.0» en `package.json`: tres números y ninguno era una versión. El PO
decidió la 1.0.0, con el código corto del despliegue al lado, que es lo que
pinta el panel. El backend la tiene ahora en un solo sitio, `APP_VERSION` en
`app/core/config.py` (una constante del módulo y no un campo de `Settings`: no
es configuración del despliegue), y esta prueba la ata a la del frontend:
subir una sin la otra cae aquí.
"""

from __future__ import annotations

import json
from pathlib import Path

import httpx

from app.core.config import APP_VERSION
from app.main import app

BACKEND = Path(__file__).resolve().parents[1]
PAQUETE_DEL_FRONTEND = BACKEND.parent / "frontend" / "package.json"


def test_la_app_declara_la_version():
    assert app.version == APP_VERSION, f"FastAPI declara la versión {app.version} y la app es la {APP_VERSION}"
    assert app.openapi()["info"]["version"] == APP_VERSION


async def test_el_sondeo_de_salud_dice_la_version():
    transporte = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transporte, base_url="http://prueba") as cliente:
        respuesta = await cliente.get("/api/v1/health")

    assert respuesta.status_code == 200
    assert respuesta.json() == {"status": "ok", "version": APP_VERSION}, (
        f"/api/v1/health dice {respuesta.json()} y la app es la {APP_VERSION}"
    )


def test_el_frontend_dice_la_misma_version():
    paquete = json.loads(PAQUETE_DEL_FRONTEND.read_text(encoding="utf-8"))

    assert paquete["version"] == APP_VERSION, (
        f"el frontend dice {paquete['version']} en package.json y el backend {APP_VERSION} en "
        f"app/core/config.py: la versión se sube a la vez en los dos sitios"
    )


def test_el_backend_no_la_escribe_en_otro_sitio():
    # Un solo sitio: el número no aparece escrito fuera de `config.py`.
    literales = (f'"{APP_VERSION}"', f"'{APP_VERSION}'")
    con_copia = [
        str(archivo.relative_to(BACKEND))
        for archivo in sorted((BACKEND / "app").rglob("*.py"))
        if archivo.name != "config.py" and any(literal in archivo.read_text(encoding="utf-8") for literal in literales)
    ]
    assert not con_copia, f"la versión está escrita a mano fuera de app/core/config.py: {con_copia}"
