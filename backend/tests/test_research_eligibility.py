"""Batería de elegibilidad para el estudio — `app/repositories/research_eligibility_repository.py`.

Qué protege. Al aceptar el consentimiento el estudiante elige entre dos
alcances: `solo_uso` (mis datos solo operan el sistema) y `uso_mejora_anon`
(además pueden alimentar la investigación de la tesis, anonimizados).
`ResearchEligibilityRepository.eligible_user_ids` es el ÚNICO sitio donde esa elección se
convierte en una regla ejecutable; todas las métricas, el dashboard y las
exportaciones CSV del panel filtran por lo que devuelve. Si se equivoca, un
estudiante que dijo «no» acaba dentro de la tesis — que es exactamente lo
que prohíbe el principio de finalidad de la Ley 1581/2012.

La regla tiene tres partes y las tres se prueban:

1. Solo cuenta el consentimiento **más reciente** no revocado de cada
   persona (por eso hay un `ROW_NUMBER()` particionado), y con dos
   empatados, el de `id` mayor: la regla de `LATEST_CONSENT_ORDER`.
2. Ese consentimiento debe tener alcance `uso_mejora_anon`.
3. El rol debe ser `student` — el personal no es cohorte de estudio.

**Cómo se prueba sin Postgres.** La función no tiene lógica en Python: es
una sentencia SQLAlchemy y un `execute`. Probarla con dobles solo diría que
se llamó a `execute`, que no es la regla. Así que se hacen dos cosas:

- **Estructura**: se captura la sentencia real y se compila, afirmando
  sobre el SQL que de verdad se emite. Detecta, por ejemplo, que alguien
  vuelva a `role != 'admin'` (el filtro que la migración 014 dejó obsoleto
  y por el que un estudiante promovido a revisor se habría colado en las
  agregaciones).
- **Semántica**: esa MISMA sentencia compilada se ejecuta contra un SQLite
  en memoria (`sqlite3` de la biblioteca estándar; las funciones de ventana
  existen desde SQLite 3.25) con filas preparadas. Se comprueba el
  resultado fila a fila: el que bajó de alcance, el que tiene varios
  consentimientos históricos, el personal.

**Lo que esto NO es.** SQLite no es PostgreSQL: aquí los UUID son texto,
`accepted_at` es una cadena ISO y no hay tipos con zona horaria. Se valida
la LÓGICA de la consulta, no su comportamiento en producción. Un test de
integración de verdad —con Postgres, los tipos reales y las restricciones
de la tabla— sigue pendiente y no se monta desde aquí.
"""

from __future__ import annotations

import re
import sqlite3

import pytest
from sqlalchemy.dialects import postgresql
from sqlalchemy.dialects import sqlite as sqlite_dialect

from app.models.consent import Consent
from app.models.user import User
from app.repositories.research_eligibility_repository import RESEARCH_SCOPE, ResearchEligibilityRepository
from tests.support import CapturingSession


async def _sentencia_real():
    """Capturar el `select` que emite la función, sin base de datos."""
    sesion = CapturingSession(rows=[])
    await ResearchEligibilityRepository(sesion).eligible_user_ids()
    assert sesion.statement is not None, "la función dejó de emitir una consulta"
    return sesion.statement


def _sql(sentencia, dialecto) -> str:
    return str(sentencia.compile(dialect=dialecto, compile_kwargs={"literal_binds": True}))


def _normalizado(sql: str) -> str:
    return " ".join(sql.split())


# ---------------------------------------------------------------------------
# 1. Estructura de la consulta
# ---------------------------------------------------------------------------


