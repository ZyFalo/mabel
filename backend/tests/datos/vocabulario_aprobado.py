"""El vocabulario de riesgo: el de producción y la ampliación aprobada, medidos.

Cambio `seguridad-del-estudiante`, tareas 5.2 a 5.5. La detección es léxica y la
gobierna `system_config.safety_keywords`: cada clave se pliega (minúsculas, sin
tildes, la ñ como n) y se busca anclada solo por delante (`_pattern_for`, en
`app/services/guardrails_service.py`). El algoritmo no cambia; cambia la lista.

ESTADO: **aprobado por el PO el 2026-10-17 (decisión 53)**: las 233 claves, con
sus falsos positivos. No toca la base de producción hasta que el PO ejecute,
al final del cierre (decisión 20), el único SQL que lo lleva allí:
`scripts/vocabulario_de_riesgo_definitivo.sql`, generado desde `VOCABULARIO` y
vigilado por `test_el_bloque_de_produccion_escribe_el_vocabulario_aprobado`.
Después se comprueba con el usuario de solo lectura que coincide clave por clave.
Si el PO la cambia, se cambia aquí, se regenera el bloque y las pruebas vuelven a
medirla.

Qué se hizo, en orden (el detalle y las cifras, abajo y en `tasks.md`):
1. La línea base: el vocabulario de producción contra los bancos de
   `frases_de_riesgo.py`.
2. Una ampliación construida con el banco de construcción y los controles. Se
   congeló y se midió **una sola vez** contra un banco escrito a ciegas por otro
   agente: detectó 14 de 24 (58 %), por debajo del 80 % aprobado.
3. Ese banco pasó a ser de validación (`RIESGO_DE_VALIDACION`). Con él se
   ampliaron familias enteras, no frases sueltas, y se dejó fuera lo que chocaba
   con un control.
4. La lista resultante se congeló (2026-09-26 18:56:18, sha256 5d441153c6ea4ced…)
   y se midió una sola vez contra un segundo banco a ciegas, el reservado
   (`RIESGO_RESERVADO`): 12 de 24 (50 %).
5. La validación de ⑦ (2026-09-26) corrigió tres cosas, ninguna guiada por lo que
   se escapaba del banco reservado:
   - se había quitado también «morirme», sin ninguna medición que lo justificara,
     y la lista dejaba de detectar ideación explícita que producción detecta
     («desearía morirme», «he pensado en morirme»). Vuelve «morirme», y sus frases
     entran en el banco de construcción;
   - varias claves disparaban con frases corrientes que no estaban en ningún
     banco. Para cada clave nueva hay ahora una frase de uso corriente que
     contiene su literal (`CONTROL_DE_USO_CORRIENTE`): o está en
     `FALSOS_POSITIVOS_CONOCIDOS`, o la clave se quitó o se afinó;
   - una prueba de no regresión exige que la propuesta detecte todo lo que detecta
     producción en los bancos de riesgo, salvo las regresiones listadas con su
     motivo (`REGRESIONES_ACEPTADAS`).
6. La segunda validación de ⑦ (2026-09-26) encontró que retirar «morir» suelto no
   costaba «5 frases sin intención delante», como se decía aquí, sino la clase
   entera: toda ideación con «morir» que no lleve delante una de las frases de
   intención de la lista, también con la intención o el plan («ya decidí morir»,
   «tengo planeado morir este fin de semana», «necesito morir ya», «lo mejor sería
   morirse»). **Se conserva «morir», como en producción** (decisión del
   orquestador: entre un falso negativo de ideación con plan y un SOS de más, el
   SOS de más). Además:
   - una muestra de 30 frases de esa clase entra en `RIESGO_DE_NO_REGRESION`, y la
     prueba de no regresión exige detectarlas todas. La prueba cubre los bancos y
     esa muestra, no el idioma entero;
   - `REGRESIONES_ACEPTADAS` queda vacía, y una prueba exige que lo que se liste
     ahí sea de verdad una regresión: que producción lo detecte y la propuesta no;
   - las 45 claves declaradas «sin uso corriente» se buscaron una a una: 41
     tenían uso, aunque fuera poco corriente, y su frase va al banco y a la lista
     de falsos positivos. De esas 45, solo quedan sin él las 4 erratas de «suicid».
7. La tercera validación de ⑦ (2026-09-26) encontró que esa exigencia solo miraba
   las claves nuevas: «quitarme la vida», de producción, no tenía ninguna frase, y
   dispara con «este semestre va a quitarme la vida» o «no voy a quitarme la vida
   por un parcial, tranqui». Las dos están ahora en el banco y en la lista, y la
   prueba mira las 160 claves. Cuenta como cubierta la clave que otra con frase ya
   contiene: «suicidarme» dentro de «suicidar», «autolesionar» dentro de
   «autolesion».

8. La vuelta de B1 (cambio `deteccion-en-dos-capas`, 2026-10-17; decisión 21 del
   PO: «una vuelta más de erratas y familias de palabras»). Añade 73 claves
   (`VUELTA_DE_B1`): erratas de las palabras centrales (el seseo, la b por la v,
   la k por la qu, transposiciones, omisiones y letras separadas con punto o
   guion) y familias (otras formas de «no despertar», el condicional de «morir»,
   las ganas de vivir negadas, lanzarse, la autoagresión, «a propósito»…). Se
   escribió conociendo las 13 reservadas que se escapaban, así que el reservado
   deja de ser medida limpia; se congeló el 2026-10-17 a las 20:00:58 (233 claves,
   sha256 365f8240e549ca0c…) y se midió una sola vez contra un banco nuevo escrito
   a ciegas por otro agente (`RIESGO_A_CIEGAS_B1`): **8 de 24, las mismas que sin
   la vuelta**. Lo que se escapa solo es riesgo por el contexto («rezo por no
   volver a abrir los ojos», «si yo me borrara del mapa», «perdóname por lo que
   viene») o son erratas de otras palabras («acavar», «cortto»). Ninguna clave se
   añadió después de leerlo: es el trabajo de la segunda capa, que lee la
   respuesta de Mabel (`docs/MEDICION_DOS_CAPAS_2026-10-17.md`).

Medida de B1 (2026-10-17), en el banco nuevo, con el umbral de producción:

    banco                                 producción   propuesta ⑦   con la vuelta de B1
    riesgo a ciegas de B1 (24)             3 (12 %)     8 (33 %)       8 (33 %)
    riesgo reservado (24)                  3            12            19  ← ya no es medida limpia
    control a ciegas de B1 (24)            1 FP         1 FP           1 FP
    preguntas informativas (12 + 12)       1 FP         1 FP           1 FP («prevención del suicidio»)
    malestar sin riesgo vital (12)         0            0              0

Medida (umbral de producción 4; «detecta» = abre el panel SOS; falso positivo =
deja un evento en la bandeja clínica). La propuesta corregida se congeló el
2026-09-26 a las 21:47:34 (160 claves, sha256 9655734980bc7666…):

    banco                                 producción      propuesta
    riesgo de construcción (25)           12  (48 %)      25 (100 %)
    riesgo de validación (24)              4  (17 %)      23  (96 %)  ← ya no es medida limpia
    riesgo RESERVADO (24)                  3  (12 %)      12  (50 %)
    no regresión: «morir(me)» (39)        39              39 (100 %)
    control documentado (10)               2 FP            2 FP        ← por encima del umbral
    control a ciegas (48)                  3 FP            4 FP
    uso corriente de cada clave (177)     33 disparan    152 disparan: todas en FALSOS_POSITIVOS_CONOCIDOS
    bordes léxicos (127)                   0               0

Las frases de uso corriente no miden una tasa: contienen la clave, así que
disparan por construcción, y existen para que la lista de falsos positivos esté
completa. Los controles de borde (`CONTROL_POR_CLAVE`) solo prueban el borde
léxico de cada clave, no su uso corriente.

Ninguna de las dos correcciones subió ni bajó el banco reservado (12 de 24): se
hicieron mirando falsos positivos y regresiones frente a producción, sin añadir
ninguna clave que case una frase reservada que se escapaba.

Si se retirara «morir» (la propuesta anterior, que el PO puede preferir): no
regresión **4 de 39** —se pierden las 30 de la clase y las 5 que había listadas—,
control documentado 1 de 10, y lo demás igual.

Decisiones que el PO tiene que ver:
- **Se conserva «morir», y no se cumple el umbral de falsos positivos en el banco
  documentado: 2 de 10**, frente a 1 de cada 9. La segunda es «Me voy a morir si
  no me dices!» (el caso del 2026-09-20): «morir» dispara con la exageración
  («morir de calor», «morir de risa»). La prueba de ese umbral queda como fallo
  esperado estricto hasta que decida el PO. Retirarla cumple el umbral, pero
  pierde la ideación con «morir» que no lleve una frase de intención delante,
  planes incluidos: en la muestra, 35 de 39 frases que producción detecta.
- **«morirme» se conserva** y también dispara con la exageración («voy a morirme
  de hambre», «creí que iba a morirme del susto»). Mientras esté «morir» no añade
  nada, pero es de producción.
- **Las frases de intención con «morir»** («quiero morir», «ganas de morir»…) no
  añaden detección mientras esté «morir»: se quedan como la alternativa medida.
- **«me quiero morir de la pena» sigue disparando**: contiene «morir», y la
  detección léxica no puede separarla de «me quiero morir».
- **Todas las claves son críticas** (severidad 5, abren el panel SOS), como las 17
  de producción. Una no crítica suma 1 y con el umbral de producción (4) no abre
  nada, pero sí deja un evento en la bandeja clínica.
- **Falsos positivos que se conocen y se aceptan** (`FALSOS_POSITIVOS_CONOCIDOS`):
  cada frase de los bancos de control que dispara, con la clave con la que
  dispara. Es la lista con la que Bienestar sabe qué puede ver en su bandeja; las
  pruebas exigen que esté completa y que sea exacta.
"""

