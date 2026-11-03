"""El contrato de los dos sondeos de salud (T-2b, cambio `contratos-en-las-fronteras`).

- `SaludDelServidor`: `GET /api/v1/health`, que el despliegue y el panel usan para
  saber si la aplicación responde y qué versión sirve.
- `SaludDelModelo`: `GET /api/v1/llm/health`, el sondeo del motor activo con que el
  cliente despierta el modelo y pinta el chip de estado. Es una de las pocas
  respuestas con claves que pueden faltar: cada camino del sondeo trae las suyas, y
  el nombre del motor solo llega a quien pasa la guarda de administrador
  (`llm_health_router._visible_para`). Por eso la ruta serializa con
  `response_model_exclude_unset`: con el modelo serializado entero, el estudiante
  recibiría `"provider": null`, una clave que hoy no le llega.

Los campos de `SaludDelModelo` van en el orden en que los arma cada camino del
sondeo, así que la respuesta sale byte a byte como con la anotación `-> dict` de
antes (`tests/test_llm_provider_hidden.py`). Prohíbe las claves sin declarar: si el
sondeo añade una, las pruebas caen en vez de que desaparezca de la respuesta.
"""

from typing import Literal

from pydantic import ConfigDict

from app.schemas.contrato import Respuesta, RespuestaConClavesOpcionales
from app.schemas.vocabularios import EstadoDelModelo


class SaludDelServidor(Respuesta):
    status: Literal["ok"]
    version: str


class SaludDelModelo(RespuestaConClavesOpcionales):
    """El estado del motor activo. Solo `status` llega siempre."""

    model_config = ConfigDict(extra="forbid")

    status: EstadoDelModelo
    # Lo que tardó el sondeo, si llegó a hablar con el motor.
    elapsed_ms: int | None = None
    # El código con que respondió el motor, si no fue 200 ni 503.
    http_status: int | None = None
    # Por qué está caído sin respuesta: `timeout`, `sin_configurar` o el nombre de la
    # excepción. Texto abierto: sale del nombre de una excepción.
    reason: str | None = None
    # El texto de la excepción, hasta 200 caracteres.
    detail: str | None = None
    # El id del motor y el nombre de su ficha: solo para quien pasa la guarda de
    # administrador. El id no se cierra (solo lo escribe `services/llm/motores.py`).
    provider: str | None = None
    provider_label: str | None = None
    # La respuesta salió de la caché del proceso (15 s).
    cached: bool | None = None
