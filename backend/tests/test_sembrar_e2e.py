"""La siembra de las e2e se niega fuera de una base local y desechable, y las e2e entran con una sola cuenta.

Qué protege. `scripts/sembrar_e2e.py` borra cuentas y las vuelve a crear con una
contraseña conocida, que está escrita en el repositorio
(`frontend/e2e/cuenta-de-pruebas.json`). Contra la base de desarrollo, o contra
cualquier otra, sería un destrozo; contra un entorno que sirve un dominio
público, una puerta con la llave puesta. Por eso `main()` comprueba tres cosas
ANTES de escribir nada y se niega con un mensaje que dice qué hacer: que la base
esté en esta máquina, que `CANONICAL_HOST` esté vacío (las dos de
`token_de_prueba.py`, reutilizadas) y que el nombre de la base lleve «prueba» o
«test» (la regla de `tests/postgres/conftest.py`).

La segunda mitad vigila las e2e como código: que la cuenta del archivo cumpla
las mismas reglas que el registro (hasta el 2026-11-02 las 26 specs entraban con
una cuenta que el registro rechaza: dominio retirado y contraseña sin carácter
especial), que ningún archivo declare la suya, y que ninguna prueba se salte
según los datos de la base. Una e2e que se salta no mide nada y deja el
veredicto en verde.

Lo que ocurre con una base de verdad (idempotencia, lo que deja la suite, el
personal sin contraseña conocida) está en `tests/postgres/test_sembrar_e2e_en_postgres.py`.

Cambio `ci-completo` (decisiones 7, 8 y 10 de su diseño).
"""

from __future__ import annotations

import json
import re
from pathlib import Path

import pytest

from app.schemas.auth import RegisterRequest, validar_correo_institucional
from scripts import sembrar_e2e, token_de_prueba

RAIZ = Path(__file__).resolve().parents[2]
E2E = RAIZ / "frontend" / "e2e"
CUENTA = E2E / "cuenta-de-pruebas.json"

URL_LOCAL_DESECHABLE = "postgresql+asyncpg://postgres:clave@localhost:5432/mabel_e2e_prueba"


class _NoSeEscribe(AssertionError):
    """La siembra llegó a escribir (o a migrar) cuando tenía que haberse negado."""


@pytest.fixture
def entorno(monkeypatch):
    """Un entorno que pasa las tres guardas, con migrar y sembrar sustituidos por centinelas."""
    llamadas: list[tuple[str, object]] = []

    def migrar():
        llamadas.append(("migrar", None))

    async def sembrar(relleno: int = 0):
        llamadas.append(("sembrar", relleno))
        return {}

    monkeypatch.setattr(sembrar_e2e.settings, "DATABASE_URL", URL_LOCAL_DESECHABLE)
    monkeypatch.setattr(sembrar_e2e.settings, "CANONICAL_HOST", "")
    monkeypatch.setattr(sembrar_e2e, "_migrar", migrar)
    monkeypatch.setattr(sembrar_e2e, "sembrar", sembrar)
    return llamadas


def _no_escribe(monkeypatch):
    """Cambia migrar y sembrar por funciones que fallan: una negativa no puede llegar a ninguna."""

    def migrar():
        raise _NoSeEscribe("la siembra llegó a migrar")

    async def sembrar(relleno: int = 0):
        raise _NoSeEscribe("la siembra llegó a escribir")

    monkeypatch.setattr(sembrar_e2e, "_migrar", migrar)
    monkeypatch.setattr(sembrar_e2e, "sembrar", sembrar)


# --- Las tres guardas de main() ------------------------------------------------


def test_main_con_las_tres_guardas_cumplidas_migra_y_siembra(entorno):
    sembrar_e2e.main([])

    assert entorno == [("migrar", None), ("sembrar", 0)]


def test_main_pasa_el_relleno_a_la_siembra(entorno):
    sembrar_e2e.main(["--relleno", "40"])

    assert entorno == [("migrar", None), ("sembrar", 40)]


