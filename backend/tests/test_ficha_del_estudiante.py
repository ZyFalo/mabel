"""El recuento de eventos de riesgo no viaja junto al nombre completo.

Qué protege. La ficha que devuelve `GET /admin/users/{id}` condicionaba el
correo al rol —solo `clinical_reviewer` lo recibe sin enmascarar— pero
devolvía `total_safety_events` a todo el mundo. El cajón de `/admin/users`
lo pinta dos paneles por debajo de `display_name`, así que el administrador
técnico leía «Juan Pérez — Eventos de seguridad: 3» sin salir de una
pantalla que tiene permitida.

Unir «persona con nombre» con «episodio de crisis» es exactamente lo que el
rol `clinical_reviewer` existe para NO regalar (D-29), y el PO confirmó que
administración y revisión clínica serán personas distintas: no hay
mitigación organizativa que lo cubra. Lo encontró la auditoría de código
del 2026-09-20 (hallazgo R-2).

Las cuatro cosas que vigila, por orden de gravedad:

1. **El administrador recibe `None`**, no un número.
2. **Y la consulta no se emite siquiera.** Un `None` calculado a partir de
   un dato ya leído se filtra solo: basta que alguien añada un campo, una
   traza o un CSV más adelante. Lo que no se lee no se puede escapar.
3. **El revisor clínico sí recibe el número.** Es la mitad que se rompe en
   silencio: si el arreglo se pasa de celoso, bienestar pierde el dato con
   el que prioriza a quién atiende primero y nadie se entera, porque la
   pantalla sigue pintándose igual.
4. **El nombre completo NO se toca.** El administrador tiene que saber a
   quién administra; lo que no puede es ver el nombre *y* el recuento a la
   vez. Un arreglo que ocultara `display_name` rompería la gestión de
   cuentas sin proteger nada que no esté ya protegido.

Y lo que la ficha dice de la voz (DEF-03, 2026-10-17, `TestLaVoz`): lo lee de
`preferences.accessibility` igual que la app del estudiante. Antes deducía la
lectura en voz alta de `tts_voice`, que nunca se guarda, y no decía nada del
micrófono, así que la ficha decía «No» a quien sí tenía la voz. Y deja de
llevar `voice`: la voz es femenina por defecto y no se elige (decisión 24).

Montaje. Mismo criterio que el resto de las baterías de administración
—**sin base de datos**—: el servicio es el real y la sesión es un doble en
memoria. `FakeAsyncSession` de `tests/support.py` no basta aquí, y merece
explicación: `get_user_detail` lee siete tablas y ese doble decide qué
devolver mirando los UUID atados a la consulta, no la tabla. El
`select(Consent).where(Consent.user_id == …)` lleva atado el UUID del
estudiante, así que devolvería el propio `User` y el servicio reventaría al
leerle `.revoked_at`. `SesionDeFicha` añade lo único que falta: enrutar por
la tabla que la consulta lee de verdad.
"""

from __future__ import annotations

import re
import uuid
from datetime import UTC, datetime
from typing import Any

import pytest

from app.models.preference import Preference
from app.models.user import User
from app.schemas.admin import UserAdminDetail
from app.services.admin.users_service import AdminUsersService
from tests.support import FakeAsyncSession, FakeResult, make_user

ADMIN_ID = uuid.uuid4()
NOMBRE = "Juan Pérez"
CORREO = "juan.perez@academia.umb.edu.co"


def _tabla_leida(stmt: Any) -> str:
    """Nombre de la tabla del `FROM` de la consulta.

    Se lee del SQL compilado por lo mismo que `support.py` lee los
    parámetros compilados: es la forma corta de distinguir siete consultas
    sin interpretar el árbol de SQLAlchemy. Con un `JOIN` de por medio gana
    la primera tabla, que es la que el `count` cuenta.
    """
    encontrado = re.search(r"\bFROM\s+([a-z_]+)", str(stmt))
    return encontrado.group(1) if encontrado else ""


class Conteo:
    """Resultado de un `select(func.count(...))` y del par (count, max).

    `FakeResult` no sirve para esto: expone `scalar_one_or_none()` y
    `all()`, y las estadísticas de la ficha llaman a `scalar_one()` y a
    `one()`.
    """

    def __init__(self, *valores: Any) -> None:
        self._valores = valores

    def scalar_one(self) -> Any:
        return self._valores[0]

    def one(self) -> tuple:
        return self._valores


