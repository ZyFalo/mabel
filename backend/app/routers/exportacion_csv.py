"""Las exportaciones CSV del panel (métricas, bitácora, cola de crisis y reportes), armadas en un solo sitio.

Cada una repetía lo mismo: exigir la clave de seudónimos, pasar cada fila por `csv.writer` y
devolver un `StreamingResponse` de tipo `text/csv` con su `Content-Disposition`. Aquí está una vez.

**Por qué la clave se exige al abrir la exportación y no al responder.** Las exportaciones firman
sus identificadores con la clave del despliegue (`app/core/anonimizacion.py`). Si falta, hay que
fallar ANTES de abrir el flujo: dentro del generador de filas llegaría tarde, con las cabeceras ya
enviadas y la fila de auditoría ya confirmada, y el resultado sería un CSV que se corta a media
descarga bajo un HTTP 200, con la bitácora diciendo que la exportación salió bien. Un fichero a
medias que parece bueno es peor que un error. Por eso `ExportacionCsv.abrir` se llama al principio
de la ruta, después de lo que puede rechazar la petición con un 4xx (un filtro inválido, un actor que
no se resuelve) y antes de escribir la bitácora; y `responder` se llama al final, cuando ya hay filas
que dar. `tests/test_exportaciones_sin_clave.py` atraviesa las cuatro rutas sin clave y exige que
ninguna haya escrito la bitácora.

`tests/test_exportacion_csv.py` fija los bytes (el dialecto por defecto de `csv.writer`: comas,
comillas dobles y `\\r\\n`, un trozo por fila) y falla si un router vuelve a armar un CSV por su cuenta.
"""

from __future__ import annotations

import csv
import io
from collections.abc import AsyncIterable, AsyncIterator, Sequence
from dataclasses import dataclass

from fastapi.responses import StreamingResponse

from app.core.anonimizacion import exigir_clave

Fila = Sequence[object]


async def _como_texto(filas: AsyncIterable[Fila]) -> AsyncIterator[str]:
    """Cada fila como un trozo de texto CSV, tal como la escribe `csv.writer` por defecto."""
    async for fila in filas:
        buf = io.StringIO()
        csv.writer(buf).writerow(fila)
        yield buf.getvalue()


@dataclass(frozen=True)
class ExportacionCsv:
    """Una exportación CSV del panel con su clave ya comprobada: se abre al principio y responde al final."""

    archivo: str

    @classmethod
    def abrir(cls, archivo: str) -> ExportacionCsv:
        """Exige la clave de seudónimos (`ClaveDeAnonimizacionAusente` si falta) y devuelve la exportación.

        Llámala antes de escribir la fila de auditoría: ver el docstring del módulo.
        """
        exigir_clave()
        return cls(archivo)

    def responder(self, filas: AsyncIterable[Fila]) -> StreamingResponse:
        """El flujo `text/csv` que descarga el navegador con el nombre `archivo`; una fila por trozo."""
        return StreamingResponse(
            _como_texto(filas),
            media_type="text/csv",
            headers={"Content-Disposition": f'attachment; filename="{self.archivo}"'},
        )
