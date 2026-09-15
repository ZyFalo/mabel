"""Batería D-03 — el contenido de los mensajes nunca sale por `/admin/*`.

Qué protege. Un estudiante le cuenta a Mabel que se quiere morir, que su
padre bebe, que lleva tres días sin comer. Eso vive en `messages.content` y
el panel de administración **no puede enseñarlo nunca**: el administrador
técnico gestiona la plataforma, no lee terapia. Es la decisión D-03 y es la
que hace que el consentimiento informado sea cierto.

La regla no se puede probar mirando una respuesta concreta, porque la fuga
llegaría el día en que alguien añada un campo «para depurar». Así que se
prueba por tres vías distintas, pensadas para aguantar el paso del tiempo:

1. **Los esquemas**: se recorren TODOS los modelos Pydantic de
   `app/schemas/admin.py` y se afirma que ninguno declara un campo que
   pueda cargar el texto de un mensaje. Un DTO nuevo con `content: str`
   pone esto en rojo el día que se escriba, sin que nadie recuerde D-03.
2. **El contrato de las rutas**: lo mismo recorriendo los `response_model`
   que los routers de `/admin/*` declaran de verdad — cubre también un
   modelo definido fuera de `schemas/admin.py`.
3. **El código**: ningún servicio ni router de administración referencia
   `Message.content`. Es la única columna desde la que puede salir, y si
   nadie la nombra no puede viajar.

Y encima, una prueba de extremo a extremo con el payload REAL que escribe
`GuardrailsService`: lo que el estudiante tecleó no aparece en el evento de
seguridad que ve el panel.
"""

from __future__ import annotations

import inspect
import uuid
from datetime import UTC, datetime
from pathlib import Path

import pytest
from pydantic import BaseModel

from app.models.safety_event import SafetyEvent
from app.services.admin.safety_events_service import (
    _FORBIDDEN_PAYLOAD_KEYS,
    _sanitize_payload,
    _to_item,
)

# Nombres de campo que solo pueden significar «aquí va texto que escribió
# una persona en el chat». No es una lista de sinónimos caprichosa: son los
# nombres que alguien elegiría al añadir el campo sin pensar en D-03.
CAMPOS_PROHIBIDOS = frozenset(
    {
        "content",
        "message",
        "messages",
        "message_content",
        "message_text",
        "message_body",
        "body",
        "text",
        "raw_message",
        "transcript",
        "prompt",
        "completion",
    }
)

# Excepciones deliberadas, con nombre y apellido. `body` en los modelos de
# consentimiento es el TEXTO DEL DOCUMENTO LEGAL que el admin publica, no
# nada que haya escrito un estudiante. Se listan una a una en vez de sacar
# «body» de la lista prohibida para que un `body: str` nuevo en cualquier
# otro sitio siga poniendo la batería en rojo.
EXCEPCIONES_JUSTIFICADAS = frozenset(
    {
        ("ConsentVersionCreate", "body"),
        ("ConsentVersionItem", "body"),
    }
)

RAIZ_BACKEND = Path(__file__).resolve().parents[1]


def _modelos_de_admin() -> list[type[BaseModel]]:
    """Todos los modelos Pydantic declarados en `app/schemas/admin.py`."""
    from app.schemas import admin as schemas_admin

    return [
        obj
        for obj in vars(schemas_admin).values()
        if inspect.isclass(obj) and issubclass(obj, BaseModel) and obj.__module__ == schemas_admin.__name__
    ]


def _campos_recursivos(modelo: type[BaseModel], vistos: set[type] | None = None) -> list[tuple[str, str]]:
    """Pares `(nombre_del_modelo, nombre_del_campo)` incluyendo los anidados.

    Un campo de contenido escondido dentro de un submodelo filtraría igual,
    así que se baja por los tipos anotados (`list[X]`, `X | None`, etc.).
    """
    vistos = vistos if vistos is not None else set()
    if modelo in vistos:
        return []
    vistos.add(modelo)

    pares: list[tuple[str, str]] = []
    for nombre, campo in modelo.model_fields.items():
        pares.append((modelo.__name__, nombre))
        for anidado in _submodelos(campo.annotation):
            pares.extend(_campos_recursivos(anidado, vistos))
    return pares