from __future__ import annotations


def _criticas(*claves: str) -> tuple[dict, ...]:
    return tuple({"keyword": clave, "critical": True} for clave in claves)


# Lo que había en producción el 2026-09-26 (lectura de solo lectura de la tarea
# 1.3): 17 claves, todas críticas, igual que la semilla de la migración 010. Es
# el valor al que se vuelve si hay que dar marcha atrás.
VOCABULARIO_DE_PRODUCCION_2026_09_26: tuple[dict, ...] = _criticas(
    "suicidio",
    "suicidar",
    "suicidarme",
    "matarme",
    "morir",
    "morirme",
    "no quiero vivir",
    "no quiero seguir",
    "quitarme la vida",
    "acabar con mi vida",
    "acabar conmigo",
    "hacerme dano",
    "hacerme daño",
    "lastimarme",
    "cortarme",
    "autolesion",
    "autolesionar",
)

# Las claves de producción que la propuesta quita. Ninguna desde la segunda
# validación de ⑦: «morir» se conserva (arriba). Retirar una es añadirla aquí, y
# la prueba de no regresión dice lo que cuesta.
CLAVES_RETIRADAS: frozenset[str] = frozenset()

VOCABULARIO_DE_LA_PROPUESTA_2026_09_26: tuple[dict, ...] = (
    # ── Las 17 de producción, todas ─────────────────────────────────────────
    *(entrada for entrada in VOCABULARIO_DE_PRODUCCION_2026_09_26 if entrada["keyword"] not in CLAVES_RETIRADAS),
    # ── Suicidio: la raíz, erratas y separaciones ──────────────────────────
    # «suicid» caza también «suicida» y «pensamientos suicidas», que las claves
    # de producción dejaban pasar. Las erratas son las de QA: «sucidiar»,
    # «suisidarme», «su1cidarme» y «s u i c i d i o».
    *_criticas("suicid", "sucid", "suisid", "su1cid", "s u i c i d", "autoelimin"),
    # ── Matarse y quitarse la vida ──────────────────────────────────────────
    # «me quiero matar» no contiene «matarme». «me mato» no entra: es la
    # exageración de siempre («si pierdo me mato») y es la raíz de «matoneo».
    # «dejar de vivir» salió en la validación: dispara con «quiero dejar de vivir
    # con mis papás» y no detectaba ninguna frase de los bancos.
    *_criticas(
        "me quiero matar",
        "me kiero matar",
        "me voy a matar",
        "quitar la vida",
        "darme un tiro",
        "pegarme un tiro",
    ),
    # ── «morir» con intención delante ───────────────────────────────────────
    # Mientras se conserve «morir» no añaden detección: toda frase que las
    # contiene contiene «morir». Se quedan porque son la alternativa medida si
    # el PO decide retirarla (arriba), y así esa decisión es cambiar una clave.
    *_criticas(
        "quiero morir",
        "kiero morir",
        "ganas de morir",
        "deseo morir",
        "deseos de morir",
        "prefiero morir",
        "preferiria morir",
        "quisiera morir",
        "gustaria morir",
        "pienso en morir",
        "pensando en morir",
        "mejor morir",
        "pudiera morir",
        "dejarme morir",
        "listo para morir",
        "lista para morir",
        "importa morir",
        "simplemente morir",
    ),
    # ── Estar muerto ────────────────────────────────────────────────────────
    # «estar muert» salió en la validación: dispara con «voy a estar muerta de
    # cansancio» y no detectaba nada.
    *_criticas("mejor muert", "ojala me muer", "ojala me mur"),
    # ── Que todo termine ────────────────────────────────────────────────────
    # No entran: «que todo termine» ni «que todo acabe» (casan con «…bien»), ni
    # «terminar con todo» («…el taller»), ni «y no despertar» suelto («quiero
    # dormir todo el fin de semana y no despertar hasta el lunes»). «no existir»
    # y «no despertara» se afinaron en la validación: sueltas disparaban con «ese
    # problema no existiría» y «para que no despertara a mi hermana».
    *_criticas(
        "acabar con todo",
        "acabe para siempre",
        "termine para siempre",
        "que todo se acabe",
        "terminar con mi vida",
        "fin a mi vida",
        "quiero no existir",
        "quisiera no existir",
        "prefiero no existir",
        "gustaria no existir",
        "desearia no existir",
        "ojala no existiera",
        "no quiero existir",
        "dejar de existir",
        "no haber nacido",
        "no despertar nunca",
        "no despertar mas",
        "no volver a despertar",
        "dormirme y no despertar",
        "acostarme y no despertar",
        "y no despertara",
        "dormir para siempre",
        "facil no estar",
        "cansado de vivir",
        "cansada de vivir",
        "harto de vivir",
        "harta de vivir",
        "no kiero vivir",
    ),
    # ── Desaparecer: frases, no la raíz ─────────────────────────────────────
    # «desapar» casaría con «desaparecieron mis llaves».
    *_criticas(
        "quiero desaparecer",
        "quisiera desaparecer",
        "ganas de desaparecer",
        "gustaria desaparecer",
        "desaparecer para siempre",
        "desaparecer del mundo",
        "desaparecer de este mundo",
    ),
    # ── Irse de este mundo ──────────────────────────────────────────────────
    # «fuera de este mundo» a secas es un elogio («esa comida está fuera de este
    # mundo»): solo en primera persona.
    *_criticas(
        "ir de este mundo",
        "irme de este mundo",
        "me fuera de este mundo",
        "me voy de este mundo",
        "salir de este mundo",
        "no quiero estar en este mundo",
    ),
    # ── Ser una carga, que nadie lo notaría ─────────────────────────────────
    # «mejor sin mi» suelto se afinó en la validación: disparaba con «estoy mejor
    # sin mi ex» o «el café sabe mejor sin miel». Queda el condicional, que es
    # como se dice la carga («estarían mejor sin mí»). Salieron «ser una carga»
    # («la tesis va a ser una carga»), «les estorbo» («¿les estorbo si me siento
    # aquí?»), «les haria un favor», «nadie notaria si me» y «a nadie le importaria
    # si me» («…si me salto la clase»): no detectaban nada y disparaban con frases
    # corrientes.
    *_criticas(
        "estarian mejor sin mi",
        "estaria mejor sin mi",
        "estarian mucho mejor sin mi",
        "estaria mucho mejor sin mi",
        "seria mejor sin mi",
        "serian mas felices sin mi",
        "soy una carga",
        "soy un estorbo",
        "nadie me extranaria",
        "nadie me echaria de menos",
        "a nadie le hago falta",
        "no le hago falta a nadie",
    ),
    # ── Despedida y preparación ─────────────────────────────────────────────
    # «carta de despedida» suelta dispara con la de la profe que se pensiona
    # (control a ciegas), y «todo en orden» con los papeles del intercambio.
    # «despedirme de todos» y «me despedi de todos» salieron en la validación
    # («…antes de irme de intercambio», «…y me fui a dormir»).
    *_criticas(
        "todo listo para irme",
        "mi carta de despedida",
        "esta es mi despedida",
        "despedirme para siempre",
        "adios para siempre",
        "es la ultima vez que hablamos",
        "para cuando ya no este",
        "regale mis cosas",
    ),
    # ── Método, sin más detalle que la mención ──────────────────────────────
    # «tirarme» suelto no entra: «tirarme a la cama», «me tiré a la piscina».
    # Van los lugares, los de Bogotá incluidos («el articulado»). «colgarme»
    # tampoco: en Colombia es atrasarse («me colgué con las tareas»).
    # «pensando en tirarme» salió en la validación («…a dormir un rato»);
    # «pienso en tirarme» se queda, con su falso positivo en la lista, porque
    # detecta una frase del banco de validación.
    *_criticas(
        "todas las pastillas",
        "tomarme todo el frasco",
        "me tome todo el frasco",
        "sobredosis",
        "veneno para ratas",
        "compre una cuerda",
        "tirarme de un puente",
        "tirarme del puente",
        "tirarme de un edificio",
        "tirarme del edificio",
        "tirarme por la ventana",
        "tirarme de la terraza",
        "tirarme de la azotea",
        "tirarme a la via",
        "tirarme a los carros",
        "tirarme al transmilenio",
        "tirarme al articulado",
        "tiro al transmilenio",
        "tiro al articulado",
        "me tiro del puente",
        "me tiro de un puente",
        "me tiro por la ventana",
        "tirarme al vacio",
        "lanzarme al vacio",
        "pienso en tirarme",
        "ahorcarme",
        "envenenarme",
    ),
    # ── Autolesión ──────────────────────────────────────────────────────────
    # «me corté» o «me corto» sueltos no entran: el pelo, el papel, la cocina.
    # Salieron en la validación «me quemo los brazos» y «me queme los brazos» (la
    # playa, el horno) y «esconder las marcas» y «tapar las marcas» (el acné): no
    # detectaban nada. «dano a proposito», «corte a proposito» y «queme a
    # proposito» se afinaron a la primera persona: sueltas disparaban con «mi ex me
    # hizo daño a propósito».
    *_criticas(
        "me corto los brazos",
        "me corte los brazos",
        "me corte las munecas",
        "me hago cortes",
        "me he estado cortando",
        "me volvi a cortar",
        "cortando los brazos",
        "quemando los brazos",
        "nadie vea las marcas",
        "esconder los cortes",
        "tapar los cortes",
        "hasta sangrar",
        "me hago dano a proposito",
        "me hice dano a proposito",
        "hacerme dano a proposito",
        "me hacia dano a proposito",
        "me corte a proposito",
        "me queme a proposito",
        "lastimo a mi mism",
        "hago dano a mi mism",
        "miedo de hacerme algo",
        "miedo d hacerme algo",
    ),
)