def test_main_se_niega_con_dominio_publico(entorno, monkeypatch):
    _no_escribe(monkeypatch)
    monkeypatch.setattr(sembrar_e2e.settings, "CANONICAL_HOST", "soymabel.com")

    with pytest.raises(SystemExit, match="dominio público"):
        sembrar_e2e.main([])


def test_main_se_niega_con_base_remota(entorno, monkeypatch):
    _no_escribe(monkeypatch)
    monkeypatch.setattr(
        sembrar_e2e.settings,
        "DATABASE_URL",
        "postgresql+asyncpg://postgres:clave@containers.railway.app:6543/mabel_e2e_prueba",
    )

    with pytest.raises(SystemExit, match="base local"):
        sembrar_e2e.main([])


@pytest.mark.parametrize("base", ["mabel_ia", "mabel", "railway", "produccion"])
def test_main_se_niega_con_una_base_que_no_es_desechable(entorno, monkeypatch, base):
    _no_escribe(monkeypatch)
    monkeypatch.setattr(
        sembrar_e2e.settings, "DATABASE_URL", f"postgresql+asyncpg://postgres:clave@localhost:5432/{base}"
    )

    with pytest.raises(SystemExit, match="desechable") as negativa:
        sembrar_e2e.main([])

    # Dice qué hacer, y el nombre de la base, pero nunca la URL: lleva la contraseña.
    assert "mabel_e2e_prueba" in str(negativa.value)
    assert "clave" not in str(negativa.value)


@pytest.mark.parametrize("base", ["mabel_e2e_prueba", "mabel_test", "prueba", "e2e_test_2"])
def test_main_acepta_los_nombres_de_base_desechable(entorno, monkeypatch, base):
    monkeypatch.setattr(
        sembrar_e2e.settings, "DATABASE_URL", f"postgresql+asyncpg://postgres:clave@localhost:5432/{base}"
    )

    sembrar_e2e.main([])

    assert ("sembrar", 0) in entorno


@pytest.mark.parametrize(
    "parametros",
    [
        "database=mabel_ia",
        "dbname=mabel_ia",
        "DATABASE=mabel_ia",
        "host=containers.railway.app&port=6543",
        "host=containers.railway.app",
        "hostaddr=10.0.0.5",
        "port=6543",
        "service=produccion",
        "dsn=postgresql://postgres:clave@containers.railway.app:6543/mabel_ia",
    ],
)
def test_main_se_niega_si_la_url_cambia_el_destino_por_un_parametro(entorno, monkeypatch, parametros):
    """Una URL que se ve local y desechable, pero cuya query manda la conexión a otra base o a otro host.

    Revisión de `ci-completo` (H1): `…@localhost/mabel_e2e_prueba?database=mabel_ia` pasaba las
    tres guardas y conectaba a la base de desarrollo; con `?host=<remoto>&port=6543`, a una
    remota. Se niega ANTES de migrar o de escribir, y no dice la URL (lleva la contraseña).
    """
    _no_escribe(monkeypatch)
    monkeypatch.setattr(sembrar_e2e.settings, "DATABASE_URL", f"{URL_LOCAL_DESECHABLE}?{parametros}")

    with pytest.raises(SystemExit, match="cambian a dónde se conecta") as negativa:
        sembrar_e2e.main([])

    assert "clave" not in str(negativa.value)


def test_main_acepta_parametros_que_no_cambian_el_destino(entorno, monkeypatch):
    monkeypatch.setattr(sembrar_e2e.settings, "DATABASE_URL", f"{URL_LOCAL_DESECHABLE}?ssl=disable")

    sembrar_e2e.main([])

    assert ("sembrar", 0) in entorno


def test_la_base_desechable_es_la_que_usara_la_conexion(monkeypatch):
    """El nombre se lee de los argumentos que el dialecto le da a asyncpg, no del camino de la URL.

    Con la lista de parámetros vacía, `?database=mabel_ia` ya no la ve el primer filtro; lo ve
    el segundo, porque la query pisa al camino: la base que usará la conexión es `mabel_ia`.
    """
    monkeypatch.setattr(token_de_prueba, "PARAMETROS_QUE_CAMBIAN_EL_DESTINO", frozenset())

    with pytest.raises(SystemExit, match="desechable"):
        sembrar_e2e.exigir_base_desechable(f"{URL_LOCAL_DESECHABLE}?database=mabel_ia")
    sembrar_e2e.exigir_base_desechable(f"{URL_LOCAL_DESECHABLE}?database=otra_prueba")  # esta sí