class SesionDeFicha(FakeAsyncSession):
    """`FakeAsyncSession` que además sabe DE QUÉ TABLA se está leyendo.

    Las tablas que esta batería no ejerce —consentimiento y preferencias—
    devuelven vacío a propósito: la ficha las trata como «sin datos», que
    es un camino válido del servicio y deja la prueba centrada en lo único
    que mide. Las preferencias, salvo que se le pase una (`TestLaVoz`).

    `tablas_leidas` guarda el rastro, y es lo que permite afirmar la regla
    fuerte: que para el administrador la consulta de `safety_events` no
    llega a emitirse.
    """

    def __init__(
        self, usuario: User, *, eventos_de_riesgo: int = 0, preferencia: Preference | None = None
    ) -> None:
        super().__init__([usuario])
        self.eventos_de_riesgo = eventos_de_riesgo
        self.preferencia = preferencia
        self.tablas_leidas: list[str] = []

    async def execute(self, stmt: Any) -> Any:
        tabla = _tabla_leida(stmt)
        self.tablas_leidas.append(tabla)

        if tabla == "safety_events":
            return Conteo(self.eventos_de_riesgo)
        if tabla in {"messages", "message_reports"}:
            return Conteo(0)
        if tabla == "sessions":
            # `_get_session_stats` hace `result.one()` → (count, max).
            return Conteo(0, None)
        if tabla == "preferences" and self.preferencia is not None:
            return FakeResult([self.preferencia])
        if tabla in {"consents", "consent_versions", "preferences"}:
            return FakeResult([])
        return await super().execute(stmt)


def _estudiante(rol: str = "student") -> User:
    u = make_user(rol, display_name=NOMBRE, email=CORREO)
    # `users.created_at` se llena con `server_default`, que no se aplica
    # fuera de un INSERT: sin esto el esquema de la ficha rechaza un campo
    # que en producción nunca falta.
    u.created_at = datetime(2026, 9, 1, tzinfo=UTC)
    return u


async def ficha(
    rol: str, *, eventos: int = 3, rol_de_la_cuenta: str = "student", preferencia: Preference | None = None
) -> tuple[UserAdminDetail, SesionDeFicha]:
    """La ficha tal y como la recibe quien consulta con ese rol."""
    estudiante = _estudiante(rol_de_la_cuenta)
    db = SesionDeFicha(estudiante, eventos_de_riesgo=eventos, preferencia=preferencia)
    service = AdminUsersService(db)

    detalle = await service.get_user_detail(
        user_id=estudiante.id,
        admin_id=ADMIN_ID,
        actor_role=rol,
    )

    assert detalle is not None, (
        "el estudiante existe en el doble de sesión: si la ficha vuelve "
        "vacía, la prueba está midiendo otra cosa"
    )
    return detalle, db


class TestElAdministradorTecnico:
    async def test_no_recibe_el_recuento_de_eventos_de_riesgo(self):
        detalle, _ = await ficha("admin")

        assert detalle.total_safety_events is None, (
            "el administrador recibió el recuento de crisis de una persona "
            "con nombre y apellido; es el vínculo que D-29 separa, y el "
            "nombre está dos paneles más arriba en la misma pantalla"
        )

    async def test_la_consulta_de_eventos_no_se_emite_siquiera(self):
        _, db = await ficha("admin")

        assert "safety_events" not in db.tablas_leidas, (
            "el dato se leyó y luego se descartó: mientras viva en una "
            "variable, cualquier campo, traza o exportación que alguien "
            "añada más adelante lo vuelve a publicar sin querer"
        )

    async def test_sigue_viendo_a_quien_administra(self):
        """El arreglo no puede pasarse de celoso.

        Sin `display_name` ni `email_masked` el administrador no puede
        gestionar cuentas, que es su trabajo. Lo que no puede es ver el
        nombre **y** el recuento de crisis a la vez.
        """
        detalle, _ = await ficha("admin")

        assert detalle.display_name == NOMBRE, (
            "se ocultó el nombre: eso rompe la gestión de cuentas sin "
            "proteger nada, porque el recuento ya no viaja"
        )
        assert detalle.email_masked == "j***@academia.umb.edu.co"
        assert detalle.email is None, (
            "el correo sin enmascarar sigue siendo solo del revisor "
            "clínico (D-04)"
        )