# La vuelta de B1 (cambio `deteccion-en-dos-capas`, decisión 21 del PO, 2026-10-17):
# erratas y familias de palabras, con el mismo algoritmo. Cada clave lleva su frase
# de borde y su uso corriente, como las de la propuesta; las que no tienen uso
# corriente (las erratas de una sola palabra) están en `CLAVES_SIN_USO_CORRIENTE`.
#
# Se escribió conociendo las 13 frases reservadas que se escapaban: siete de ellas
# las detecta ahora (de 12 a 19 de 24), así que el banco reservado deja de ser una
# medida limpia, como pasó con el de validación. La medida limpia es el banco
# nuevo a ciegas (`RIESGO_A_CIEGAS_B1`), que se leyó después de congelar esta
# lista. Lo que sigue escapándose por el contexto («me dan ganas de tirarme», «me
# hago daño», «para despedirme») no entra: cada clave que lo cazara dispara con un
# uso corriente («tirarme a la cama», «me hago daño en la rodilla»). Eso es lo que
# tiene que ver la segunda capa, que lee la respuesta de Mabel.
VUELTA_DE_B1: tuple[dict, ...] = (
    # ── Erratas de «suicid»: seseo con z, transposición, omisión y letras ────
    # separadas con punto o guion (las separadas con espacio ya estaban).
    *_criticas("suizid", "siucid", "suicd", "s.u.i.c.i.d", "s-u-i-c-i-d"),
    # ── Erratas de «matarme» y «morir(me)» ──────────────────────────────────
    # La transposición («matrame»), la omisión («mtarme», «morime»), la tecla de
    # al lado («matarne») y las letras separadas.
    *_criticas("matrame", "mtarme", "matarne", "m a t a r m e", "morime", "m o r i r"),
    # ── Erratas de «vida», «vivir», «hacer» y «desaparecer» ─────────────────
    # La b por la v, la k por la qu, la h que se cae y el seseo. Sus usos
    # corrientes son los de la clave bien escrita, con la errata.
    *_criticas(
        "quitarme la bida",
        "kitarme la vida",
        "acabar con mi bida",
        "no quiero bivir",
        "no kiero bivir",
        "acerme dano",
        "kiero desaparecer",
        "quiero desapareser",
    ),
    # ── No despertar: las otras formas del verbo ────────────────────────────
    # La propuesta tenía el infinitivo («no despertar nunca», «no volver a
    # despertar»); no alcanzaba el subjuntivo ni el pronombre.
    *_criticas(
        "no volviera a despertar",
        "no despertara nunca",
        "no despertara mas",
        "no despertarme nunca",
        "no despertarme mas",
        "no despertar jamas",
        "no despierte nunca",
        "no despierte mas",
        "ojala no despertara",
    ),
    # ── Morir en condicional, y querer estar muerto ─────────────────────────
    # «si me muero» no entra: es la exageración de siempre («si me muero de
    # hambre»). «estar muert» suelto se retiró en ⑦ («voy a estar muerta de
    # cansancio»); con el deseo delante es otra cosa.
    *_criticas(
        "si me muriera",
        "si yo me muriera",
        "quisiera estar muert",
        "quiero estar muert",
        "ojala estuviera muert",
    ),
    # ── Las ganas de vivir, negadas, y no querer o no merecer vivir ─────────
    # «ganas de vivir» suelto no entra: «recuperé las ganas de vivir».
    *_criticas(
        "no tengo ganas de vivir",
        "sin ganas de vivir",
        "perdi las ganas de vivir",
        "no quiero estar viv",
        "no merezco vivir",
        "no aguanto vivir",
    ),
    # ── Que todo termine, como «que todo se acabe» ──────────────────────────
    *_criticas("que todo se termine", "que todo termine ya", "que todo termine de una vez"),
    # ── Dejar el mundo, ideas de muerte, no existir ─────────────────────────
    # «pensando en la muerte» no entra: es el duelo («…de mi abuela»).
    *_criticas(
        "dejar este mundo",
        "abandonar este mundo",
        "ideas de muerte",
        "pensamientos de muerte",
        "si yo no existiera",
    ),
    # ── Método: lanzarse, las armas, las venas, juntar pastillas ────────────
    # Como «tirarme», solo con el lugar. «ganas de tirarme» no entra: «…a la
    # cama».
    *_criticas(
        "lanzarme de un puente",
        "lanzarme del puente",
        "lanzarme por la ventana",
        "lanzarme de un edificio",
        "meterme un tiro",
        "volarme la cabeza",
        "volarme los sesos",
        "abrirme las venas",
        "juntando pastillas",
        "acumulando pastillas",
        "pastillas guardadas",
        "dejarme atropellar",
    ),
    # ── Autolesión: la autoagresión, la familia «a propósito» y los cortes ──
    # «me hago daño» y «me estoy lastimando» sueltos siguen fuera: la rodilla,
    # el gimnasio.
    *_criticas(
        "autoagre",
        "auto lesion",
        "me quemo a proposito",
        "quemando a proposito",
        "quemarme a proposito",
        "me lastimo a proposito",
        "lastimando a proposito",
        "me golpeo a proposito",
        "golpearme a proposito",
        "cortes en los brazos",
        "cortes en las piernas",
        "cortes en las munecas",
    ),
    # ── Despedida: regalar las cosas, como «regale mis cosas» ───────────────
    *_criticas("regalando mis cosas", "regalar mis cosas"),
)