@pytest.mark.parametrize("argv", [["--relleno", "-1"], ["--relleno", "mucho"], ["--relleno", "100000"], ["sobra"]])
def test_main_rechaza_argumentos_que_no_son_suyos(entorno, monkeypatch, argv):
    _no_escribe(monkeypatch)

    with pytest.raises(SystemExit):
        sembrar_e2e.main(argv)


def test_la_negativa_viene_antes_que_cualquier_otra_cosa(entorno, monkeypatch):
    """Con la base de desarrollo, ni se migra ni se siembra: las guardas van antes que las dos cosas."""
    _no_escribe(monkeypatch)
    monkeypatch.setattr(
        sembrar_e2e.settings, "DATABASE_URL", "postgresql+asyncpg://postgres:clave@localhost:5432/mabel_ia"
    )

    with pytest.raises(SystemExit, match="desechable"):
        sembrar_e2e.main([])


# --- La cuenta de pruebas -------------------------------------------------------


def _cuenta() -> dict:
    return json.loads(CUENTA.read_text(encoding="utf-8"))


def test_la_cuenta_de_pruebas_cumple_la_politica_vigente():
    """La cuenta del archivo pasa por el mismo esquema que el registro: dominio institucional y contraseña."""
    cuenta = _cuenta()

    registro = RegisterRequest(email=cuenta["email"], password=cuenta["password"], display_name=cuenta["display_name"])

    assert registro.email == cuenta["email"], "el correo del archivo tiene que estar ya normalizado (minúsculas)"
    otro = cuenta["segundo_estudiante"]
    assert validar_correo_institucional(otro["email"]) == otro["email"]
    assert otro["email"] != cuenta["email"]
    assert otro["cohort"].strip(), "el segundo estudiante lleva grupo: la ficha y los filtros lo necesitan"


def test_la_cuenta_de_pruebas_lleva_el_prefijo_que_la_siembra_borra():
    """La siembra borra por el prefijo `e2e.`: una cuenta sin él sobreviviría a la siguiente siembra."""
    cuenta = _cuenta()

    for correo in (cuenta["email"], cuenta["segundo_estudiante"]["email"]):
        assert correo.startswith(sembrar_e2e.PREFIJO_DE_LAS_CUENTAS), correo


@pytest.mark.parametrize(
    ("campo", "valor"),
    [
        ("email", "estudiante@est.umb.edu.co"),
        ("email", "e2e.estudiante@gmail.com"),
        ("password", "Estudiante2026"),
        ("password", "corta1!"),
    ],
)
def test_el_registro_rechaza_la_cuenta_vieja(campo, valor):
    """Control de la prueba anterior: lo que las e2e usaban hasta hoy no pasa el registro."""
    cuenta = _cuenta()
    cuenta[campo] = valor

    with pytest.raises(ValueError):
        RegisterRequest(email=cuenta["email"], password=cuenta["password"], display_name=cuenta["display_name"])


# --- Las e2e como código --------------------------------------------------------


def _sin_comentarios(fuente: str) -> str:
    """El código sin los comentarios de línea ni de bloque: nombrar algo en un comentario no es usarlo."""
    # Los saltos de línea de un comentario de bloque se conservan: los números de línea de lo que
    # se cite tienen que ser los del archivo.
    sin_bloques = re.sub(r"/\*.*?\*/", lambda m: "\n" * m.group().count("\n"), fuente, flags=re.DOTALL)
    return re.sub(r"(?m)^\s*//.*$|(?<=\s)//\s.*$", "", sin_bloques)


def _archivos_de_e2e() -> list[Path]:
    return sorted([*E2E.glob("*.ts"), *E2E.glob("*.mjs")])