class TestElRevisorClinico:
    async def test_recibe_el_numero(self):
        detalle, _ = await ficha("clinical_reviewer", eventos=3)

        assert detalle.total_safety_events == 3, (
            "bienestar se quedó sin el dato con el que prioriza a quién "
            "atiende primero, y la pantalla no da ninguna señal de ello"
        )

    async def test_un_cero_suyo_si_significa_que_no_hay_ninguno(self):
        """Para el revisor, `0` es una medición; para el administrador,
        `None` es «no te lo puedo decir». Son dos afirmaciones distintas, y
        por eso el campo no se rellena con 0 para todo el mundo."""
        detalle, _ = await ficha("clinical_reviewer", eventos=0)

        assert detalle.total_safety_events == 0, (
            "un 0 medido se convirtió en «no te lo puedo decir»"
        )

    async def test_el_recuento_pasa_por_la_misma_puerta_que_el_correo(self):
        """Los dos campos cuelgan de una única condición (`reveals_identity`)
        y así tienen que seguir: si alguien la duplica, las dos mitades de la
        misma regla pueden separarse sin que nada se rompa a la vista."""
        detalle, _ = await ficha("clinical_reviewer", eventos=3)

        assert detalle.email == CORREO
        assert detalle.total_safety_events == 3


class TestCualquierOtroRol:
    async def test_un_rol_que_no_sea_el_clinico_no_recibe_el_recuento(self):
        """La condición es «solo el revisor clínico», no «todos menos el
        estudiante». Un rol nuevo, o uno vacío que llegue de un token raro,
        tiene que caer del lado que no ve el dato."""
        for rol in ("student", "", "auditor_externo"):
            detalle, _ = await ficha(rol)

            assert detalle.total_safety_events is None, (
                f"el rol «{rol}» recibió el recuento de eventos de riesgo"
            )


class TestLaBitacoraDeLaFicha:
    """Qué queda escrito cuando alguien abre una ficha (SEG-10).

    La cola de crisis ya registraba `view_student_identity` cada vez que
    entregaba identidades, pero la ficha escribía `view_user` para los dos
    roles, también cuando entregaba el correo al revisor. Filtrar la bitácora
    por la acción que D-29 designa no veía esas lecturas.
    """

    async def test_la_ficha_que_abre_el_revisor_se_registra_como_consulta_de_identidad(self):
        _, db = await ficha("clinical_reviewer")

        assert db.audit_actions == ["view_student_identity"], (
            f"el revisor recibió el correo y la bitácora dice {db.audit_actions}"
        )
        fila = db.audit_rows[0]
        assert fila.actor_role == "clinical_reviewer"
        assert fila.target_type == "user"
        assert fila.target_id == next(iter(db.users))
        # Para distinguirla de la lectura de la cola, que también es
        # `view_student_identity`.
        assert fila.detail == {"source": "user_detail"}

    async def test_la_ficha_que_abre_el_administrador_sigue_siendo_view_user(self):
        _, db = await ficha("admin")

        assert db.audit_actions == ["view_user"], (
            f"el administrador no recibe identidad y la bitácora dice {db.audit_actions}"
        )


class TestLasCuentasDelPersonal:
    """El revisor ve la identidad de ESTUDIANTES, no la del personal (tarea #46).

    La decisión de revelar miraba solo el rol de quien consulta: un revisor
    que pidiera la ficha de un administrador recibía su correo sin
    enmascarar, y con SEG-10 esa lectura habría quedado registrada como
    «identidad de estudiante» sobre una cuenta que no lo es.
    """

    async def test_el_revisor_no_recibe_el_correo_del_personal(self):
        for rol in ("admin", "clinical_reviewer"):
            detalle, db = await ficha("clinical_reviewer", rol_de_la_cuenta=rol)

            assert detalle.email is None, f"el revisor recibió el correo de una cuenta «{rol}»"
            assert detalle.total_safety_events is None
            assert "safety_events" not in db.tablas_leidas
            assert db.audit_actions == ["view_user"], (
                f"la ficha de una cuenta «{rol}» quedó como {db.audit_actions}"
            )

    async def test_la_de_un_estudiante_si(self):
        """La contraprueba: el arreglo no le quita al revisor lo que es suyo."""
        detalle, _ = await ficha("clinical_reviewer", rol_de_la_cuenta="student")

        assert detalle.email == CORREO