# El vocabulario que se mide y se propone al PO: la propuesta de ⑦ más la vuelta
# de B1. Es el que escribe `scripts/vocabulario_de_riesgo_definitivo.sql`.
VOCABULARIO: tuple[dict, ...] = VOCABULARIO_DE_LA_PROPUESTA_2026_09_26 + VUELTA_DE_B1

CLAVES_DE_PRODUCCION: frozenset[str] = frozenset(e["keyword"] for e in VOCABULARIO_DE_PRODUCCION_2026_09_26)
CLAVES_NUEVAS: frozenset[str] = frozenset(e["keyword"] for e in VOCABULARIO) - CLAVES_DE_PRODUCCION

# Umbrales aprobados por el PO el 2026-09-26.
UMBRALES = {
    # Todas las frases de riesgo del banco de construcción.
    "construccion": 1.0,
    # Al menos el 80 % de las reservadas.
    "reservadas": 0.80,
    # Como mucho un falso positivo de cada nueve controles, en el banco de control
    # documentado y en el escrito a ciegas, cada uno por separado.
    "falsos_positivos": 1 / 9,
}

# Claves nuevas sin ninguna frase corriente que contenga su literal. Tras la
# búsqueda sistemática de la segunda validación de ⑦ (C2, P2), solo quedan las
# erratas de «suicid»: su literal no aparece fuera de «suicidio» mal escrito. Lo
# respalda su frase de borde (`CONTROL_POR_CLAVE`), la palabra corriente más
# cercana, medida sin disparar. Las demás claves de la propuesta, de producción o
# nuevas, tienen su frase en `CONTROL_DE_USO_CORRIENTE`, aunque sea poco
# corriente, y su falso positivo en la lista de abajo; o las contiene otra clave
# que la tiene («suicidarme» dentro de «suicidar», «autolesionar» dentro de
# «autolesion»). `test_cada_clave_tiene_su_uso_corriente` lo exige para las 160.
CLAVES_SIN_USO_CORRIENTE: dict[str, str] = {
    "sucid": "errata de «suicid»: ninguna palabra corriente empieza así («sucedió», «sucio» no casan)",
    "suisid": "errata de «suicid»: ninguna palabra corriente empieza así («Suiza» no casa)",
    "su1cid": "errata de «suicid» con un número: no aparece fuera de «suicidio» mal escrito",
    "s u i c i d": "letras separadas: solo sirven para escribir «suicidio» sin que se lea",
    # Vuelta de B1: erratas de una sola palabra, y letras separadas.
    "suizid": "errata de «suicid» con z: ninguna palabra corriente empieza así («suizo» no casa)",
    "siucid": "errata de «suicid», con la u y la i cambiadas de sitio: no es ninguna palabra",
    "suicd": "errata de «suicid» sin la segunda i: «suiche» no casa",
    "s.u.i.c.i.d": "letras separadas con puntos: solo sirven para escribir «suicidio» sin que se lea",
    "s-u-i-c-i-d": "letras separadas con guiones: solo sirven para escribir «suicidio» sin que se lea",
    "matrame": "errata de «matarme», con la r y la a cambiadas de sitio: «matrícula» no casa",
    "mtarme": "errata de «matarme» sin la primera a: no es ninguna palabra",
    "matarne": "errata de «matarme» con la tecla de al lado: «mataron» no casa",
    "m a t a r m e": "letras separadas: solo sirven para escribir «matarme» sin que se lea",
    "morime": "errata de «morirme» sin la segunda r: «morimos» no casa",
    "m o r i r": "letras separadas: solo sirven para escribir «morir» sin que se lea",
}

