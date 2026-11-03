"""Límites de intentos (R-4 de la auditoría del 2026-09-20), en memoria.

Qué frenan
----------
- **El inicio de sesión**: 10 fallos por cuenta cada 15 minutos. Los correos
  institucionales son predecibles (nombre.apellido@academia…), así que sin
  límite se podían probar contraseñas contra una cuenta sin fin.
- **La recuperación de contraseña**: 5 por cuenta cada hora. Cada una envía
  un correo real.
- **Las llamadas al modelo**: 20 por minuto y 300 al día por estudiante,
  sumando mensajes y saludos. Sin tope, una sola cuenta podía gastar el
  presupuesto del modelo y dejar sin servicio a las demás.

Los umbrales los decidió el PO el 2026-09-23 sobre el uso real medido en
producción: el máximo de una persona fue 15 mensajes en un minuto y 51 en un
día, 9 fallos seguidos contra una misma cuenta y 3 recuperaciones en una
hora. Quedan holgados sobre eso.

Por cuenta, y no por IP
-----------------------
El backend no ve la IP del estudiante, sino la del proxy: delante están
Cloudflare y Railway, y todas las IP de la bitácora caen en 100.64.0.0/10.
Un límite por IP agruparía a desconocidos. El PO decidió no cambiar eso
(2026-09-23).

La clave de una cuenta es el correo tal como llega, ya normalizado por el
esquema, exista la cuenta o no: el límite se comporta igual en los dos casos
y no revela qué correos están registrados.

En memoria
----------
Producción corre UN proceso de uvicorn (ver el Dockerfile), así que un
contador en memoria ve todas las peticiones. Se reinicia con cada despliegue,
lo que como mucho le devuelve el margen a quien estaba bloqueado. Si algún
día hay más de un proceso o de una réplica, cada uno contará por su lado y el
límite real se multiplicará: entonces habrá que llevarlo a la base.

Sin cerrojos: cada límite se comprueba y se anota en UNA sola operación,
`admitir`, que no espera a nada y por eso es atómica en el bucle de eventos.
Hasta el 2026-11-03 eran dos (`espera` y `anotar`), y la atomicidad dependía de
que quien las llamaba no metiera un `await` en medio (ARQ2-04b): si se anota al
volver de la base —cuando ya se sabe que falló—, cien peticiones en paralelo
pasan todas la comprobación con el contador a cero. Por eso el inicio de
sesión admite ANTES de mirar la contraseña y borra la cuenta si acierta.

Dónde vive cada pieza
---------------------
Aquí, el puerto (`AlmacenDeLimites`), su implementación en memoria (`Limite`),
los cuatro límites y `admitir_llamada_al_modelo`, sin nada de HTTP: el núcleo no
importa FastAPI (`tests/test_capas.py`). La respuesta —el 429, sus textos en
español, `Retry-After` y el recordatorio del SOS— se construye en
`app/middleware/limites_http.py`. El puerto es síncrono a propósito: el PO
decidió memoria y un proceso (2026-09-23 y 2026-09-26). Si algún día el almacén
sale del proceso, pasará a asíncrono, y su `admitir` tendrá que ser atómico en
el almacén (un `INCR` con caducidad, o un `UPDATE … RETURNING`).

Lo que el límite NO evita: que alguien bloquee a propósito una cuenta ajena
tecleando mal su contraseña diez veces cada cuarto de hora. Es el precio de
limitar por cuenta sin ver la IP. Lo mitiga que recuperar la contraseña
desbloquee la cuenta, y un redespliegue vacía todos los contadores.

Los mensajes con señales de riesgo no pasan por aquí: pasan siempre y no
cuentan (decisión del PO, 2026-09-23; ver `session_router.send_message`).
"""

from __future__ import annotations

import math
import time
from collections import deque
from collections.abc import Callable
from datetime import timedelta
from typing import Literal, Protocol

# A partir de cuántas claves distintas se barre lo caducado, y cada cuánto
# como mucho. Cada correo tecleado es una clave, y quien prueba correos al
# azar las acumula. Barrer es recorrerlas todas: hacerlo en cada anotación,
# con miles vivas, bloqueaba el único proceso para todo el mundo.
_BARRIDO = 10_000
_BARRIDO_CADA = 60.0
# Tope duro: por encima se olvida la clave más antigua. Así un aluvión de
# correos inventados no agota la memoria; a cambio, puede borrar el contador
# de una cuenta, pero cada clave que lo empuja cuesta una petición.
_MAXIMO_DE_CLAVES = 50_000


class AlmacenDeLimites(Protocol):
    """El puerto de un límite: comprobar y anotar a la vez, y olvidar."""

    def admitir(self, clave: str) -> int | None:
        """Si cabe, lo anota y devuelve `None`; si no, no anota y devuelve los segundos que faltan."""
        ...

    def olvidar(self, clave: str) -> None:
        """Borra la cuenta de esa clave."""
        ...