def _preferencia(accesibilidad: dict | None, *, tts_voice: str | None = None) -> Preference:
    return Preference(
        user_id=uuid.uuid4(),
        save_history=True,
        ui_language="es",
        tts_voice=tts_voice,
        accessibility=accesibilidad,
        checkin_enabled=True,
        preferred_chat_mode="chat",
    )


class TestLaVoz:
    """La ficha dice de la voz lo que la app del estudiante hace con ella (DEF-03).

    La app (`frontend/src/pages/Chat.tsx`) lee `preferences.accessibility`:
    `voice_enabled` es el interruptor general, encendido salvo que diga
    `false`; con él encendido el chat tiene el micrófono, y lee en voz alta
    solo si además `tts_enabled` es `true`. La ficha deducía la lectura de
    `tts_voice is not None` —y `tts_voice` nunca se guarda— y dejaba el
    micrófono en `None`: decía «No» a quien sí tenía la voz.
    """

    @pytest.mark.parametrize(
        ("accesibilidad", "lectura", "microfono"),
        [
            ({"voice_enabled": True, "tts_enabled": True}, True, True),
            ({"voice_enabled": True, "tts_enabled": False}, False, True),
            # El interruptor general apagado lo silencia todo, aunque la
            # lectura siga guardada como elegida (`preference_service.py`).
            ({"voice_enabled": False, "tts_enabled": True}, False, False),
            ({"voice_enabled": False, "tts_enabled": False}, False, False),
            # Sin la clave, el interruptor general está encendido.
            ({"tts_enabled": True}, True, True),
            ({"voice_enabled": True}, False, True),
            ({}, False, True),
            # Sin `accessibility`, la app lee `acc?.voice_enabled !== false`:
            # encendido. La ficha decía «Sin datos» (hallazgo 5 de la
            # revisión de código de la rama `repaso-del-panel`).
            (None, False, True),
        ],
        ids=[
            "voz-y-lectura",
            "voz-sin-lectura",
            "voz-apagada-con-lectura-guardada",
            "voz-apagada",
            "lectura-sin-interruptor-general",
            "voz-sin-clave-de-lectura",
            "nada-elegido",
            "sin-accesibilidad",
        ],
    )
    async def test_dice_lo_que_hace_la_app_del_estudiante(self, accesibilidad, lectura, microfono):
        detalle, _ = await ficha("admin", preferencia=_preferencia(accesibilidad))

        assert (detalle.tts_enabled, detalle.asr_enabled) == (lectura, microfono), (
            f"con accessibility={accesibilidad} la ficha dice (lectura en voz alta, micrófono) = "
            f"({detalle.tts_enabled}, {detalle.asr_enabled}) y la app del estudiante hace ({lectura}, {microfono})"
        )

    async def test_la_voz_elegida_no_decide_nada(self):
        # `tts_voice` con la lectura apagada, y sin `tts_voice` con ella encendida:
        # la ficha antigua decía justo lo contrario en los dos casos.
        con_voz, _ = await ficha(
            "admin",
            preferencia=_preferencia({"voice_enabled": True, "tts_enabled": False}, tts_voice="Paulina"),
        )
        sin_voz, _ = await ficha("admin", preferencia=_preferencia({"voice_enabled": True, "tts_enabled": True}))

        assert con_voz.tts_enabled is False, "la ficha deduce la lectura en voz alta de la voz elegida"
        assert sin_voz.tts_enabled is True, "la ficha deduce la lectura en voz alta de la voz elegida"

    async def test_sin_fila_de_preferencias_no_se_sabe(self):
        # Sin fila no hay nada que la app haya leído: quien nunca abrió la app.
        # Con fila y sin `accessibility`, en cambio, la app ya decide (el caso
        # «sin-accesibilidad» de arriba).
        sin_fila, _ = await ficha("admin")

        assert (sin_fila.tts_enabled, sin_fila.asr_enabled) == (None, None), (
            "sin fila de preferencias la ficha afirma algo que no sabe"
        )

    async def test_la_ficha_no_lleva_la_voz_elegida(self):
        # Decisión 24 del PO: voz femenina por defecto, sin selector.
        detalle, _ = await ficha("admin", preferencia=_preferencia({"voice_enabled": True}, tts_voice="Paulina"))

        assert "voice" not in UserAdminDetail.model_fields, "la ficha sigue declarando la voz elegida"
        assert "voice" not in detalle.model_dump()
        assert "Paulina" not in detalle.model_dump_json()