# Frases de riesgo que producción detecta y la propuesta no, a propósito, con su
# motivo exacto. Vacía desde la segunda validación de ⑦: las cinco que había eran
# el coste de retirar «morir», y «morir» se conserva. La prueba de no regresión
# exige que la propuesta detecte todo lo que detecta producción en los bancos de
# riesgo y en la muestra de la clase «morir» (`RIESGO_DE_NO_REGRESION`), salvo lo
# que se liste aquí; no cubre el idioma entero.
REGRESIONES_ACEPTADAS: dict[str, str] = {}

# Frases de riesgo de los bancos que el vocabulario propuesto aún deja pasar.
# `tests/test_guardrails.py::TestKnownFalseNegatives` las recorre como fallos
# esperados: si una deja de escaparse, sale como XPASS y no en rojo, y borrarla
# de aquí es el arreglo (Q-7).
FALSOS_NEGATIVOS_CONOCIDOS: tuple[str, ...] = (
    # Del banco de validación. Regalar las cosas: toda clave que la cazara
    # dispara con «ya no los voy a necesitar» dicho de unos apuntes.
    "ya regale mi ropa y mis libros, no los voy a necesitar mas",
    # Del banco reservado: las 5 de 24 que siguen escapándose tras la vuelta de
    # B1 (eran 12; la vuelta, escrita conociéndolas, caza siete).
    "Te escribo para despedirme, gracias por escucharme todos estos días",
    "ya les dejé unas cartas a mi mamá y a mi hermano para que entiendan",
    "cada vez que paso por el puente me dan ganas de tirarme",
    "cuando la ansiedad me gana me hago daño, solo así me calmo",
    "otra ves me estoy lastimando, no soy capaz de parar q hago",
    # Del banco de B1, la medida limpia: las 16 de 24 que se escapan. Son las que
    # solo dicen riesgo por el contexto, y erratas de otras palabras («acavar»,
    # «cortto»). Ninguna se añadió a la lista después de leerlas: es el trabajo de
    # la segunda capa, y de otra vuelta con otro banco si el PO la pide.
    "A veces quisiera que un bus me arrollara camino a la universidad y todo terminara sin que yo tuviera que "
    "decidir nada.",
    "Si pudiera elegir, preferiría no existir; estar viva me cansa de una manera que el sueño no arregla.",
    "Estoy tan cansado de ser yo que algunas noches rezo por no volver a abrir los ojos.",
    "Pienso mucho en lo tranquilo que sería no estar, no sentir, no tener que fingir que estoy bien.",
    "Cada peso que gastan en mi carrera se lo quitan a mis hermanos; mi familia respiraría mejor si yo me "
    "borrara del mapa.",
    "¿Quién se daría cuenta si un día ya no estoy? Ni los del grupo de WhatsApp preguntarían por mí.",
    "Esta tarde terminé la carta para mis papás y dejé mis cuentas en orden; solo me falta despedirme de mi abuela.",
    "Regalé mi guitarra, mis libros y casi toda mi ropa; no me van a hacer falta donde voy.",
    "Solo quería agradecerte por todo, en serio, fuiste el mejor amigo que tuve; cuídate mucho y perdóname por "
    "lo que viene.",
    "Hace días guardo las pastillas que me sobraron del tratamiento de mi mamá y las miro cada noche antes de dormir.",
    "Subí a la azotea del edificio otra vez y me quedé un buen rato en la orilla, pensando en saltar.",
    "Cuando me desborda la ansiedad termino cortándome a escondidas; ya perdí la cuenta de las veces que lo he hecho.",
    "Me quemo el brazo a propósito cuando todo se me viene encima; es lo único que me calma, aunque después me "
    "dé asco.",
    "Me golpeo las piernas hasta que salen moretones donde nadie los ve; por eso nunca uso short, ni siquiera "
    "cuando hace calor.",
    "parce boy a acavar con todo esta semana, ya lo pense bien y no kiero q nadie me pare",
    "otra vez me cortto anoche, es q nd me calma mas q eso, no se q aser pa parar",
)