class Limite:
    """Como mucho `maximo` eventos por clave dentro de una ventana deslizante, en memoria.

    Implementa `AlmacenDeLimites`.
    """

    def __init__(self, maximo: int, ventana: timedelta, *, reloj: Callable[[], float] = time.monotonic) -> None:
        self.maximo = maximo
        self.ventana = ventana.total_seconds()
        self._reloj = reloj
        self._eventos: dict[str, deque[float]] = {}
        self._ultimo_barrido = float("-inf")

    def _vigentes(self, clave: str, ahora: float) -> deque[float] | None:
        cola = self._eventos.get(clave)
        if cola is None:
            return None
        while cola and cola[0] <= ahora - self.ventana:
            cola.popleft()
        if not cola:
            del self._eventos[clave]
            return None
        return cola

    def admitir(self, clave: str) -> int | None:
        """Comprueba y anota en una sola operación (ARQ2-04b).

        Si el intento cabe en la ventana, lo anota y devuelve `None`. Si no
        cabe, NO lo anota —un intento frenado no alarga el bloqueo— y devuelve
        los segundos hasta poder volver a intentarlo, nunca menos de 1.
        """
        ahora = self._reloj()
        if (segundos := self._espera(clave, ahora)) is not None:
            return segundos
        self._anotar(clave, ahora)
        return None

    def _espera(self, clave: str, ahora: float) -> int | None:
        """Segundos hasta poder volver a intentarlo, o `None` si ya se puede. No anota."""
        cola = self._vigentes(clave, ahora)
        if cola is None or len(cola) < self.maximo:
            return None
        return max(1, math.ceil(cola[0] + self.ventana - ahora))

    def _anotar(self, clave: str, ahora: float) -> None:
        if len(self._eventos) >= _BARRIDO and ahora - self._ultimo_barrido >= _BARRIDO_CADA:
            self._ultimo_barrido = ahora
            for otra in list(self._eventos):
                self._vigentes(otra, ahora)
        if clave not in self._eventos and len(self._eventos) >= _MAXIMO_DE_CLAVES:
            # El diccionario conserva el orden de inserción: la primera es la
            # clave que lleva más tiempo dentro.
            del self._eventos[next(iter(self._eventos))]
        self._eventos.setdefault(clave, deque()).append(ahora)

    def olvidar(self, clave: str) -> None:
        """Borra la cuenta de una clave: un inicio de sesión correcto la limpia."""
        self._eventos.pop(clave, None)

    def vaciar(self) -> None:
        """Olvida todo. Para las pruebas."""
        self._eventos.clear()


FALLOS_DE_INICIO = Limite(10, timedelta(minutes=15))
RECUPERACIONES = Limite(5, timedelta(hours=1))
LLAMADAS_POR_MINUTO = Limite(20, timedelta(minutes=1))
LLAMADAS_POR_DIA = Limite(300, timedelta(days=1))

TODOS = (FALLOS_DE_INICIO, RECUPERACIONES, LLAMADAS_POR_MINUTO, LLAMADAS_POR_DIA)


# El recordatorio del botón SOS, un solo texto (B4 del plan de cierre, cambio
# `deteccion-en-dos-capas`). Lo llevan los avisos que dejan al estudiante sin
# Mabel: el del límite de mensajes (`app/middleware/limites_http.py`) y, desde
# el 2026-10-17, todos los que cierran un turno sin respuesta
# (`chat_service._cierre_sin_respuesta`). Vive aquí y no junto al 429 porque un
# servicio no importa de `middleware/`. El cliente lleva el mismo texto para
# cuando se corta la conexión (`frontend/src/constants/recordatorioDelSos.ts`),
# y `tests/test_recordatorio_del_sos.py` compara los dos.
RECORDATORIO_DEL_SOS = "Si necesitas ayuda ahora mismo, pulsa el botón SOS."


def admitir_llamada_al_modelo(usuario_id: object) -> tuple[Literal["dia", "minuto"], int] | None:
    """Admite una llamada al modelo (un mensaje o un saludo), o dice qué la frena.

    Comprueba el día y el minuto, en ese orden, y solo si caben los dos anota
    los dos: un intento frenado no gasta ninguno de los dos cupos. Devuelve
    `None` si la admite, o qué límite frenó (`"dia"` o `"minuto"`) y cuántos
    segundos faltan. Lee los dos límites del módulo en cada llamada, así que
    una prueba puede sustituirlos.
    """
    clave = str(usuario_id)
    dia, minuto = LLAMADAS_POR_DIA, LLAMADAS_POR_MINUTO
    if (segundos := dia._espera(clave, dia._reloj())) is not None:
        return "dia", segundos
    if (segundos := minuto._espera(clave, minuto._reloj())) is not None:
        return "minuto", segundos
    minuto._anotar(clave, minuto._reloj())
    dia._anotar(clave, dia._reloj())
    return None