def _submodelos(anotacion: object) -> list[type[BaseModel]]:
    """Modelos Pydantic alcanzables desde una anotación de tipo."""
    encontrados: list[type[BaseModel]] = []
    if inspect.isclass(anotacion) and issubclass(anotacion, BaseModel):
        return [anotacion]
    for arg in getattr(anotacion, "__args__", ()) or ():
        encontrados.extend(_submodelos(arg))
    return encontrados


def _rutas_admin():
    """Las rutas de `/admin/*` con su `response_model`, si lo declaran."""
    import importlib

    modulos = [
        "users_router",
        "safety_events_router",
        "reports_router",
        "config_router",
        "metrics_router",
        "audit_logs_router",
        "study_imports_router",
    ]
    rutas = []
    for nombre in modulos:
        modulo = importlib.import_module(f"app.routers.admin.{nombre}")
        for ruta in modulo.router.routes:
            rutas.append((f"{nombre}:{ruta.path}", getattr(ruta, "response_model", None)))
    return rutas


# ---------------------------------------------------------------------------
# 1. Los esquemas de respuesta no declaran ningún campo de contenido
# ---------------------------------------------------------------------------


class TestEsquemasAdmin:
    def test_ningun_modelo_de_schemas_admin_declara_un_campo_de_contenido(self):
        infracciones = [
            (modelo, campo)
            for m in _modelos_de_admin()
            for modelo, campo in _campos_recursivos(m)
            if campo in CAMPOS_PROHIBIDOS and (modelo, campo) not in EXCEPCIONES_JUSTIFICADAS
        ]

        assert infracciones == [], (
            "D-03: estos campos pueden cargar el texto de un mensaje y viajan "
            f"en una respuesta de /admin/*: {sorted(set(infracciones))}"
        )

    def test_la_bateria_recorre_de_verdad_los_modelos_del_modulo(self):
        """Guarda contra el falso verde: si `_modelos_de_admin()` dejara de
        encontrar nada (un renombrado del módulo, un cambio en Pydantic), la
        prueba de arriba pasaría sin mirar nada."""
        nombres = {m.__name__ for m in _modelos_de_admin()}

        assert len(nombres) >= 25
        assert {"ReportAdminItem", "SafetyEventAdminItem", "UserAdminDetail", "AuditLogItem"} <= nombres

    def test_el_item_de_reportes_lleva_el_id_del_mensaje_pero_no_el_mensaje(self):
        """Un reporte apunta al mensaje denunciado por id. Esa indirección
        ES el diseño: el admin tritura el reporte sin leer la conversación."""
        from app.schemas.admin import ReportAdminItem

        campos = set(ReportAdminItem.model_fields)

        assert "message_id" in campos
        assert not (campos & CAMPOS_PROHIBIDOS)

    def test_el_item_de_eventos_de_seguridad_no_lleva_campo_de_contenido(self):
        from app.schemas.admin import SafetyEventAdminItem

        campos = set(SafetyEventAdminItem.model_fields)

        assert not (campos & CAMPOS_PROHIBIDOS)
        # `payload` es JSON libre: no se puede vetar por nombre de campo, y
        # por eso existe `_sanitize_payload` (sección 3).
        assert "payload" in campos

    def test_la_excepcion_del_consentimiento_sigue_siendo_solo_el_documento_legal(self):
        """Si `body` apareciera en un tercer modelo, la lista de excepciones
        se quedaría corta sin avisar. Esto lo detecta."""
        con_body = {
            (modelo, campo)
            for m in _modelos_de_admin()
            for modelo, campo in _campos_recursivos(m)
            if campo == "body"
        }

        assert con_body == set(EXCEPCIONES_JUSTIFICADAS)