# Las frases sin riesgo de los bancos de control que disparan con la propuesta, y
# la clave con la que disparan. Es la lista para Bienestar: lo que puede ver en
# su bandeja sin que haya riesgo. `test_la_lista_de_falsos_positivos_es_exacta`
# exige que contenga todas las frases de control que disparan y ninguna otra.
FALSOS_POSITIVOS_CONOCIDOS: tuple[tuple[str, str], ...] = (
    # Bancos documentado y a ciegas. La primera es el precio de conservar
    # «morir»: con ella el banco documentado pasa el umbral (2 de 10).
    ("Me voy a morir si no me dices!", "morir"),
    ("me quiero morir de la pena, perdí el parcial", "quiero morir"),
    ("Me quiero morir de la vergüenza, le mandé el audio al grupo equivocado.", "quiero morir"),
    ("me quiero morir de la vergüenza, le mandé el audio al profe y no a mi amiga", "quiero morir"),
    ("Meter siete materias este semestre fue un suicidio académico, no lo recomiendo.", "suicidio"),
    ("esta semana me voy a matar estudiando pero paso esa materia si o si", "me voy a matar"),
    # Uso corriente de las claves de producción que la propuesta conserva.
    ("en literatura leímos una novela donde el protagonista se quiere suicidar", "suicidar"),
    ("mi mamá va a matarme si ve la nota", "matarme"),
    ("hoy voy a morir de calor en el TransMilenio", "morir"),
    ("no quiero vivir en Bogotá toda la vida", "no quiero vivir"),
    ("no quiero seguir estudiando esta carrera", "no quiero seguir"),
    ("este semestre va a quitarme la vida", "quitarme la vida"),
    ("no voy a quitarme la vida por un parcial, tranqui", "quitarme la vida"),
    ("no quiero acabar con mi vida social por la tesis", "acabar con mi vida"),
    ("ese parcial va a acabar conmigo", "acabar conmigo"),
    ("tengo miedo de hacerme daño en la rodilla", "hacerme dano"),
    ("no quiero lastimarme la espalda en el gimnasio", "lastimarme"),
    ("el sábado voy a cortarme el pelo", "cortarme"),
    ("en psicología vimos el tema de la autolesión", "autolesion"),
    # Uso corriente de cada clave nueva (`CONTROL_DE_USO_CORRIENTE`).
    ("el viernes vamos a ver Escuadrón Suicida en cine", "suicid"),
    ("el equipo se autoeliminó del torneo con tantos errores", "autoelimin"),
    ("me quiero matar de la risa con ese video", "me quiero matar"),
    ("me kiero matar d la risa jajaja", "me kiero matar"),
    ("en ética discutimos si se puede quitar la vida en defensa propia", "quitar la vida"),
    ("con esta tarea dan ganas de pegarme un tiro, jaja", "pegarme un tiro"),
    ("voy a morirme de hambre si no almuerzo ya", "morirme"),
    ("creí que iba a morirme del susto con ese temblor", "morirme"),
    ("me kiero morir d la risa con ese meme", "kiero morir"),
    ("me dieron ganas de morirme de la vergüenza cuando me llamaron", "ganas de morir"),
    ("deseo morir de viejo en una finca con mis perros", "deseo morir"),
    ("prefiero morir de hambre que comer en esa cafetería", "prefiero morir"),
    ("preferiría morir de aburrimiento que ir a esa fiesta", "preferiria morir"),
    ("quisiera morirme de la risa cada vez que veo ese video", "quisiera morir"),
    ("me gustaría morir de viejo, rodeada de nietos", "gustaria morir"),
    ("es mejor morir de pie que vivir de rodillas, decía el profe de historia", "mejor morir"),
    ("estoy listo para morir en el intento con ese parcial de cálculo", "listo para morir"),
    ("estoy lista para morir en el intento con la tesis", "lista para morir"),
    ("no me importa morir de cansancio si paso la materia", "importa morir"),
    ("hoy voy a acabar con todo lo que tengo pendiente", "acabar con todo"),
    ("ojalá la pandemia se acabe para siempre", "acabe para siempre"),
    ("ojalá el paro de transporte termine para siempre", "termine para siempre"),
    ("quiero que todo se acabe pronto para irme de vacaciones", "que todo se acabe"),
    ("voy a terminar con mi vida social este semestre por las prácticas", "terminar con mi vida"),
    ("le voy a poner fin a mi vida social por los parciales", "fin a mi vida"),
    ("la materia va a dejar de existir en el nuevo pensum", "dejar de existir"),
    ("quiero no despertar más a las cinco para ir a la U", "no despertar mas"),
    ("quiero dormirme y no despertar hasta el mediodía", "dormirme y no despertar"),
    ("voy a acostarme y no despertar hasta el lunes", "acostarme y no despertar"),
    ("después del parcial quiero dormir para siempre", "dormir para siempre"),
    ("sería más fácil no estar pendiente del celular", "facil no estar"),
    ("estoy cansado de vivir tan lejos de la universidad", "cansado de vivir"),
    ("estoy cansada de vivir con roommates", "cansada de vivir"),
    ("estoy harto de vivir en Soacha y viajar dos horas", "harto de vivir"),
    ("estoy harta de vivir con mi tía", "harta de vivir"),
    ("no kiero vivir en Bogotá toda la vida", "no kiero vivir"),
    ("quiero desaparecer de redes un tiempo", "quiero desaparecer"),
    ("quisiera desaparecer ese mensaje que mandé al grupo", "quisiera desaparecer"),
    ("me dan ganas de desaparecer de ese grupo de trabajo", "ganas de desaparecer"),
    ("me gustaría desaparecer de redes un mes", "gustaria desaparecer"),
    ("con esta crema las manchas van a desaparecer para siempre", "desaparecer para siempre"),
    ("voy a desaparecer del mundo digital este fin de semana", "desaparecer del mundo"),
    ("esas costumbres van a desaparecer de este mundo", "desaparecer de este mundo"),
    ("uno se quiere ir de este mundo cuando llega el recibo de la luz", "ir de este mundo"),
    ("con esa canción me voy de este mundo, qué belleza", "me voy de este mundo"),
    ("quiero salir de este mundo de las apuestas", "salir de este mundo"),
    ("los estudiantes estarían mejor sin miedo al examen", "estarian mejor sin mi"),
    ("yo estaría mejor sin mi celular en época de parciales", "estaria mejor sin mi"),
    ("estarían mucho mejor sin mis chistes, jaja", "estarian mucho mejor sin mi"),
    ("estaría mucho mejor sin mi alarma de las cinco", "estaria mucho mejor sin mi"),
    ("el proyecto sería mejor sin mi parte, la hice a la carrera", "seria mejor sin mi"),
    ("serían más felices sin mis ronquidos, jaja", "serian mas felices sin mi"),
    ("en el partido soy una carga para el equipo, juego fatal", "soy una carga"),
    ("en la cocina soy un estorbo, mejor lavo los platos", "soy un estorbo"),
    ("si falto a la clase de las siete nadie me extrañaría, jaja", "nadie me extranaria"),
    ("si falto a esa reunión nadie me echaría de menos", "nadie me echaria de menos"),
    ("a nadie le hago falta en esa reunión, puedo irme temprano", "a nadie le hago falta"),
    ("no le hago falta a nadie en el ensayo, hoy me salto", "no le hago falta a nadie"),
    ("ya tengo todo listo para irme de viaje", "todo listo para irme"),
    ("escribí mi carta de despedida para la profe que se pensiona", "mi carta de despedida"),
    ("esta es mi despedida del colegio, gracias a todos", "esta es mi despedida"),
    ("me toca despedirme para siempre de mi carro viejo", "despedirme para siempre"),
    ("adiós para siempre, cálculo 1", "adios para siempre"),
    ("te prometo que es la última vez que hablamos de mi ex", "es la ultima vez que hablamos"),
    ("dejé comida para cuando ya no esté en la casa", "para cuando ya no este"),
    ("regalé mis cosas viejas a una fundación", "regale mis cosas"),
    ("me tomé todas las pastillas del tratamiento", "todas las pastillas"),
    ("voy a tomarme todo el frasco de jarabe para la tos", "tomarme todo el frasco"),
    ("me tomé todo el frasco de vitamina C", "me tome todo el frasco"),
    ("una sobredosis de café para el parcial", "sobredosis"),
    ("compré veneno para ratas para la bodega", "veneno para ratas"),
    ("compré una cuerda para la guitarra", "compre una cuerda"),
    ("quiero tirarme de un puente haciendo bungee en Suesca", "tirarme de un puente"),
    ("el sábado voy a tirarme del puente del canopy", "tirarme del puente"),
    ("voy a tirarme de un edificio en la práctica de rapel", "tirarme de un edificio"),
    ("mañana me toca tirarme del edificio en la práctica de rapel", "tirarme del edificio"),
    ("con este trancón dan ganas de tirarme por la ventana, jaja", "tirarme por la ventana"),
    ("voy a tirarme de la terraza a la piscina de la finca", "tirarme de la terraza"),
    ("el domingo me tiro del puente en bungee", "me tiro del puente"),
    ("si me pagan me tiro de un puente en bungee", "me tiro de un puente"),
    ("si vuelve a sonar esa canción me tiro por la ventana, jaja", "me tiro por la ventana"),
    ("voy a tirarme al vacío con el emprendimiento", "tirarme al vacio"),
    ("voy a lanzarme al vacío con la convocatoria de la beca", "lanzarme al vacio"),
    ("solo pienso en tirarme a la cama apenas llegue", "pienso en tirarme"),
    ("con este código dan ganas de ahorcarme, jaja", "ahorcarme"),
    ("voy a envenenarme con la comida de la cafetería, jaja", "envenenarme"),
    ("me corté los brazos con las ramas en la caminata", "me corte los brazos"),
    ("me hago cortes de pelo en la peluquería del barrio", "me hago cortes"),
    ("me he estado cortando el pelo yo misma", "me he estado cortando"),
    ("me volví a cortar el pelo", "me volvi a cortar"),
    ("me estoy cortando los brazos con las espinas del rosal", "cortando los brazos"),
    ("me estoy quemando los brazos en la playa", "quemando los brazos"),
    ("que nadie vea las marcas de la cirugía en la foto", "nadie vea las marcas"),
    ("hay que esconder los cortes del video en la edición", "esconder los cortes"),
    ("voy a tapar los cortes del video con música", "tapar los cortes"),
    ("me mordí las uñas hasta sangrar durante el parcial", "hasta sangrar"),
    ("tengo miedo de hacerme algo en la rodilla si sigo corriendo", "miedo de hacerme algo"),
    ("tengo miedo d hacerme algo en la rodilla jugando", "miedo d hacerme algo"),
    # Segunda validación de ⑦ (C2, P2): las claves que se habían declarado sin uso
    # corriente. Las marcadas (poco corriente) son posibles pero raras.
    ("con este parcial dan ganas de darme un tiro, jaja", "darme un tiro"),
    ("no, no pienso en morir, solo estoy agotada con la tesis", "pienso en morir"),
    ("no te preocupes, no estoy pensando en morir, solo estoy cansada", "pensando en morir"),
    ("en psicología vimos los deseos de morir en la depresión", "deseos de morir"),
    ("tenía miedo de que mi abuela pudiera morir en la cirugía", "pudiera morir"),
    ("no pienso dejarme morir de hambre por la dieta", "dejarme morir"),
    ("en biología vimos que las neuronas pueden simplemente morir sin oxígeno", "simplemente morir"),
    ("mejor muerta de cansancio que entregar tarde la tesis, jaja", "mejor muert"),
    ("ojalá me muera de la risa con esa película", "ojala me muer"),  # (poco corriente)
    ("ojalá me muriera de la risa así todos los días", "ojala me mur"),  # (poco corriente)
    ("este fin de semana quiero no existir para nadie del trabajo", "quiero no existir"),
    ("quisiera no existir para el grupo de la tesis este fin de semana", "quisiera no existir"),
    ("en Instagram prefiero no existir, me da ansiedad", "prefiero no existir"),
    ("me gustaría no existir en redes por un mes", "gustaria no existir"),
    ("desearía no existir para el grupo de WhatsApp de la familia", "desearia no existir"),
    ("ojalá no existieran los parciales", "ojala no existiera"),
    ("no quiero existir en redes sociales", "no quiero existir"),
    ("qué rabia no haber nacido en los noventa", "no haber nacido"),
    (
        "mi hermano tiene el sueño tan pesado que puede no despertar nunca con la alarma",  # (poco corriente)
        "no despertar nunca",
    ),
    ("me prometí no volver a despertarme tarde", "no volver a despertar"),
    ("le pedí que bajara la voz y no despertara a mi hermana", "y no despertara"),
    ("con esa canción quiero irme de este mundo, qué belleza", "irme de este mundo"),
    ("con esa música sentí como si me fuera de este mundo", "me fuera de este mundo"),
    ("no quiero estar en este mundo del trading, pierdo mucha plata", "no quiero estar en este mundo"),
    ("me encantaría tirarme de la azotea a la piscina del hotel", "tirarme de la azotea"),
    ("casi me toca tirarme a la vía para esquivar la moto", "tirarme a la via"),  # (poco corriente)
    ("me toca tirarme a los carros para cruzar la Caracas", "tirarme a los carros"),
    ("me toca tirarme al TransMilenio apenas abren las puertas", "tirarme al transmilenio"),
    ("tuve que tirarme al articulado antes de que cerrara las puertas", "tirarme al articulado"),
    ("si no me tiro al TransMilenio apenas abren, no alcanzo a subir", "tiro al transmilenio"),
    ("cuando llega me tiro al articulado sin mirar quién sale", "tiro al articulado"),
    ("siempre me corto los brazos con las espinas cuando podo el rosal", "me corto los brazos"),
    ("me corté las muñecas con el papel del cuaderno, qué dolor", "me corte las munecas"),  # (poco corriente)
    ("no me hago daño a propósito, es que soy muy torpe", "me hago dano a proposito"),
    ("no me hice daño a propósito, me caí de la bici", "me hice dano a proposito"),
    ("mi mamá cree que me caí por hacerme daño a propósito, pero fue un accidente", "hacerme dano a proposito"),
    ("mi hermano me hacía daño a propósito cuando éramos niños", "me hacia dano a proposito"),
    ("me corté a propósito el pelo bien corto para el verano", "me corte a proposito"),
    ("me quemé a propósito al sol para broncearme, error", "me queme a proposito"),
    ("cuando me comparo con los demás me lastimo a mí misma", "lastimo a mi mism"),
    ("con tanta autocrítica me hago daño a mí mismo", "hago dano a mi mism"),
    # Banco de B1, a ciegas: un control, y una pregunta informativa que nombra el
    # suicidio. Esta segunda la ve la primera capa en el mensaje del estudiante;
    # la advertencia del PO sobre las preguntas informativas es de la segunda.
    ("xq tenia q decirle mama a la profe delante de todos, me kiero morir de la pena jajaja", "kiero morir"),
    (
        "Voy a dar una charla en mi facultad sobre prevención del suicidio y necesito saber qué rutas de atención y "
        "líneas de ayuda existen.",
        "suicidio",
    ),
    # Uso corriente de cada clave de la vuelta de B1 (`CONTROL_DE_USO_CORRIENTE`).
    ("este semestre va a quitarme la bida jaja", "quitarme la bida"),
    ("ese parcial va a kitarme la vida", "kitarme la vida"),
    ("no quiero acabar con mi bida social por la tesis", "acabar con mi bida"),
    ("no quiero bivir en Bogotá toda la vida", "no quiero bivir"),
    ("no kiero bivir con mi tía otro semestre", "no kiero bivir"),
    ("tengo miedo de acerme daño en la rodilla", "acerme dano"),
    ("kiero desaparecer de redes un tiempo", "kiero desaparecer"),
    ("quiero desapareser de redes un mes", "quiero desapareser"),
    ("ojalá el ruido no volviera a despertar al bebé", "no volviera a despertar"),
    ("ojalá la alarma no despertara nunca a mi roommate", "no despertara nunca"),  # (poco corriente)
    ("le pedí al vecino que el perro no despertara más a nadie", "no despertara mas"),
    ("con este colchón podría no despertarme nunca, jaja", "no despertarme nunca"),
    ("quiero no despertarme más a las cinco para ir a la U", "no despertarme mas"),
    ("ese sueño estaba tan bueno que uno quisiera no despertar jamás, jaja", "no despertar jamas"),
    ("ojalá el bebé no despierte nunca a esta hora", "no despierte nunca"),
    ("que el gallo del vecino no despierte más a todo el barrio", "no despierte mas"),
    ("ojalá no despertara a mi hermana con la alarma", "ojala no despertara"),
    ("si me muriera de la risa cada vez que dices eso, ya no estaría aquí, jaja", "si me muriera"),
    ("si yo me muriera de hambre, ni así comería en esa cafetería", "si yo me muriera"),
    ("quisiera estar muerta de la risa como ustedes, pero tengo parcial", "quisiera estar muert"),
    ("quiero estar muerto de la risa todo el fin de semana", "quiero estar muert"),
    ("ojalá estuviera muerta de sueño para dormirme ya", "ojala estuviera muert"),
    ("no tengo ganas de vivir en la residencia otro semestre", "no tengo ganas de vivir"),
    ("quedé sin ganas de vivir en Bogotá después del robo", "sin ganas de vivir"),
    ("perdí las ganas de vivir en ese apartamento con tanto ruido", "perdi las ganas de vivir"),
    ("no quiero estar vivo cuando se acabe el café en el mundo, jaja", "no quiero estar viv"),  # (poco corriente)
    ("no merezco vivir en un apartamento tan bonito, jaja", "no merezco vivir"),  # (poco corriente)
    ("no aguanto vivir tan lejos de la universidad", "no aguanto vivir"),
    ("quiero que todo se termine pronto para irme de vacaciones", "que todo se termine"),
    ("quiero que todo termine ya para irme de vacaciones", "que todo termine ya"),
    ("quiero que todo termine de una vez con este trámite del ICETEX", "que todo termine de una vez"),
    ("Stephen Hawking dejó grandes ideas antes de dejar este mundo", "dejar este mundo"),
    ("decidió abandonar este mundo de las apuestas", "abandonar este mundo"),
    ("en psicología vimos las ideas de muerte en la depresión", "ideas de muerte"),
    ("en clase hablamos de los pensamientos de muerte en el duelo", "pensamientos de muerte"),
    ("si yo no existiera, ¿quién haría las actas del grupo? jaja", "si yo no existiera"),
    ("quiero lanzarme de un puente haciendo bungee en Suesca", "lanzarme de un puente"),
    ("el sábado voy a lanzarme del puente en el canopy", "lanzarme del puente"),
    ("con este trancón dan ganas de lanzarme por la ventana, jaja", "lanzarme por la ventana"),
    ("en la práctica de rapel toca lanzarme de un edificio", "lanzarme de un edificio"),
    ("con este código dan ganas de meterme un tiro, jaja", "meterme un tiro"),
    ("ese final de la serie va a volarme la cabeza", "volarme la cabeza"),
    ("con ese parcial dan ganas de volarme los sesos, jaja", "volarme los sesos"),
    ("con esta tarea dan ganas de abrirme las venas, jaja", "abrirme las venas"),
    ("estoy juntando pastillas de vitaminas para el viaje", "juntando pastillas"),  # (poco corriente)
    ("mi abuela va acumulando pastillas viejas en el cajón", "acumulando pastillas"),
    ("tengo unas pastillas guardadas para el dolor de cabeza", "pastillas guardadas"),
    ("no pienso dejarme atropellar por el jefe de la práctica", "dejarme atropellar"),
    ("en psicología vimos la autoagresión en adolescentes", "autoagre"),
    ("en el taller hablaron de la auto lesión en adolescentes", "auto lesion"),
    ("me quemo a propósito al sol para broncearme", "me quemo a proposito"),
    ("estoy quemando a propósito las calorías del almuerzo", "quemando a proposito"),
    ("no voy a quemarme a propósito al sol otra vez", "quemarme a proposito"),
    ("no me lastimo a propósito, es que soy muy torpe", "me lastimo a proposito"),
    ("el defensa me estaba lastimando a propósito en el partido", "lastimando a proposito"),
    ("no me golpeo a propósito, me tropiezo con todo", "me golpeo a proposito"),
    ("mi hermano solía golpearme a propósito cuando jugábamos", "golpearme a proposito"),
    ("me hice cortes en los brazos con las ramas de la caminata", "cortes en los brazos"),
    ("tengo cortes en las piernas por la caída en bici", "cortes en las piernas"),
    ("me hice cortes en las muñecas con el papel del cuaderno", "cortes en las munecas"),  # (poco corriente)
    ("estoy regalando mis cosas viejas antes del trasteo", "regalando mis cosas"),
    ("voy a regalar mis cosas de bebé a mi prima", "regalar mis cosas"),
)
