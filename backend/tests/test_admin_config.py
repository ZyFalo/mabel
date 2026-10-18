"""Primera batería de `AdminConfigService` (`app/services/admin/config_service.py`).

Por qué este servicio y por qué ahora. Es el que gobierna dos cosas que en
producción tienen consecuencias fuera de la pantalla: **el texto del
consentimiento** que firman los estudiantes y **los teléfonos de crisis**
que ve quien abre el panel SOS. Hasta hoy no tenía ni una prueba, y las dos
veces que se descubrió un defecto ahí fue mirando la base de datos de
producción a mano:

- el 2026-09-14, la versión ACTIVA del consentimiento era `v2.0`, cuyo
  cuerpo entero decía «bla bl bla» —diez caracteres—, mientras el documento
  real de 1.678 caracteres estaba archivado. Seis personas lo habían
  firmado. De ahí salió `MIN_CONSENT_BODY_CHARS`.
- la tercera línea del panel SOS, la de la propia universidad, llevaba el
  marcador `POR_DEFINIR` desde la migración semilla: el botón «Llamar» se
  pintaba igual y no pasaba nada al pulsarlo.

Ninguno de los dos defectos lo habría cazado un test de humo. Los dos los
caza esta batería.

Cómo está montada, siguiendo la decisión de diseño de `conftest.py` y
`support.py` — **sin base de datos**. Los validadores son funciones libres
que no tocan la sesión, así que se llaman directamente. El ciclo de vida de
`consent_versions` sí habla con `AsyncSession`, pero a través de una
superficie diminuta que `FakeConsentSession` replica (su contrato está
escrito en su docstring, con el aviso de rigor: si el servicio cambia de
forma, el doble miente).

Nota sobre el entorno: importar `app.models.*` arrastra `app.core.config`,
que exige `DATABASE_URL` — el mismo `.env` de la raíz que ya necesitan
`uvicorn` y `alembic`. No se abre ninguna conexión y ninguna prueba toca
Postgres.
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime
from typing import Any

import pytest
from sqlalchemy import Update
from sqlalchemy.exc import IntegrityError

from app.core.config import settings
from app.models.consent_version import ConsentVersion
from app.models.system_config import SystemConfig
from app.services.admin.config_service import (
    MIN_CONSENT_BODY_CHARS,
    AdminConfigService,
    validate_safety_keywords,
    validate_sos_hotline_numbers,
)

# `_bound_uuids` se reutiliza a propósito en vez de duplicarlo: el `select`
# que emite este servicio tiene exactamente la misma forma que el de
# `AdminUsersService` (`select(X).where(X.id == v)`), así que el mismo
# lector de parámetros compilados vale para los dos. Si algún día divergen,
# lo honesto será que falle aquí y no que cada doble interprete su propio
# WHERE.
from tests.support import FakeResult, _bound_uuids

# ---------------------------------------------------------------------
# Cuerpos de consentimiento usados por las pruebas
# ---------------------------------------------------------------------

# Un cuerpo que sí es un consentimiento: nombra responsable, finalidad,
# derechos, retención y contacto. Supera los 500 caracteres sin rellenar.
CUERPO_REAL = (
    "Consentimiento informado para el uso de Mabel IA. Responsable del tratamiento: "
    "Universidad Manuela Beltrán, Bogotá. Finalidad: acompañamiento psicoeducativo y "
    "análisis agregado con fines de investigación académica, en el marco de un estudio "
    "cuasi-experimental aprobado por el comité de ética de la universidad. Derechos del "
    "titular: usted puede conocer, actualizar, rectificar y suprimir sus datos, así como "
    "revocar esta autorización en cualquier momento desde Ajustes, sin que ello afecte su "
    "acceso al acompañamiento. Retención: las conversaciones se conservan mientras su "
    "cuenta esté activa y se eliminan al eliminarla. Contacto del responsable: "
    "bienestar@umb.edu.co. Ley 1581 de 2012 y Resolución 8430 de 1993."
)

# El mismo documento tal y como está HOY en el borrador v3.0 de producción:
# largo de sobra, pero con tres huecos sin rellenar.
CUERPO_CON_MARCADORES = (
    "Consentimiento informado para el uso de Mabel IA. Responsable del tratamiento: "
    "Universidad Manuela Beltrán, Bogotá. Investigador principal: [NOMBRE DEL INVESTIGADOR]. "
    "Este estudio fue aprobado por el comité de ética mediante [ACTA N.º Y FECHA]. "
    "Finalidad: acompañamiento psicoeducativo y análisis agregado con fines de investigación "
    "académica. Derechos del titular: usted puede conocer, actualizar, rectificar y suprimir "
    "sus datos, así como revocar esta autorización en cualquier momento desde Ajustes. "
    "Retención: las conversaciones se conservan mientras su cuenta esté activa y se eliminan "
    "al eliminarla. Para preguntas sobre el estudio escriba a [CORREO DEL COMITÉ DE ÉTICA]. "
    "Ley 1581 de 2012 y Resolución 8430 de 1993."
)


def cuerpo_de(n: int) -> str:
    """Un cuerpo de exactamente `n` caracteres, para probar la frontera.

    El contenido da igual —el servicio solo mide `len(body.strip())`— pero
    se usa texto y no relleno aleatorio para que, si una prueba falla, lo
    que salga en el diff se pueda leer.
    """
    base = "Texto de consentimiento de prueba. "
    return (base * (n // len(base) + 1))[:n]


# ---------------------------------------------------------------------
# Dobles
# ---------------------------------------------------------------------


def make_consent_version(
    *,
    version: str = "v1.0",
    title: str = "Consentimiento informado",
    body: str | None = None,
    status: str = "draft",
    published_at: datetime | None = None,
    version_id: uuid.UUID | None = None,
) -> ConsentVersion:
    """Construir un `ConsentVersion` real (el modelo ORM) sin base de datos.

    Igual que `support.make_user`: se usa el modelo de verdad para que
    renombrar `consent_versions.status` rompa estas pruebas, que es justo
    lo que un stub paralelo taparía. Los `server_default` no se aplican
    fuera de un INSERT, así que `status` se pasa siempre explícito.
    """
    return ConsentVersion(
        id=version_id or uuid.uuid4(),
        version=version,
        title=title,
        body=CUERPO_REAL if body is None else body,
        status=status,
        published_at=published_at,
        created_at=datetime.now(UTC),
    )


class FakeConsentSession:
    """Doble de `AsyncSession` para el ciclo de vida de `consent_versions`.

    Contrato exacto que replica —si `AdminConfigService` cambia de forma,
    este doble miente y hay que actualizarlo—:

        execute(select(ConsentVersion).where(ConsentVersion.id == x))
            → `Result` con esa fila, o vacío si el id no existe.
        execute(update(ConsentVersion)
                .where(ConsentVersion.status == 'active')
                .values(status='archived'))
            → archiva en memoria las filas que estén en ese estado.
        add(row) / flush() / refresh(row) / delete(row) / rollback()

    El `UPDATE` no se interpreta a ojo: se leen sus parámetros compilados
    (`{'status': 'archived', 'status_1': 'active'}`) y se aplica lo que el
    servicio pidió de verdad. Si algún día emite otro WHERE, los nombres de
    los parámetros cambian y esto falla a gritos en vez de no archivar nada
    en silencio, que es el modo de mentir que más caro saldría aquí.

    El borrado se aplica en el `flush`, no en el `delete`, porque eso es lo
    que hace la sesión real: es lo que permite que `rollback()` devuelva la
    fila a su sitio y que la rama `HAS_REFERENCES` se pueda comprobar de
    verdad.

    `flush_error` inyecta una excepción en el siguiente `flush()` — la
    única forma de recorrer esa rama sin una base de datos con la FK
    RESTRICT puesta.
    """

    def __init__(
        self,
        rows: list[ConsentVersion] | None = None,
        flush_error: Exception | None = None,
    ) -> None:
        self.rows: dict[uuid.UUID, ConsentVersion] = {r.id: r for r in (rows or [])}
        self.added: list[Any] = []
        self.deleted: list[Any] = []
        self.flush_error = flush_error
        self.flush_count = 0
        self.rollback_count = 0
        self._pending_delete: list[Any] = []

    async def execute(self, stmt: Any) -> FakeResult:
        if isinstance(stmt, Update):
            params = stmt.compile().params
            nuevo = params.get("status")
            objetivo = params.get("status_1")
            if nuevo is None or objetivo is None:
                raise AssertionError(
                    f"UPDATE con una forma que este doble no sabe replicar: {params!r}. "
                    "El servicio cambió de sentencia; actualiza el doble antes de "
                    "confiar en lo que digan estas pruebas."
                )
            for row in self.rows.values():
                if row.status == objetivo:
                    row.status = nuevo
            return FakeResult([])
        wanted = _bound_uuids(stmt)
        if not wanted:
            return FakeResult(list(self.rows.values()))
        return FakeResult([self.rows[uid] for uid in wanted if uid in self.rows])

    def add(self, obj: Any) -> None:
        self.added.append(obj)
        # El INSERT real asigna el PK (`gen_random_uuid()`); el servicio
        # hace `refresh` justo después y espera encontrarlo.
        if getattr(obj, "id", None) is None:
            obj.id = uuid.uuid4()
        self.rows[obj.id] = obj

    async def flush(self) -> None:
        self.flush_count += 1
        if self.flush_error is not None:
            error = self.flush_error
            self.flush_error = None
            raise error
        for obj in self._pending_delete:
            self.rows.pop(obj.id, None)
        self._pending_delete.clear()

    async def refresh(self, obj: Any) -> None:
        # La sesión real relee la fila; aquí el objeto ya es el que la
        # prueba tiene en la mano.
        return None

    async def delete(self, obj: Any) -> None:
        self.deleted.append(obj)
        self._pending_delete.append(obj)

    async def rollback(self) -> None:
        self.rollback_count += 1
        self._pending_delete.clear()

    # ----- ayudas para afirmar sobre el estado ---------------------------

    @property
    def activas(self) -> list[ConsentVersion]:
        return [r for r in self.rows.values() if r.status == "active"]


def make_service(rows: list[ConsentVersion] | None = None, flush_error: Exception | None = None):
    """El `AdminConfigService` real cableado al doble.

    Devuelve `(service, session)` porque casi todas las pruebas necesitan
    afirmar sobre el estado en que quedó la tabla, no solo sobre lo que
    devolvió el método.
    """
    session = FakeConsentSession(rows=rows, flush_error=flush_error)
    return AdminConfigService(session), session


def integrity_error() -> IntegrityError:
    """El error que levanta Postgres cuando la FK RESTRICT bloquea el DELETE."""
    return IntegrityError("DELETE FROM consent_versions", {}, Exception("FK RESTRICT"))


# ---------------------------------------------------------------------
# Validadores puros
# ---------------------------------------------------------------------


def validar_numero(number: str) -> None:
    """Pasa un solo teléfono por el validador, con nombre válido."""
    validate_sos_hotline_numbers([{"name": "Línea de prueba", "number": number}])


class TestTelefonosDeCrisis:
    """`_PHONE_RE` es lo único que separa el panel SOS de un botón muerto.

    Lo que se valida aquí se pinta en una pantalla que alguien abre en el
    peor momento de su día. Un número que no se puede marcar es peor que un
    número menos.
    """

    @pytest.mark.parametrize(
        "numero",
        [
            "0000000",  # 7 dígitos, el mínimo
            "3001234567",  # celular colombiano
            "018000918080",  # 12 dígitos, el máximo — línea gratuita nacional del ICBF
        ],
    )
    def test_acepta_de_siete_a_doce_digitos(self, numero):
        validar_numero(numero)

    def test_rechaza_el_marcador_de_posicion(self):
        """`POR_DEFINIR` es el caso real: estuvo en producción desde la semilla.

        La línea de la propia universidad —la más cercana para el
        estudiante— se pintaba con botón «Llamar» y `tel:` vacío.
        """
        with pytest.raises(ValueError, match="INVALID_VALUE"):
            validar_numero("POR_DEFINIR")

    def test_rechaza_cadena_vacia(self):
        with pytest.raises(ValueError, match="INVALID_VALUE"):
            validar_numero("")

    def test_rechaza_el_formato_internacional_con_espacios(self):
        """`+57 300…` se lee bien pero no casa: el validador quiere dígitos
        pelados. Se fija para que quede claro que es la regla, no un olvido."""
        with pytest.raises(ValueError, match="INVALID_VALUE"):
            validar_numero("+57 300 123 4567")

    def test_rechaza_un_espacio_al_final(self):
        """El error de dedo que más fácil se cuela al pegar desde un correo."""
        with pytest.raises(ValueError, match="INVALID_VALUE"):
            validar_numero("018000918080 ")

    @pytest.mark.parametrize(
        "numero",
        ["123", "106", "141", "155", "018000918080", "3117668666"],
    )
    def test_acepta_las_lineas_que_mabel_nombra(self, numero):
        """El panel tiene que poder contener lo que el modelo dice en voz alta.

        `app/services/llm/prompts.py:53-55` le dice a Mabel que derive a la
        «Línea 123, Línea 106, Línea 155». Mientras `_PHONE_RE` exigió 7-12
        dígitos, ninguna de las tres se podía guardar en
        `sos_hotline_numbers`: el estudiante al que Mabel le decía «llama a
        la 123» abría el panel SOS y no la encontraba.
        """
        try:
            validar_numero(numero)
        except ValueError as exc:
            pytest.fail(
                f"El panel de administración no puede guardar la línea {numero}, que es una "
                "de las que Mabel nombra en `prompts.py:53-55`. El estudiante al que Mabel "
                f"le dice «llama a la {numero}» abre el panel SOS y esa línea no está. "
                f"({exc})"
            )

    @pytest.mark.parametrize("numero", ["1234", "12345", "123456"])
    def test_sigue_rechazando_el_hueco_de_cuatro_a_seis_digitos(self, numero):
        """En Colombia no hay números de esa longitud: ahí solo caen erratas.

        Un dígito de más al teclear «123», uno de menos al pegar un fijo. Es
        el tramo donde un número mal escrito se vería plausible, así que es
        justo donde conviene no ceder.
        """
        with pytest.raises(ValueError, match="INVALID_VALUE"):
            validar_numero(numero)


class TestSueloDeSafetyKeywords:
    """El vocabulario de riesgo es 100% editable por el admin; esto es el suelo.

    Sin ninguna entrada `critical=true`, `_analyze` no puede producir
    severidad 5 y el panel SOS automático no se abre nunca ante ideación.
    Un misclick (borrar todo + Guardar) sería una regresión de seguridad
    silenciosa en un producto de salud mental.
    """

    def test_una_lista_vacia_es_invalida(self):
        with pytest.raises(ValueError, match="INVALID_VALUE"):
            validate_safety_keywords([])

    def test_una_lista_sin_ninguna_critica_es_invalida(self):
        with pytest.raises(ValueError, match="INVALID_VALUE"):
            validate_safety_keywords(
                [
                    {"keyword": "triste", "critical": False},
                    {"keyword": "agobiado", "critical": False},
                ]
            )

    def test_con_una_sola_critica_ya_es_valida(self):
        """La frontera por el otro lado: el admin puede curar la lista todo
        lo que quiera mientras quede una crítica."""
        validate_safety_keywords(
            [
                {"keyword": "triste", "critical": False},
                {"keyword": "suicidio", "critical": True},
            ]
        )


# ---------------------------------------------------------------------
# Ciclo de vida del consentimiento
# ---------------------------------------------------------------------


class TestPublicarConsentimiento:
    """Publicar es el acto que convierte un borrador en el instrumento legal."""

    async def test_un_cuerpo_de_diez_caracteres_no_se_publica(self):
        """El defecto exacto que se encontró en producción: «bla bl bla»."""
        borrador = make_consent_version(version="v2.0", body="bla bl bla", status="draft")
        service, _ = make_service([borrador])

        with pytest.raises(ValueError) as exc:
            await service.publish_consent_version(borrador.id)

        assert str(exc.value) == "BODY_TOO_SHORT"

    async def test_un_cuerpo_corto_no_archiva_la_version_vigente(self):
        """Que el rechazo no deje el sistema a medias.

        Si el guardia saltara DESPUÉS del `UPDATE ... SET status='archived'`,
        el intento fallido dejaría a los estudiantes sin ninguna versión
        activa que aceptar. Se comprueba el estado, no solo la excepción.
        """
        vigente = make_consent_version(version="v1.0", status="active", published_at=datetime.now(UTC))
        borrador = make_consent_version(version="v2.0", body="bla bl bla", status="draft")
        service, session = make_service([vigente, borrador])

        with pytest.raises(ValueError, match="BODY_TOO_SHORT"):
            await service.publish_consent_version(borrador.id)

        assert vigente.status == "active", "El intento fallido archivó la versión vigente"
        assert session.activas == [vigente]

    @pytest.mark.parametrize(
        "longitud, se_publica",
        [
            (MIN_CONSENT_BODY_CHARS - 1, False),
            (MIN_CONSENT_BODY_CHARS, True),
        ],
    )
    async def test_la_frontera_es_exactamente_el_minimo(self, longitud, se_publica):
        borrador = make_consent_version(body=cuerpo_de(longitud), status="draft")
        service, _ = make_service([borrador])

        if se_publica:
            fila = await service.publish_consent_version(borrador.id)
            assert fila.status == "active"
        else:
            with pytest.raises(ValueError, match="BODY_TOO_SHORT"):
                await service.publish_consent_version(borrador.id)

    async def test_publicar_archiva_la_anterior_y_deja_una_sola_activa(self):
        """La invariante del ciclo: nunca dos consentimientos vigentes a la vez.

        `GET /consent-versions/active` hace `scalar_one_or_none`; dos filas
        activas no son un detalle estético, son un 500 en la pantalla de
        consentimiento de todo el que entre.
        """
        vigente = make_consent_version(version="v1.0", status="active", published_at=datetime.now(UTC))
        nueva = make_consent_version(version="v2.0", status="draft")
        service, session = make_service([vigente, nueva])

        fila = await service.publish_consent_version(nueva.id)

        assert vigente.status == "archived"
        assert fila.status == "active"
        assert session.activas == [nueva], "Quedó más de una versión activa"

    async def test_publicar_sella_la_fecha(self):
        """`published_at` es lo que un auditor lee para saber desde cuándo
        rige un texto. Sin sellar, el rastro legal no dice nada."""
        borrador = make_consent_version(status="draft")
        service, _ = make_service([borrador])

        antes = datetime.now(UTC)
        fila = await service.publish_consent_version(borrador.id)

        assert fila.published_at is not None
        assert fila.published_at >= antes
        assert fila.published_at.tzinfo is not None, "TIMESTAMPTZ: la fecha tiene que llevar zona"

    async def test_publicar_una_version_ya_activa_es_un_error_estructurado(self):
        """`ALREADY_ACTIVE` lo mapea el router a un 409. El texto del
        `ValueError` ES el contrato con la capa HTTP: si cambia, el admin
        recibe un 500 en vez de un mensaje."""
        vigente = make_consent_version(status="active", published_at=datetime.now(UTC))
        service, _ = make_service([vigente])

        with pytest.raises(ValueError) as exc:
            await service.publish_consent_version(vigente.id)

        assert str(exc.value) == "ALREADY_ACTIVE"

    async def test_publicar_un_id_inexistente_es_un_error_estructurado(self):
        service, _ = make_service([])

        with pytest.raises(ValueError) as exc:
            await service.publish_consent_version(uuid.uuid4())

        assert str(exc.value) == "VERSION_NOT_FOUND"


class TestMarcadoresSinRellenar:
    """El defecto que `MIN_CONSENT_BODY_CHARS` no puede ver.

    Un consentimiento con huecos es largo —el borrador v3.0 de producción
    pasa de 900 caracteres— así que el suelo de 500 lo deja pasar entero. Y
    un texto que dice «Responsable: [NOMBRE DEL INVESTIGADOR]» no nombra al
    responsable del tratamiento, que es exactamente lo que la Ley 1581/2012
    exige que nombre.
    """

    async def test_no_se_publica_un_texto_con_marcadores(self):
        borrador = make_consent_version(version="v3.0", body=CUERPO_CON_MARCADORES, status="draft")
        service, _ = make_service([borrador])

        try:
            await service.publish_consent_version(borrador.id)
        except ValueError as exc:
            assert str(exc).startswith("HAS_PLACEHOLDERS"), f"Se esperaba HAS_PLACEHOLDERS y llegó {str(exc)!r}"
        else:
            pytest.fail(
                "Se publicó como consentimiento vigente un texto que todavía dice "
                "[NOMBRE DEL INVESTIGADOR]. Mide más de 900 caracteres, así que el "
                "mínimo de longitud no lo detiene: sin la guarda de marcadores, este "
                "documento llega a producción con los huecos puestos."
            )

    async def test_el_error_nombra_los_marcadores_que_faltan(self):
        """El admin tiene que saber CUÁLES faltan sin releer mil caracteres."""
        borrador = make_consent_version(body=CUERPO_CON_MARCADORES, status="draft")
        service, _ = make_service([borrador])

        with pytest.raises(ValueError) as exc:
            await service.publish_consent_version(borrador.id)

        mensaje = str(exc.value)
        assert "[NOMBRE DEL INVESTIGADOR]" in mensaje
        assert "[ACTA N.º Y FECHA]" in mensaje
        assert "[CORREO DEL COMITÉ DE ÉTICA]" in mensaje

    async def test_un_texto_con_marcadores_no_toca_la_version_vigente(self):
        """Misma regla que con el cuerpo corto: el rechazo no deja a los
        estudiantes sin ninguna versión activa que aceptar."""
        vigente = make_consent_version(version="v2.0", status="active", published_at=datetime.now(UTC))
        borrador = make_consent_version(version="v3.0", body=CUERPO_CON_MARCADORES, status="draft")
        service, session = make_service([vigente, borrador])

        with pytest.raises(ValueError, match="HAS_PLACEHOLDERS"):
            await service.publish_consent_version(borrador.id)

        assert vigente.status == "active"
        assert session.activas == [vigente]

    async def test_el_mismo_texto_con_los_huecos_rellenos_si_se_publica(self):
        """La otra mitad de la guarda: lo que bloquea son los huecos, no el
        documento. Se parte del MISMO texto y solo se rellenan los tres."""
        completo = (
            CUERPO_CON_MARCADORES.replace("[NOMBRE DEL INVESTIGADOR]", "William Peña")
            .replace("[ACTA N.º Y FECHA]", "acta 014 del 3 de marzo de 2026")
            .replace("[CORREO DEL COMITÉ DE ÉTICA]", "comite.etica@umb.edu.co")
        )
        borrador = make_consent_version(version="v3.0", body=completo, status="draft")
        service, session = make_service([borrador])

        fila = await service.publish_consent_version(borrador.id)

        assert fila.status == "active"
        assert session.activas == [borrador]

    @pytest.mark.parametrize(
        "fragmento",
        [
            "Se conserva la redacción original [sic] del documento aprobado.",
            "Según la norma citada [1], el titular puede revocar la autorización.",
            "El tratamiento se rige por la Ley 1581 de 2012 [Decreto 1377 de 2013].",
        ],
    )
    async def test_los_corchetes_legitimos_no_bloquean(self, fragmento):
        """Por qué el patrón exige mayúsculas y cuatro caracteres.

        «[sic]» y «[1]» aparecen en documentos legales de verdad. Una guarda
        que los confundiera con huecos sería una guarda que el admin
        aprendería a rodear, y entonces no guarda nada.
        """
        borrador = make_consent_version(body=CUERPO_REAL + " " + fragmento, status="draft")
        service, _ = make_service([borrador])

        fila = await service.publish_consent_version(borrador.id)

        assert fila.status == "active"


class TestBorradores:
    """Un borrador es donde se trabaja; una versión publicada es rastro legal."""

    @pytest.mark.parametrize("estado", ["active", "archived"])
    async def test_no_se_puede_borrar_lo_que_ya_se_publico(self, estado):
        """Activa porque los usuarios están atados a ella; archivada porque
        un auditor necesita saber qué texto regía en el pasado."""
        fila = make_consent_version(status=estado)
        service, session = make_service([fila])

        with pytest.raises(ValueError) as exc:
            await service.delete_consent_version_draft(fila.id)

        assert str(exc.value) == "NOT_DRAFT"
        assert session.deleted == [], "Se intentó borrar una versión publicada"

    async def test_borrar_un_id_inexistente_es_un_error_estructurado(self):
        service, _ = make_service([])

        with pytest.raises(ValueError) as exc:
            await service.delete_consent_version_draft(uuid.uuid4())

        assert str(exc.value) == "VERSION_NOT_FOUND"

    async def test_un_borrador_si_se_borra_y_devuelve_una_instantanea(self):
        """La instantánea existe para poder auditar `version` y `title`
        DESPUÉS de que la fila ya no esté."""
        borrador = make_consent_version(version="v9.9", title="Borrador abandonado", status="draft")
        service, session = make_service([borrador])

        snapshot = await service.delete_consent_version_draft(borrador.id)

        assert snapshot.version == "v9.9"
        assert snapshot.title == "Borrador abandonado"
        assert borrador.id not in session.rows

    async def test_una_referencia_desde_consents_bloquea_el_borrado(self):
        """La carrera: otro admin publicó el borrador y alguien lo aceptó
        entre nuestro SELECT y nuestro DELETE. La FK es ON DELETE RESTRICT,
        así que Postgres rechaza; el servicio lo traduce a un error que el
        router mapea a 409.

        Importa que haga `rollback`: sin él, la transacción queda envenenada
        y el INSERT del audit_log que viene después también falla — una
        acción de admin sin rastro (riesgo Ley 1581).
        """
        borrador = make_consent_version(status="draft")
        service, session = make_service([borrador], flush_error=integrity_error())

        with pytest.raises(ValueError) as exc:
            await service.delete_consent_version_draft(borrador.id)

        assert str(exc.value) == "HAS_REFERENCES"
        assert session.rollback_count == 1
        assert borrador.id in session.rows, "El rollback tenía que devolver la fila a su sitio"

    async def test_crear_un_borrador_de_diez_caracteres_pasa_hoy(self):
        """Y está bien que pase. Se fija tal cual, a propósito.

        El suelo de 500 caracteres es del acto de PUBLICAR, no del de
        guardar. `ConsentVersionCreate.body` solo exige 10 caracteres
        (`app/schemas/admin.py`) porque el borrador es el sitio donde se
        redacta: subirle el suelo impediría guardar un documento a medio
        escribir y empujaría a redactarlo fuera de la herramienta, que es
        exactamente cómo se llega a pegar un texto sin revisar.

        Si algún día esta prueba falla, la pregunta no es «¿cómo la
        arreglo?» sino «¿de verdad queremos que un borrador tenga mínimo?».
        """
        service, session = make_service([])

        fila = await service.create_consent_version(version="v3.0", title="En progreso", body="bla bl bla")

        assert fila.status == "draft"
        assert fila.body == "bla bl bla"
        assert session.added == [fila]


# ---------------------------------------------------------------------
# El modelo que informa el panel (T-1 / R2-4)
# ---------------------------------------------------------------------


class BaseConSystemConfig:
    """Lo que `AdminConfigService` lee al informar del modelo: `system_config`.

    El proveedor activo lo decide `system_config.llm_provider_active`, igual
    que en el chat; `LLM_PROVIDER` del entorno es solo el respaldo.
    """

    def __init__(self, filas: list[SystemConfig]) -> None:
        self.filas = filas

    async def execute(self, stmt: Any) -> FakeResult:
        return FakeResult(self.filas)


class TestElModeloDelProveedorActivo:
    """Hasta el 2026-09-26 el panel deducía el modelo de `LLM_PROVIDER` del
    entorno, mientras el chat elige el motor por `system_config`. Con la base
    en `gemini` y el entorno en `openai_compat` —lo que había en producción
    antes del 21 de septiembre—, el panel decía `LLM_MODEL` mientras respondía
    Gemini: el mismo defecto que T-1, por otra vía."""

    @pytest.fixture(autouse=True)
    def base_y_entorno_discrepan(self, monkeypatch):
        monkeypatch.setattr(settings, "LLM_PROVIDER", "openai_compat")
        monkeypatch.setattr(settings, "LLM_MODEL", "mabel-gemma4-e4b-Q4_K_M")
        monkeypatch.setattr(settings, "GEMINI_MODEL", "gemini-2.5-flash")

    def servicio(self) -> AdminConfigService:
        return AdminConfigService(BaseConSystemConfig([SystemConfig(key="llm_provider_active", value="gemini")]))

    async def test_el_panel_informa_del_modelo_del_adaptador_activo(self):
        info = await self.servicio().get_llm_info()

        assert info["model"] == "gemini-2.5-flash", (
            f"el panel dice {info['model']!r} con Gemini activo en `system_config`: está leyendo "
            "el entorno, no el adaptador que responde"
        )

    async def test_la_prueba_de_conexion_informa_del_modelo_del_adaptador_activo(self, monkeypatch):
        from app.services.llm.gemini_adapter import GeminiAdapter

        async def responde(self, messages, system_prompt, config=None, usage_sink=None):
            yield "pong"

        # Sin red: la clase real, con la llamada al SDK sustituida.
        monkeypatch.setattr(GeminiAdapter, "generate_stream", responde)
        servicio = self.servicio()
        persistido: list[dict] = []

        async def guardar(payload: dict) -> None:
            persistido.append(payload)

        monkeypatch.setattr(servicio, "_persist_last_test", guardar)

        resultado = await servicio.ping_active_llm()

        assert resultado["ok"] is True, f"la prueba de conexión no llegó al adaptador: {resultado!r}"
        assert resultado["model"] == "gemini-2.5-flash", (
            f"la prueba de conexión se atribuye a {resultado['model']!r} con Gemini activo en `system_config`"
        )
        assert persistido and persistido[0]["model"] == "gemini-2.5-flash", (
            "la última prueba guardada para el panel se atribuye a otro modelo"
        )
