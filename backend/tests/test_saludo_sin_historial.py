"""Sin historial, Mabel saluda una sola vez por conversación, también tras recargar (ARQ2-01).

Qué protege. Con historial, el saludo guardado es la marca de que Mabel ya
saludó. Sin historial no se guarda nada, así que cada entrada —cada recarga—
volvía a generarlo: una llamada al modelo, que puede despertar Modal, hace
esperar un arranque en frío y gasta cupo de R-4, para resumir un check-in que
el estudiante ya leyó. Flujo aprobado por el PO el 2026-09-26: el servidor
anota solo la HORA del saludo en `sessions.meta` (`saludo_generado_at`),
nunca su contenido, y con esa marca un segundo `POST /greeting` no llama al
modelo y responde `{"greeting": null}`.

La marca se escribe con el stream ya terminado, en una transacción nueva
(nada entre el `commit()` de ③ y el modelo: lo vigila
`test_conexion_libre_durante_el_modelo.py`), y solo si el modelo respondió:
si falla, no hay marca y el siguiente intento lo genera. Tampoco se escribe si
quien pidió el saludo ya no está: el estudiante cerró la pestaña o perdió la
red mientras Mabel lo generaba, y marcarlo haría que no lo recibiera nunca.
Desde el cambio `saludo-con-latido` el servidor deja además de generarlo en
cuanto lo sabe; esta pregunta es la red para cuando no se entera a tiempo. Un saludo que no llegó a
quien lo pidió no cuenta como dado, y se genera al volver. Esto último se
prueba aquí en el servicio, y con la app de verdad y un cliente que se va en
`test_saludo_con_la_pila_real.py`.
"""

from __future__ import annotations

import json
from datetime import datetime

import httpx
import pytest
from fastapi import FastAPI

from app.middleware.auth import require_consent
from app.routers import session_router
from app.services.chat.avisos_del_turno import SaludoFallido
from tests.support import evento_del_saludo, make_user
from tests.test_memoria_sin_historial import ModeloQueAnota, montar


async def test_tras_recargar_no_se_vuelve_a_generar():
    h = montar(save_history=False)

    primero = await h.servicio.generate_greeting(h.sesion.id, h.sesion.user_id)
    # El estudiante recarga la página: el cliente, sin nada en memoria, lo pide otra vez.
    segundo = await h.servicio.generate_greeting(h.sesion.id, h.sesion.user_id)

    assert primero is not None and primero["id"] is None, "el primer saludo no se generó"
    assert segundo is None, "tras recargar, el servidor volvió a generar el saludo"
    assert len(h.modelo.llamadas) == 1, f"se llamó {len(h.modelo.llamadas)} veces al modelo para un solo saludo"


async def test_la_marca_guarda_la_hora_y_nunca_el_contenido():
    h = montar(save_history=False)

    saludo = await h.servicio.generate_greeting(h.sesion.id, h.sesion.user_id)

    meta = h.sesion.meta or {}
    assert set(meta) == {"saludo_generado_at"}, f"sessions.meta guarda más de lo que debe: {sorted(meta)}"
    datetime.fromisoformat(meta["saludo_generado_at"])
    assert saludo["content"] not in json.dumps(meta, ensure_ascii=False)
    assert h.mensajes.creados == [], "sin historial se guardó el saludo"


async def test_la_recarga_no_gasta_cupo():
    h = montar(save_history=False)
    contado: list[int] = []

    await h.servicio.generate_greeting(h.sesion.id, h.sesion.user_id, antes_del_modelo=lambda: contado.append(1))
    await h.servicio.generate_greeting(h.sesion.id, h.sesion.user_id, antes_del_modelo=lambda: contado.append(1))

    assert contado == [1], "el saludo que ya se dio gastó cupo de R-4"


async def test_si_quien_lo_pidio_ya_no_esta_no_se_marca():
    """El saludo en frío que el proxy cortó: el estudiante no lo vio, y una recarga lo vuelve a intentar."""
    h = montar(save_history=False)

    async def se_fue() -> bool:
        return True

    await h.servicio.generate_greeting(h.sesion.id, h.sesion.user_id, cliente_se_fue=se_fue)
    assert "saludo_generado_at" not in (h.sesion.meta or {}), "se marcó un saludo que nadie recibió"

    otra_vez = await h.servicio.generate_greeting(h.sesion.id, h.sesion.user_id)
    assert otra_vez is not None, "un saludo que nadie vio no se vuelve a intentar"