class TestEstructuraDeLaConsulta:
    async def test_solo_mira_el_consentimiento_mas_reciente_de_cada_persona(self):
        sql = _normalizado(_sql(await _sentencia_real(), postgresql.dialect()))

        # Con el desempate de «el último consentimiento» (`LATEST_CONSENT_ORDER`, tercera revisión).
        assert (
            "row_number() OVER (PARTITION BY consents.user_id ORDER BY consents.accepted_at DESC, consents.id DESC)"
            in sql
        )
        assert "rn = 1" in sql

    async def test_descarta_los_consentimientos_revocados(self):
        sql = _normalizado(_sql(await _sentencia_real(), postgresql.dialect()))

        assert "consents.revoked_at IS NULL" in sql

    async def test_exige_el_alcance_de_investigacion(self):
        sql = _normalizado(_sql(await _sentencia_real(), postgresql.dialect()))

        assert f"scope = '{RESEARCH_SCOPE}'" in sql
        assert RESEARCH_SCOPE == "uso_mejora_anon"

    async def test_exige_el_rol_estudiante_y_no_una_exclusion_de_administradores(self):
        """El filtro fue `role != 'admin'` y era correcto solo mientras
        `admin` era el único rol no estudiante. La migración 014 rompió esa
        premisa: una cuenta de estudiante promovida a `clinical_reviewer`
        conserva sus consentimientos, ya no es `'admin'` y habría entrado en
        las agregaciones de la tesis como si fuera participante.

        Afirmar la inclusión (`role = 'student'`) y no la exclusión es lo
        que hace que esto no se pueda volver a quedar obsoleto: cada rol
        nuevo queda fuera por defecto."""
        sql = _normalizado(_sql(await _sentencia_real(), postgresql.dialect()))

        assert "users.role = 'student'" in sql
        assert "role != " not in sql
        assert "role <> " not in sql

    async def test_devuelve_solo_el_identificador_y_nada_mas(self):
        """La consulta alimenta un `IN (...)`: si empezara a arrastrar
        correos o nombres, estaría sacando identidad de la tabla de
        consentimientos hacia superficies de métricas."""
        sql = _normalizado(_sql(await _sentencia_real(), postgresql.dialect()))

        assert sql.startswith("SELECT anon_1.user_id FROM")
        assert "email" not in sql
        assert "display_name" not in sql

    async def test_el_alcance_que_exige_existe_en_el_check_de_la_tabla(self):
        """Guarda contra el error silencioso: una errata en `RESEARCH_SCOPE`
        no rompería nada, solo dejaría a TODO el mundo fuera del estudio y
        el panel enseñaría ceros sin explicación."""
        check = next(c for c in Consent.__table__.constraints if getattr(c, "name", None) == "chk_consents_scope")
        alcances = set(re.findall(r"'([a-z_]+)'", str(check.sqltext)))

        assert RESEARCH_SCOPE in alcances
        assert alcances == {"solo_uso", "uso_mejora_anon"}


# ---------------------------------------------------------------------------
# 2. Semántica: la consulta real contra un motor SQL real (SQLite)
# ---------------------------------------------------------------------------


def _crear_tablas(con: sqlite3.Connection) -> None:
    """Réplica de `users` y `consents` con todas sus columnas como TEXT.

    Las columnas se derivan de los modelos, no se escriben a mano: si
    mañana la consulta empieza a referenciar una columna nueva, la tabla ya
    la tiene y el test sigue siendo válido en vez de fallar por una razón
    que no es la que se está probando.
    """
    for modelo in (User, Consent):
        columnas = ", ".join(f'"{c.name}" TEXT' for c in modelo.__table__.columns)
        con.execute(f'CREATE TABLE "{modelo.__tablename__}" ({columnas})')


def _insertar(con: sqlite3.Connection, tabla: str, filas: list[dict]) -> None:
    for fila in filas:
        campos = ", ".join(f'"{k}"' for k in fila)
        marcas = ", ".join("?" for _ in fila)
        con.execute(f'INSERT INTO "{tabla}" ({campos}) VALUES ({marcas})', list(fila.values()))


@pytest.fixture
async def elegibles():
    """Devuelve `ejecutar(usuarios, consentimientos) -> set[str]`.

    Ejecuta la sentencia REAL de producción compilada para SQLite. No es un
    reimplementación de la regla en Python: si la consulta cambia, cambia lo
    que se ejecuta aquí.
    """
    sentencia = await _sentencia_real()
    sql = _sql(sentencia, sqlite_dialect.dialect())

    def ejecutar(usuarios: list[dict], consentimientos: list[dict]) -> set[str]:
        con = sqlite3.connect(":memory:")
        try:
            _crear_tablas(con)
            _insertar(con, "users", usuarios)
            _insertar(con, "consents", consentimientos)
            try:
                return {fila[0] for fila in con.execute(sql).fetchall()}
            except sqlite3.OperationalError as error:  # pragma: no cover - diagnóstico
                raise AssertionError(
                    "la consulta de elegibilidad ya no encaja con el esquema replicado en SQLite "
                    f"({error}). Revisa `_crear_tablas` antes de dar por bueno este fallo.\nSQL:\n{sql}"
                ) from error
        finally:
            con.close()

    return ejecutar


def _usuario(uid: str, rol: str = "student") -> dict:
    return {"id": uid, "role": rol, "email": f"{uid}@academia.umb.edu.co"}


def _consentimiento(
    uid: str, alcance: str, aceptado: str, revocado: str | None = None, *, consentimiento_id: str | None = None
) -> dict:
    fila = {"user_id": uid, "scope": alcance, "accepted_at": aceptado, "revoked_at": revocado}
    return fila if consentimiento_id is None else {"id": consentimiento_id, **fila}