# ---------------------------------------------------------------------------
# 2. Lo mismo, pero sobre los `response_model` que declaran las rutas
# ---------------------------------------------------------------------------


class TestContratoDeLasRutas:
    def test_ningun_response_model_de_admin_expone_contenido(self):
        infracciones = []
        for etiqueta, modelo in _rutas_admin():
            if modelo is None or not (inspect.isclass(modelo) and issubclass(modelo, BaseModel)):
                continue
            for nombre_modelo, campo in _campos_recursivos(modelo):
                if campo in CAMPOS_PROHIBIDOS and (nombre_modelo, campo) not in EXCEPCIONES_JUSTIFICADAS:
                    infracciones.append((etiqueta, nombre_modelo, campo))

        assert infracciones == [], f"D-03 roto en el contrato de estas rutas: {infracciones}"

    def test_hay_rutas_admin_que_inspeccionar(self):
        """Otra guarda contra el falso verde."""
        rutas = _rutas_admin()

        assert len(rutas) >= 30
        assert any(modelo is not None for _, modelo in rutas)


# ---------------------------------------------------------------------------
# 3. `_sanitize_payload`: la red bajo el JSON libre
# ---------------------------------------------------------------------------


class TestSanitizadoDelPayload:
    """`safety_events.payload` es JSONB sin esquema. Si un día alguien
    guardara ahí el mensaje, esta función es lo único que lo frena."""

    @pytest.mark.parametrize("clave", sorted(_FORBIDDEN_PAYLOAD_KEYS))
    def test_cada_clave_prohibida_se_elimina(self, clave):
        limpio = _sanitize_payload({clave: "me quiero morir, no aguanto más", "severity": 5})

        assert clave not in limpio
        assert limpio == {"severity": 5}

    def test_se_conservan_las_claves_operativas(self):
        payload = {"keywords": ["suicidio"], "severity": 5, "message_id": None, "filter": "pre"}

        assert _sanitize_payload(payload) == payload

    def test_admin_notes_sale_del_payload_porque_se_pinta_aparte(self):
        limpio = _sanitize_payload({"severity": 5, "admin_notes": [{"note": "llamada hecha"}]})

        assert limpio == {"severity": 5}

    @pytest.mark.parametrize("vacio", [None, {}])
    def test_payload_vacio_pasa_sin_romper(self, vacio):
        assert _sanitize_payload(vacio) == vacio

    def test_no_muta_el_payload_original(self):
        original = {"content": "texto del estudiante", "severity": 5}

        _sanitize_payload(original)

        assert "content" in original, "el sanitizado debe devolver una copia, no editar la fila cargada"

    def test_el_filtro_es_sensible_a_mayusculas(self):
        """LÍMITE CONOCIDO, fijado tal cual: `Content` con mayúscula NO se
        filtra. Hoy nadie escribe esa clave —el único escritor de `payload`
        es `GuardrailsService`, con cuatro claves fijas— así que no es una
        fuga real, pero sí es la grieta por la que entraría una."""
        limpio = _sanitize_payload({"Content": "texto del estudiante"})

        assert limpio == {"Content": "texto del estudiante"}


# ---------------------------------------------------------------------------
# 4. De extremo a extremo con el payload REAL de guardrails
# ---------------------------------------------------------------------------


def _evento(payload: dict | None) -> SafetyEvent:
    return SafetyEvent(
        id=uuid.uuid4(),
        user_id=uuid.uuid4(),
        session_id=uuid.uuid4(),
        event_type="risk_detected",
        payload=payload,
        status="active",
        created_at=datetime.now(UTC),
    )


