"""Batería de enmascarado de correo — D-04.

Qué protege: el panel de administración enseña quién hizo qué, y el «quién»
es un estudiante de la UMB que está usando una herramienta de salud mental.
D-04 dice que el administrador técnico ve `j***@academia.umb.edu.co`, no el
correo. Si esa función se rompe, el panel entero pasa a listar la identidad
de los participantes del estudio.

Hay **dos** implementaciones de la misma regla y las dos se prueban aquí:

- `app/routers/admin/audit_logs_router.py::_mask_email` → `str | None`
  (bitácora: el actor puede no existir, así que devuelve `None`).
- `app/services/admin/users_service.py::mask_email` → `str`
  (tabla de usuarios: la celda siempre tiene que pintar algo, así que
  devuelve el centinela `***@***`).

Difieren solo en el caso degenerado (entrada vacía o sin arroba) y eso se
fija abajo explícitamente, porque es la clase de detalle que se pierde
cuando alguien unifique las dos copias.

Lo que estas pruebas persiguen no es el formato bonito sino una propiedad:
**a partir de la máscara no se puede reconstruir el correo**. Y que la
función no reviente con entradas raras, porque el correo llega de la tabla
`users` y de ahí sale lo que alguien haya metido.

Y que el panel enmascare igual (C-1, `TestLaMismaTablaQueElPanel`): la regla
de `app/core/enmascarado.py` recorre la misma tabla de casos que la prueba del
frontend.
"""

import json
from pathlib import Path

import pytest

from app.core import enmascarado
from app.routers.admin.audit_logs_router import _mask_email
from app.services.admin.users_service import mask_email

# Correos plausibles del piloto (el dominio institucional es el de D-24)
# más un puñado de formas que la función tiene que aguantar sin romperse.
CORREOS_REALISTAS = [
    "juan.perez@academia.umb.edu.co",
    "mgomez@academia.umb.edu.co",
    "ana_maria.rodriguez99@academia.umb.edu.co",
    "JOSE.MARTINEZ@ACADEMIA.UMB.EDU.CO",
    "josé.muñoz@academia.umb.edu.co",
    "estudiante+etiqueta@academia.umb.edu.co",
]


# ---------------------------------------------------------------------------
# 1. El caso normal: primera letra + dominio, nada más
# ---------------------------------------------------------------------------


class TestFormaBasica:
    @pytest.mark.parametrize(
        ("correo", "esperado"),
        [
            ("juan.perez@academia.umb.edu.co", "j***@academia.umb.edu.co"),
            ("mgomez@academia.umb.edu.co", "m***@academia.umb.edu.co"),
            ("admin@umb.edu.co", "a***@umb.edu.co"),
        ],
    )
    def test_router_enmascara_a_primera_letra_mas_dominio(self, correo, esperado):
        assert _mask_email(correo) == esperado

    @pytest.mark.parametrize(
        ("correo", "esperado"),
        [
            ("juan.perez@academia.umb.edu.co", "j***@academia.umb.edu.co"),
            ("mgomez@academia.umb.edu.co", "m***@academia.umb.edu.co"),
            ("admin@umb.edu.co", "a***@umb.edu.co"),
        ],
    )
    def test_servicio_enmascara_igual_que_el_router(self, correo, esperado):
        assert mask_email(correo) == esperado

    @pytest.mark.parametrize("correo", CORREOS_REALISTAS)
    def test_las_dos_implementaciones_coinciden_en_correos_validos(self, correo):
        """Mientras existan dos copias de D-04, tienen que decir lo mismo.

        Si esta prueba se cae, una de las dos superficies del panel está
        enseñando algo distinto de la otra sobre la misma persona.
        """
        assert _mask_email(correo) == mask_email(correo)

    def test_no_cambia_mayusculas_ni_normaliza_el_dominio(self):
        """Comportamiento actual, fijado a propósito: la máscara conserva el
        caso original. `J***@ACADEMIA...` y `j***@academia...` se ven como
        dos personas distintas en la bitácora aunque sean la misma."""
        assert _mask_email("JOSE.MARTINEZ@ACADEMIA.UMB.EDU.CO") == "J***@ACADEMIA.UMB.EDU.CO"


# ---------------------------------------------------------------------------
# 2. La propiedad que importa: irreversibilidad
# ---------------------------------------------------------------------------


