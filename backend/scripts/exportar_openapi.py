"""El contrato de la API, publicado en el repositorio (cambio `contratos-en-las-fronteras`, D1).

Por qué existe
--------------
Lo que cruza entre el servidor y el cliente no estaba declarado en ningún sitio
que se comprobara: añadir, renombrar o cambiar de tipo un campo no rompía nada en
ninguno de los dos lados, y la deriva costó al menos seis defectos (el `aviso` que
viajaba como `error`, la distribución que no era una lista, la tasa cien veces
más pequeña…). Este guion escribe el documento OpenAPI que sirve la aplicación en
`frontend/src/api/generado/openapi.json`. Desde ahí:

- cada commit que cambia la API enseña el diff de su contrato, porque
  `tests/test_contrato_publicado.py` falla si la aplicación y el archivo divergen;
- el cliente genera de él sus tipos (`npm run api:tipos`), sin Python ni
  dependencias del backend en el job del frontend ni en la imagen.

El formato es fijo para que el archivo sea estable: sangría de 2, sin escapar lo
que no es ASCII, las claves en el orden natural de la aplicación (ordenarlas
desordenaría los campos de cada modelo en los tipos generados) y un salto de
línea al final. El documento no depende de las variables de entorno.

Uso, desde `backend/`:

    python -m scripts.exportar_openapi            # escribe el archivo
    python -m scripts.exportar_openapi --comprobar  # sale con 1 si está desfasado
"""

from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[2]
DESTINO = RAIZ / "frontend" / "src" / "api" / "generado" / "openapi.json"


def documento() -> str:
    """El documento OpenAPI de la aplicación, con el formato del archivo publicado."""
    # Importar la aplicación pide una URL de base de datos (no se conecta a nada).
    os.environ.setdefault("DATABASE_URL", "postgresql+asyncpg://x:x@localhost:5432/x")
    from app.main import app

    return json.dumps(app.openapi(), indent=2, ensure_ascii=False) + "\n"


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n", 1)[0])
    parser.add_argument(
        "--comprobar",
        action="store_true",
        help="no escribe nada: sale con 1 si el archivo publicado no coincide con la aplicación",
    )
    args = parser.parse_args(argv)
    texto = documento()
    if args.comprobar:
        actual = DESTINO.read_text(encoding="utf-8") if DESTINO.exists() else None
        if actual != texto:
            print(f"{DESTINO.relative_to(RAIZ)} está desfasado: python -m scripts.exportar_openapi", file=sys.stderr)
            return 1
        print(f"{DESTINO.relative_to(RAIZ)} está al día")
        return 0
    DESTINO.parent.mkdir(parents=True, exist_ok=True)
    DESTINO.write_text(texto, encoding="utf-8")
    print(f"Escrito {DESTINO.relative_to(RAIZ)} ({len(texto.encode('utf-8'))} bytes)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