class ModeloQueMiraLaMarca(ModeloQueAnota):
    """Anota, al empezar a generar, si la sesión ya tenía la marca del saludo."""

    def __init__(self) -> None:
        super().__init__()
        self.sesion = None
        self.marca_al_generar: list[bool] = []

    async def generate_stream(self, messages, system_prompt, config=None, usage_sink=None):
        self.marca_al_generar.append("saludo_generado_at" in (self.sesion.meta or {}))
        async for trozo in super().generate_stream(messages, system_prompt, config, usage_sink):
            yield trozo


class ModeloQueFallaLaPrimeraVez(ModeloQueAnota):
    """La primera llamada falla como un arranque en frío cortado; las siguientes responden."""

    async def generate_stream(self, messages, system_prompt, config=None, usage_sink=None):
        if not self.llamadas:
            self.llamadas.append([dict(m) for m in messages])
            raise ValueError("LLM_ERROR: arranque en frío cortado")
        async for trozo in super().generate_stream(messages, system_prompt, config, usage_sink):
            yield trozo


async def test_la_marca_se_escribe_despues_del_modelo():
    """Marcar antes de generar daría por dado un saludo que todavía puede fallar (validación, P3)."""
    modelo = ModeloQueMiraLaMarca()
    h = montar(save_history=False, modelo=modelo)
    modelo.sesion = h.sesion

    await h.servicio.generate_greeting(h.sesion.id, h.sesion.user_id)

    assert modelo.marca_al_generar == [False], "la marca del saludo se escribió antes de que el modelo generara"
    assert "saludo_generado_at" in (h.sesion.meta or {})


async def test_si_el_modelo_falla_no_se_marca_y_el_siguiente_intento_lo_genera():
    h = montar(save_history=False, modelo=ModeloQueFallaLaPrimeraVez())

    # Un fallo, no `None`: `None` es «no hay saludo que dar», y el cliente lo lee
    # como «ya se dio» (`test_saludo_que_falla.py`, tercera revisión).
    with pytest.raises(SaludoFallido):
        await h.servicio.generate_greeting(h.sesion.id, h.sesion.user_id)
    assert "saludo_generado_at" not in (h.sesion.meta or {}), "un saludo que el modelo no dio quedó marcado"

    segundo = await h.servicio.generate_greeting(h.sesion.id, h.sesion.user_id)
    assert segundo is not None, "tras un fallo del modelo, el saludo no se volvió a intentar"
    assert len(h.modelo.llamadas) == 2


async def test_con_historial_la_marca_es_el_mensaje_guardado():
    h = montar(save_history=True)

    await h.servicio.generate_greeting(h.sesion.id, h.sesion.user_id)

    assert "saludo_generado_at" not in (h.sesion.meta or {})
    assert [m["role"] for m in h.mensajes.creados] == ["assistant"]


async def test_por_http_el_segundo_saludo_responde_null():
    """Por HTTP, el segundo `POST /greeting` responde `null` sin volver a llamar al modelo.

    Solo recorre el caso del cliente que sigue conectado, en una app mínima con
    el router. Que la ruta le pase al servicio `request.is_disconnected`, y que
    la app de verdad deje ver una desconexión, lo comprueba
    `test_saludo_con_la_pila_real.py`, con `app.main.app`: con un
    `BaseHTTPMiddleware` en la pila, la pregunta devolvía siempre `False`.
    """
    h = montar(save_history=False)
    usuario = make_user(user_id=h.sesion.user_id)
    app = FastAPI()
    app.include_router(session_router.router)
    app.dependency_overrides[require_consent] = lambda: usuario
    app.dependency_overrides[session_router._get_chat_service] = lambda: h.servicio

    transporte = httpx.ASGITransport(app=app, raise_app_exceptions=False)
    async with httpx.AsyncClient(transport=transporte, base_url="http://prueba") as cliente:
        primero = await cliente.post(f"/sessions/{h.sesion.id}/greeting")
        segundo = await cliente.post(f"/sessions/{h.sesion.id}/greeting")

    assert primero.status_code == 200 and evento_del_saludo(primero.text)["greeting"]["id"] is None
    assert evento_del_saludo(segundo.text) == {"greeting": None}
    assert len(h.modelo.llamadas) == 1