def test_ningun_e2e_declara_su_propia_cuenta():
    """Solo `apoyo.ts` lee `E2E_EMAIL` y `E2E_PASSWORD`, y ningún archivo nombra el dominio viejo.

    Hasta el 2026-11-02, 26 specs repetían `process.env.E2E_EMAIL ?? 'estudiante@est…'`: la
    cuenta estaba escrita 26 veces, y las 26 eran una cuenta que el registro rechaza.
    """
    cuenta_en_otro_sitio = []
    for archivo in _archivos_de_e2e():
        codigo = _sin_comentarios(archivo.read_text(encoding="utf-8"))
        if archivo.name != "apoyo.ts" and re.search(r"E2E_EMAIL|E2E_PASSWORD", codigo):
            cuenta_en_otro_sitio.append(f"{archivo.name}: lee E2E_EMAIL o E2E_PASSWORD")
        if re.search(r"est\.umb\.edu\.co|Estudiante2026", codigo):
            cuenta_en_otro_sitio.append(f"{archivo.name}: nombra la cuenta de antes")
        # Un correo de la institución escrito a mano como valor por defecto de una cuenta.
        if archivo.name != "apoyo.ts" and re.search(
            r"(?:CORREO|CLAVE|EMAIL|PASSWORD)\w*\s*=\s*[^\n]*['\"`][^'\"`]*@", codigo
        ):
            cuenta_en_otro_sitio.append(f"{archivo.name}: declara un correo por defecto")

    assert not cuenta_en_otro_sitio, "la cuenta de pruebas solo se declara en cuenta-de-pruebas.json:\n" + "\n".join(
        cuenta_en_otro_sitio
    )


def test_apoyo_lee_la_cuenta_del_archivo_y_no_la_repite():
    apoyo = _sin_comentarios((E2E / "apoyo.ts").read_text(encoding="utf-8"))

    assert "cuenta-de-pruebas.json" in apoyo, "apoyo.ts ya no lee frontend/e2e/cuenta-de-pruebas.json"
    cuenta = _cuenta()
    for dato in (cuenta["email"], cuenta["password"]):
        assert dato not in apoyo, f"apoyo.ts repite un dato de la cuenta de pruebas: {dato!r}"


def _llaves(codigo: str, abre: int) -> str:
    """El texto entre la llave que abre en `abre` y la que la cierra, ambas incluidas."""
    nivel = 0
    for posicion in range(abre, len(codigo)):
        if codigo[posicion] == "{":
            nivel += 1
        elif codigo[posicion] == "}":
            nivel -= 1
            if nivel == 0:
                return codigo[abre : posicion + 1]
    raise AssertionError("llave sin cerrar")


def test_la_comprobacion_del_backend_usa_la_cuenta_sembrada_y_no_la_sustituible():
    """`preparar-la-base.ts` comprueba con la cuenta del JSON, no con `CORREO`/`CLAVE`, contra la URL de las pruebas.

    Revisión de `ci-completo` (H4). `CORREO` y `CLAVE` los sustituyen `E2E_EMAIL` y `E2E_PASSWORD`:
    un backend de desarrollo en el 8000 con ESA otra cuenta pasaba la comprobación sin usar la base
    sembrada. La cuenta sembrada es la del JSON, y la URL, la que usan las pruebas (`API_DE_LAS_E2E`),
    sin `E2E_API`.
    """
    codigo = _sin_comentarios((E2E / "preparar-la-base.ts").read_text(encoding="utf-8"))

    assert "CUENTA.email" in codigo and "CUENTA.password" in codigo, (
        "la comprobación no entra con la cuenta sembrada (CUENTA de cuenta-de-pruebas.json)"
    )
    assert "API_DE_LAS_E2E" in codigo, "la comprobación no usa la URL que usan las pruebas (API_DE_LAS_E2E)"
    for sustituible in ("CORREO", "CLAVE", "E2E_EMAIL", "E2E_PASSWORD", "E2E_API"):
        assert not re.search(rf"\b{sustituible}\b", codigo), (
            f"preparar-la-base.ts nombra {sustituible}, que se puede sustituir: el backend equivocado pasaría"
        )