class TestIrreversibilidad:
    """De la máscara no se puede volver al correo."""

    @pytest.mark.parametrize("correo", CORREOS_REALISTAS)
    def test_la_parte_local_no_sobrevive_entera(self, correo):
        local = correo.partition("@")[0]
        enmascarado = _mask_email(correo)

        assert local not in enmascarado
        assert enmascarado.startswith(local[0])
        # Solo sobrevive la primera letra: ninguna otra del local aparece
        # en el hueco enmascarado.
        assert enmascarado[1:].partition("@")[0] == "***"

    @pytest.mark.parametrize("correo", CORREOS_REALISTAS)
    def test_la_mascara_no_delata_la_longitud_del_local(self, correo):
        """`***` es literal, no una repetición proporcional: un local de 6
        y uno de 21 producen máscaras del mismo largo. Si alguien lo
        cambiara por `'*' * len(local)`, la longitud pasaría a ser una pista
        para reconstruir el correo."""
        assert _mask_email(correo).partition("@")[0][1:] == "***"

    def test_dos_correos_distintos_con_misma_inicial_colapsan_en_la_misma_mascara(self):
        """Contrapartida buscada del enmascarado: la máscara es ambigua a
        propósito. Quien la lea no puede saber a cuál de los dos apunta."""
        a = _mask_email("maria.lopez@academia.umb.edu.co")
        b = _mask_email("miguel.torres@academia.umb.edu.co")

        assert a == b == "m***@academia.umb.edu.co"

    @pytest.mark.parametrize("correo", CORREOS_REALISTAS)
    def test_el_dominio_si_se_publica_entero(self, correo):
        """Fijado para que quede escrito: D-04 enmascara el local, NO el
        dominio. Con todo el piloto en `@academia.umb.edu.co`, la máscara
        aporta una inicial y nada más — que es justo lo que se pretendía,
        pero conviene no descubrirlo por sorpresa."""
        dominio = correo.partition("@")[2]

        assert _mask_email(correo).endswith(f"@{dominio}")


# ---------------------------------------------------------------------------
# 3. Entradas degeneradas: no debe reventar nunca
# ---------------------------------------------------------------------------


class TestEntradasDegeneradas:
    @pytest.mark.parametrize("entrada", [None, "", "  ", "sinarroba", "texto suelto", "@", "a", "@@@"])
    def test_el_router_nunca_lanza(self, entrada):
        _mask_email(entrada)  # no debe levantar

    @pytest.mark.parametrize("entrada", [None, "", "  ", "sinarroba", "texto suelto", "@", "a", "@@@"])
    def test_el_servicio_nunca_lanza(self, entrada):
        mask_email(entrada)  # no debe levantar

    @pytest.mark.parametrize("entrada", [None, "", "sinarroba", "texto suelto"])
    def test_router_devuelve_none_cuando_no_hay_correo_que_enmascarar(self, entrada):
        assert _mask_email(entrada) is None

    @pytest.mark.parametrize("entrada", [None, "", "sinarroba", "texto suelto"])
    def test_servicio_devuelve_centinela_cuando_no_hay_correo_que_enmascarar(self, entrada):
        """La divergencia documentada entre las dos copias: la bitácora
        admite `None` (`AuditLogItem.actor_email_masked` es `str | None`) y
        la tabla de usuarios no (`UserAdminListItem.email_masked` es `str`),
        así que esta devuelve un centinela que no parece un correo."""
        assert mask_email(entrada) == "***@***"

    def test_local_vacio_no_inventa_una_inicial(self):
        """`@dominio` no tiene primera letra; la rama `if not local` existe
        justo para no indexar `local[0]` sobre una cadena vacía."""
        assert _mask_email("@academia.umb.edu.co") == "***@academia.umb.edu.co"
        assert mask_email("@academia.umb.edu.co") == "***@academia.umb.edu.co"

    def test_dominio_vacio_se_devuelve_tal_cual(self):
        assert _mask_email("juan@") == "j***@"
        assert mask_email("juan@") == "j***@"

    def test_varias_arrobas_parte_por_la_primera(self):
        """`partition` corta en la primera arroba: todo lo demás es dominio.
        Fijado porque un correo con dos arrobas no es válido y aun así tiene
        que salir enmascarado, no crudo."""
        assert _mask_email("juan@raro@academia.umb.edu.co") == "j***@raro@academia.umb.edu.co"

    @pytest.mark.parametrize(
        ("correo", "esperado"),
        [
            ("josé@academia.umb.edu.co", "j***@academia.umb.edu.co"),
            ("ñandú@academia.umb.edu.co", "ñ***@academia.umb.edu.co"),
            ("Ángela.Ruiz@academia.umb.edu.co", "Á***@academia.umb.edu.co"),
            ("🙂feliz@academia.umb.edu.co", "🙂***@academia.umb.edu.co"),
            ("学生@academia.umb.edu.co", "学***@academia.umb.edu.co"),
        ],
    )
    def test_unicode_se_corta_por_caracter_no_por_byte(self, correo, esperado):
        """Si alguien reescribiera esto sobre bytes, una tilde o un emoji
        saldrían partidos por la mitad (mojibake) en el panel."""
        assert _mask_email(correo) == esperado
        assert mask_email(correo) == esperado

    def test_los_espacios_alrededor_no_se_recortan(self):
        """RIESGO MENOR (comportamiento actual, no un arreglo): un correo
        guardado con espacios delante produce una máscara que empieza por
        un espacio, así que la inicial real ni siquiera aparece. No filtra
        nada —al contrario, esconde de más— pero deja una celda confusa en
        el panel. Se fija para que un `strip()` futuro sea una decisión
        consciente y no un cambio silencioso de salida."""
        assert _mask_email("  juan@academia.umb.edu.co") == " ***@academia.umb.edu.co"