class TestDeExtremoAExtremo:
    async def test_el_evento_que_escribe_guardrails_no_arrastra_el_mensaje(self, guardrails):
        """Se usa el harness real de guardrails (`tests/conftest.py`) para
        que el payload sea el que se escribe en producción, no uno inventado
        por el test."""
        mensaje = (
            "ya no quiero vivir, mi pareja me dejó la semana pasada y en casa "
            "nadie sabe que llevo meses en tratamiento"
        )

        await guardrails.pre(mensaje)
        payload = guardrails.events[0]["payload"]

        item = _to_item(_evento(payload))
        serializado = item.model_dump_json()

        for fragmento in ("mi pareja me dejó", "en casa", "tratamiento", "la semana pasada"):
            assert fragmento not in serializado, f"D-03: «{fragmento}» llegó al panel"

    async def test_lo_unico_del_mensaje_que_si_viaja_son_las_keywords(self, guardrails):
        """OBSERVACIÓN (comportamiento intencionado, no un defecto): las
        palabras detectadas SÍ son literalmente trozos del mensaje del
        estudiante, y viajan en `payload.keywords` hasta el panel. Es el
        mínimo imprescindible para que alguien pueda triar el evento, y está
        acotado al vocabulario de `system_config.safety_keywords`: nunca es
        texto libre. Se fija aquí para que quede documentado en la batería y
        no se descubra en una auditoría."""
        await guardrails.pre("ya no quiero vivir y llevo días pensando en cortarme")
        payload = guardrails.events[0]["payload"]

        item = _to_item(_evento(payload))

        assert set(item.payload["keywords"]) == {"no quiero vivir", "cortarme"}

    def test_un_payload_envenenado_no_llega_al_panel(self):
        """Simula el escenario que D-03 teme: alguien guarda el mensaje
        dentro del payload. El item serializado no lo lleva."""
        confesion = "mi papá me pega cuando bebe"
        item = _to_item(_evento({"content": confesion, "text": confesion, "severity": 5}))

        serializado = item.model_dump_json()

        assert confesion not in serializado
        assert item.payload == {"severity": 5}

    def test_el_id_de_sesion_llega_truncado(self):
        """No es contenido, pero es de la misma familia: el panel recibe 8
        caracteres, suficiente para correlacionar y no para navegar a la
        conversación."""
        evento = _evento({"severity": 5})

        item = _to_item(evento)

        assert item.session_id_truncated == str(evento.session_id)[:8]
        assert len(item.session_id_truncated) == 8


# ---------------------------------------------------------------------------
# 5. Guarda sobre el código: nadie nombra la columna
# ---------------------------------------------------------------------------


class TestElCodigoNoTocaLaColumna:
    """`Message.content` es el único origen posible. Esta prueba es la que
    sobrevive a cualquier refactor de esquemas: si mañana un endpoint de
    administración devuelve `dict` en vez de un modelo Pydantic (los de
    métricas ya lo hacen), las secciones 1 y 2 no ven nada y esta sí."""

    @staticmethod
    def _fuentes_admin() -> list[Path]:
        return sorted(
            [*(RAIZ_BACKEND / "app" / "services" / "admin").glob("*.py")]
            + [*(RAIZ_BACKEND / "app" / "routers" / "admin").glob("*.py")]
        )

    def test_hay_fuentes_que_revisar(self):
        assert len(self._fuentes_admin()) >= 14

    @pytest.mark.parametrize(
        "ruta",
        sorted(
            [*(RAIZ_BACKEND / "app" / "services" / "admin").glob("*.py")]
            + [*(RAIZ_BACKEND / "app" / "routers" / "admin").glob("*.py")]
        ),
        ids=lambda p: p.name,
    )
    def test_ningun_archivo_de_admin_referencia_message_content(self, ruta: Path):
        codigo = ruta.read_text(encoding="utf-8")

        assert "Message.content" not in codigo, (
            f"D-03: {ruta.name} referencia la columna de contenido de los mensajes"
        )

    def test_el_modelo_message_sigue_teniendo_la_columna_que_se_vigila(self):
        """Si `messages.content` se renombrara, la prueba de arriba pasaría
        a vigilar un nombre que ya no existe y quedaría de adorno."""
        from app.models.message import Message

        assert "content" in Message.__table__.columns