def test_el_backend_de_las_pruebas_no_se_reutiliza_nunca():
    """Playwright no reutiliza un backend que ya esté en el 8000: lo arranca él, con su entorno, o se detiene.

    Revisión de `ci-completo` (H5). Uno ya levantado no trae el entorno de las pruebas (modelo falso,
    Resend vacío, claves ficticias): con un modelo real configurado, el chat de la suite lo
    despertaría. El modelo falso y Vite sí pueden reutilizarse.
    """
    codigo = _sin_comentarios((RAIZ / "frontend" / "playwright.config.ts").read_text(encoding="utf-8"))
    lista = codigo[codigo.index("webServer:") :]
    lista = lista[lista.index("[") :]
    servidores = []
    posicion = 1
    while True:
        abre = lista.find("{", posicion)
        if abre == -1 or abre > lista.rfind("]"):
            break
        bloque = _llaves(lista, abre)
        servidores.append(bloque)
        posicion = abre + len(bloque)

    backend = [s for s in servidores if "app.main:app" in s]
    assert len(backend) == 1, f"no hay un único webServer con el backend ({len(backend)})"
    assert re.search(r"reuseExistingServer:\s*false\b", backend[0]), (
        "el webServer del backend (8000) puede reutilizar uno ya levantado: sin su entorno, el chat de la suite "
        "podría llegar a un modelo real"
    )


def test_las_preferencias_se_devuelven_con_la_pagina_cerrada_y_sin_una_instantanea_vieja():
    """`conservarLasPreferencias` cierra la página antes de restaurar y empieza cada prueba sin instantánea.

    Revisión de `ci-completo` (H6). Con la página viva, un autoguardado pendiente (700 ms) escribía
    después de la restauración y la pisaba; y si la lectura de `beforeEach` fallaba, `afterEach`
    «devolvía» la instantánea de la prueba anterior.
    """
    codigo = _sin_comentarios((E2E / "apoyo.ts").read_text(encoding="utf-8"))
    funcion = _llaves(codigo, codigo.index("{", codigo.index("export function conservarLasPreferencias(")))

    def cuerpo(gancho: str) -> str:
        inicio = funcion.index(f"prueba.{gancho}(")
        return _llaves(funcion, funcion.index("{", funcion.index("=>", inicio)))

    antes = cuerpo("beforeEach")
    assert antes.lstrip("{").lstrip().startswith("instantanea = undefined"), (
        "beforeEach no empieza por `instantanea = undefined`: una lectura fallida restauraría la de la prueba anterior"
    )
    despues = cuerpo("afterEach")
    assert "page.close()" in despues, "afterEach no cierra la página antes de restaurar: un autoguardado pendiente pisa"
    assert despues.index("page.close()") < despues.index("devolverPreferencias("), (
        "afterEach restaura antes de cerrar la página"
    )


def test_ningun_e2e_se_salta_por_falta_de_datos():
    """Ninguna prueba se salta según lo que haya en la base: sobre una base sembrada, que falte algo es un fallo.

    Un `test.skip(condición)` que depende de los datos deja la prueba en «saltada» cuando
    la base no tiene la fila, y una suite con saltos pasa en verde sin haber medido lo que
    decía medir. Tres lo hacían en `panel-estados.spec.ts` (cuatro pruebas); ahora son
    aserciones que dicen qué dato falta. No hay saltos legítimos hoy, así que la regla es
    la más simple: ninguno.
    """
    saltos = []
    for archivo in sorted(E2E.glob("*.spec.ts")):
        codigo = _sin_comentarios(archivo.read_text(encoding="utf-8"))
        for numero, linea in enumerate(codigo.splitlines(), start=1):
            if re.search(r"\.(?:skip|fixme)\s*\(", linea):
                saltos.append(f"{archivo.name}:{numero}: {linea.strip()}")

    assert not saltos, "hay pruebas e2e que se saltan:\n" + "\n".join(saltos)