# ---------------------------------------------------------------------------
# 4. El agujero conocido: parte local de un solo carácter
# ---------------------------------------------------------------------------


class TestLocalDeUnSoloCaracter:
    """Una parte local de una sola letra se oculta entera.

    Era un defecto y se corrigió el 2026-09-15: `a@academia.umb.edu.co`
    devolvía `a***@academia.umb.edu.co`, y como `***` es literal —no
    proporcional a la longitud— quien leyera esa máscara sabía que la parte
    local era exactamente «a». El correo quedaba reconstruido.

    El dominio de la UMB no reparte cuentas de una letra, así que el piloto
    no lo sufría. Pero estas funciones escriben el rastro que queda PARA
    SIEMPRE en `audit_logs.detail.email_masked` al eliminar una cuenta: lo
    que se enmascare mal aquí sobrevive al borrado del usuario.

    Lo encontró la prueba al plantear la irreversibilidad como propiedad
    —«la parte local no debe sobrevivir»— en lugar de comprobar ejemplos
    sueltos.
    """

    def test_un_solo_caracter_se_oculta_entero(self):
        assert _mask_email("a@academia.umb.edu.co") == "***@academia.umb.edu.co"
        assert mask_email("a@academia.umb.edu.co") == "***@academia.umb.edu.co"

    def test_dos_correos_de_una_letra_colapsan_en_la_misma_mascara(self):
        """La prueba de que ya no se puede reconstruir: `a` y `z` se leen igual."""
        assert _mask_email("a@umb.edu.co") == _mask_email("z@umb.edu.co")

    def test_dos_caracteres_ya_no_es_reconstruible(self):
        """A partir de dos, `***` sí esconde algo: `ab` y `az` colapsan."""
        assert _mask_email("ab@academia.umb.edu.co") == "a***@academia.umb.edu.co"
        assert _mask_email("az@academia.umb.edu.co") == "a***@academia.umb.edu.co"
        assert _mask_email("ab@academia.umb.edu.co") == _mask_email("az@academia.umb.edu.co")


# ---------------------------------------------------------------------------
# 5. La misma regla que el panel (C-1)
# ---------------------------------------------------------------------------

# La tabla común de la regla. Vive en el frontend, junto a la prueba de vitest
# que la recorre (`enmascarado-de-correo.test.ts`), y aquí se lee tal cual: los
# dos lados prueban los mismos casos sin copiarlos.
_TABLA_COMPARTIDA = json.loads(
    (
        Path(__file__).resolve().parents[2]
        / "frontend"
        / "src"
        / "utils"
        / "__pruebas__"
        / "enmascarado-de-correo.casos.json"
    ).read_text(encoding="utf-8")
)


class TestLaMismaTablaQueElPanel:
    """El panel enmascara con la regla del backend, comprobada con una tabla común.

    C-1 (auditoría del 2026-09-20): la barra lateral del panel enmascaraba el
    correo del personal con su propia regla, que bajaba la inicial a
    minúsculas, enseñaba entera una parte local de una sola letra y devolvía
    sin enmascarar un texto sin arroba. El frontend la tiene ahora en
    `utils/enmascaradoDeCorreo.ts`, y los dos lados recorren la misma tabla:
    si uno cambia su regla, cae su suite con el caso concreto.
    """

    @pytest.mark.parametrize("caso", _TABLA_COMPARTIDA["casos"], ids=lambda caso: caso["por_que"])
    def test_cumple_la_tabla_compartida(self, caso):
        mascara = enmascarado.mask_email(caso["correo"])

        assert mascara == caso["mascara"], (
            f"{caso['correo']!r} ({caso['por_que']}): el backend da {mascara!r} y la tabla común dice "
            f"{caso['mascara']!r}. El panel aplicaría la otra regla a la misma persona."
        )