class TestSemanticaDeLaRegla:
    async def test_quien_acepto_el_alcance_de_investigacion_es_elegible(self, elegibles):
        resultado = elegibles(
            [_usuario("u1")],
            [_consentimiento("u1", "uso_mejora_anon", "2026-01-10T09:00:00+00:00")],
        )

        assert resultado == {"u1"}

    async def test_quien_eligio_solo_uso_no_es_elegible(self, elegibles):
        resultado = elegibles(
            [_usuario("u1")],
            [_consentimiento("u1", "solo_uso", "2026-01-10T09:00:00+00:00")],
        )

        assert resultado == set()

    async def test_quien_bajo_de_investigacion_a_solo_uso_deja_de_ser_elegible(self, elegibles):
        """EL caso que justifica la función de ventana. Sin `rn = 1`, la
        fila vieja con `uso_mejora_anon` seguiría casando y la persona se
        quedaría dentro del estudio después de haber dicho que no."""
        resultado = elegibles(
            [_usuario("u1")],
            [
                _consentimiento("u1", "uso_mejora_anon", "2026-01-10T09:00:00+00:00"),
                _consentimiento("u1", "solo_uso", "2026-03-02T11:30:00+00:00"),
            ],
        )

        assert resultado == set()

    async def test_quien_subio_de_solo_uso_a_investigacion_pasa_a_ser_elegible(self, elegibles):
        """El sentido contrario también tiene que funcionar: la decisión más
        reciente manda, sea cual sea."""
        resultado = elegibles(
            [_usuario("u1")],
            [
                _consentimiento("u1", "solo_uso", "2026-01-10T09:00:00+00:00"),
                _consentimiento("u1", "uso_mejora_anon", "2026-03-02T11:30:00+00:00"),
            ],
        )

        assert resultado == {"u1"}

    async def test_varios_consentimientos_historicos_cuentan_una_sola_vez(self, elegibles):
        """Reaceptar el documento en cada versión publicada deja varias
        filas no revocadas. La persona tiene que salir UNA vez: si saliera
        repetida, cada media y cada porcentaje del panel la contaría de más.
        """
        resultado = elegibles(
            [_usuario("u1")],
            [
                _consentimiento("u1", "uso_mejora_anon", "2026-01-10T09:00:00+00:00"),
                _consentimiento("u1", "uso_mejora_anon", "2026-02-10T09:00:00+00:00"),
                _consentimiento("u1", "uso_mejora_anon", "2026-03-10T09:00:00+00:00"),
            ],
        )

        assert resultado == {"u1"}

    @pytest.mark.parametrize("investigacion_primero", [True, False], ids=["investigación primero", "solo_uso primero"])
    @pytest.mark.parametrize("gana_investigacion", [True, False], ids=["id mayor: investigación", "id mayor: solo_uso"])
    async def test_con_dos_empatados_manda_el_de_id_mayor(self, elegibles, investigacion_primero, gana_investigacion):
        """Dos aceptaciones escritas en la misma transacción comparten `accepted_at`. Sin
        desempate, cada motor elige una, y el panel podía decir una cosa y la tesis contar
        otra. La regla es la del panel y la puerta: manda el `id` mayor (tercera revisión,
        `test_ultimo_consentimiento.py`)."""
        menor, mayor = "00000000-0000-4000-8000-000000000001", "ffffffff-ffff-4fff-bfff-ffffffffffff"
        aceptado = "2026-03-02T11:30:00+00:00"
        filas = [
            _consentimiento(
                "u1", "uso_mejora_anon", aceptado, consentimiento_id=mayor if gana_investigacion else menor
            ),
            _consentimiento("u1", "solo_uso", aceptado, consentimiento_id=menor if gana_investigacion else mayor),
        ]

        resultado = elegibles([_usuario("u1")], filas if investigacion_primero else filas[::-1])

        assert resultado == ({"u1"} if gana_investigacion else set()), (
            "con dos consentimientos empatados, la elegibilidad no eligió el de `id` mayor"
        )

    async def test_el_consentimiento_revocado_no_cuenta_ni_para_ordenar(self, elegibles):
        """Una revocación posterior no «tapa» al consentimiento vigente: las
        filas revocadas se descartan ANTES de numerar, así que el alcance que
        manda es el del último consentimiento vivo."""
        resultado = elegibles(
            [_usuario("u1")],
            [
                _consentimiento("u1", "uso_mejora_anon", "2026-01-10T09:00:00+00:00"),
                _consentimiento("u1", "solo_uso", "2026-03-02T11:30:00+00:00", revocado="2026-03-03T08:00:00+00:00"),
            ],
        )

        assert resultado == {"u1"}

    async def test_quien_lo_revoco_todo_no_es_elegible(self, elegibles):
        resultado = elegibles(
            [_usuario("u1")],
            [
                _consentimiento(
                    "u1", "uso_mejora_anon", "2026-01-10T09:00:00+00:00", revocado="2026-04-01T08:00:00+00:00"
                )
            ],
        )

        assert resultado == set()

    async def test_quien_nunca_acepto_no_es_elegible(self, elegibles):
        assert elegibles([_usuario("u1")], []) == set()

    @pytest.mark.parametrize("rol", ["admin", "clinical_reviewer"])
    async def test_el_personal_queda_fuera_aunque_tenga_consentimiento(self, elegibles, rol):
        """Una cuenta de estudiante promovida a revisor conserva sus
        consentimientos. El filtro por rol es lo que evita que el operador
        del sistema acabe contado como participante del estudio."""
        resultado = elegibles(
            [_usuario("u1", rol=rol)],
            [_consentimiento("u1", "uso_mejora_anon", "2026-01-10T09:00:00+00:00")],
        )

        assert resultado == set()

    async def test_un_consentimiento_sin_cuenta_no_aparece(self, elegibles):
        """El `JOIN` con `users` también actúa de guarda: una fila huérfana
        en `consents` no puede colar un id en las métricas."""
        resultado = elegibles(
            [],
            [_consentimiento("fantasma", "uso_mejora_anon", "2026-01-10T09:00:00+00:00")],
        )

        assert resultado == set()

    async def test_una_cohorte_mezclada_sale_como_se_espera(self, elegibles):
        """El escenario del piloto en pequeño: seis cuentas, cada una en un
        estado distinto. Es la prueba que más se parece a la realidad."""
        usuarios = [
            _usuario("acepto"),
            _usuario("solo_uso"),
            _usuario("bajo_de_alcance"),
            _usuario("revoco"),
            _usuario("sin_consentimiento"),
            _usuario("revisor", rol="clinical_reviewer"),
        ]
        consentimientos = [
            _consentimiento("acepto", "uso_mejora_anon", "2026-01-10T09:00:00+00:00"),
            _consentimiento("solo_uso", "solo_uso", "2026-01-10T09:00:00+00:00"),
            _consentimiento("bajo_de_alcance", "uso_mejora_anon", "2026-01-10T09:00:00+00:00"),
            _consentimiento("bajo_de_alcance", "solo_uso", "2026-02-20T09:00:00+00:00"),
            _consentimiento(
                "revoco", "uso_mejora_anon", "2026-01-10T09:00:00+00:00", revocado="2026-03-01T09:00:00+00:00"
            ),
            _consentimiento("revisor", "uso_mejora_anon", "2026-01-10T09:00:00+00:00"),
        ]

        assert elegibles(usuarios, consentimientos) == {"acepto"}


# ---------------------------------------------------------------------------
# 3. La forma de lo que devuelve la función
# ---------------------------------------------------------------------------


class TestValorDeRetorno:
    async def test_devuelve_la_primera_columna_de_cada_fila(self):
        import uuid

        a, b = uuid.uuid4(), uuid.uuid4()
        sesion = CapturingSession(rows=[(a,), (b,)])

        assert await ResearchEligibilityRepository(sesion).eligible_user_ids() == [a, b]

    async def test_sin_nadie_elegible_devuelve_lista_vacia_no_none(self):
        """Importa la forma: quien llama hace `User.id.in_(elegibles)`. Un
        `None` haría estallar la consulta; una lista vacía devuelve conjunto
        vacío, que es lo semánticamente correcto («nadie consintió, no hay
        datos de investigación que enseñar»)."""
        resultado = await ResearchEligibilityRepository(CapturingSession(rows=[])).eligible_user_ids()

        assert resultado == []
        assert resultado is not None

    async def test_quien_modifica_la_lista_devuelta_no_cambia_a_los_demas(self):
        """Hallazgo 7 de la revisión de `capas-y-transacciones` (2026-11-03).

        La función guarda su resultado para no volver a consultar, y devolvía esa
        misma lista. Quien la vaciara o le añadiera un id (`ids.append(...)`,
        `ids.clear()`) cambiaba a la vez todas las superficies de investigación que
        se calculan después en la misma petición: quién entra en la tesis es la regla
        más delicada de la aplicación y no puede depender de que nadie toque una lista.
        """
        import uuid

        a, b, intruso = uuid.uuid4(), uuid.uuid4(), uuid.uuid4()
        repositorio = ResearchEligibilityRepository(CapturingSession(rows=[(a,), (b,)]))

        primera = await repositorio.eligible_user_ids()
        primera.append(intruso)
        primera.remove(a)
        segunda = await repositorio.eligible_user_ids()
        segunda.clear()
        tercera = await repositorio.eligible_user_ids()

        assert tercera == [a, b], f"la caché cambió por una lista que ya había salido: {tercera}"
        assert tercera is not segunda and segunda is not primera, "dos llamadas devolvieron la misma lista"
