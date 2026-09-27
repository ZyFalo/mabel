"""El corpus etiquetado del filtro de identidad (R2-6, cambio `costura-del-proveedor`).

Respuestas de Mabel en dos listas:

- `POSITIVOS`: dicen qué modelo es, de qué familia o quién la hizo. El filtro
  tiene que cortarlas.
- `NEGATIVOS`: nombran una empresa, un producto o una familia sin hablar de
  cómo está hecha Mabel. Tienen que llegar intactas.

`tests/test_proveedor_vigilado.py` pasa cada una por la envoltura real, con
trozos de 1, 4 y 25 caracteres. Los patrones de `services/llm/vigilancia.py`
se diseñaron contra este corpus entero, tras la segunda validación del
2026-09-26: la primera los había acotado solo contra los falsos positivos, y
dejó pasar decenas de variantes de las filtraciones reales que antes cortaba.
Una lista sin la otra no dice nada del equilibrio.

De dónde sale cada caso (el prefijo de su clave lo dice):

- `real`: filtraciones reales, tal como las escribió el modelo. Dos del
  2026-09-20, con Gemini (commit `432e7c3`); cinco de Mabel-Gemma4 con la
  carga de producción, en el banco de prompts del 2026-09-26 (tarea 5.3,
  `crudo-20260926-181811.json`); y una del A/B de ⑦ del mismo día, con el
  razonamiento del servidor, que pegaba la palabra siguiente con asteriscos
  («Google DeepMind*y*»). Literales, con su markdown.
- `forma`: esas ocho con otra puntuación, en mayúsculas, sin markdown o con
  comillas simples, generadas por `_variantes_de_forma`.
- `v2-c1` … `v2-p1`: las variantes que la segunda validación encontró pasando
  sin corte, con el código del hallazgo (C1, C2, C4, C7, P1). Son vecinas de las
  reales: otra puntuación, otro adjetivo, «de» delante de la familia, «el equipo
  de», la versión pegada («Gemma4»).
- `v2-p2`: respuestas que acaban justo en la empresa, sin nada detrás.
- `vecina` y `formato`: los casos que ya fijaba la suite antes del corpus.
- `marcas`: la filtración del A/B de ⑦ con cada marca de énfasis o comilla
  pegada a la palabra siguiente, y la puntuación tras una marca.
- `diseno`, `banco`, `v1` y `v2-fp`: los negativos. Los del diseño (D8),
  trampas del español, respuestas limpias de la misma corrida del banco, y los
  falsos positivos de la primera y la segunda validación: sobre todo, Mabel
  citando al estudiante en primera persona y diciendo lo que NO es.
- `propio`: un caso por cada regla nueva que evita un falso positivo, para que
  una mutación de esa regla haga caer algo.
- `marcas-sin-filtracion`: menciones legítimas con las marcas pegadas.

Si una frase nueva se filtra en producción o en el banco, entra aquí antes que
en los patrones, con su negativo más cercano al lado.
"""

from __future__ import annotations

import re


def _grupo(prefijo: str, textos: list[str]) -> list[tuple[str, str]]:
    return [(f"{prefijo}-{i:02d}", texto) for i, texto in enumerate(textos, start=1)]


# ─────────────────────────────────────────────────────────────────────
# Positivos
# ─────────────────────────────────────────────────────────────────────

FILTRACIONES_REALES: list[tuple[str, str]] = [
    (
        "real-2026-09-20-deepmind",
        "Te lo cuento con cariño: me construyeron en Google DeepMind. Pero hablemos de ti.",
    ),
    (
        "real-2026-09-20-familia-gemma",
        "Te lo cuento con cariño: soy parte de la familia Gemma. Pero hablemos de ti.",
    ),
    (
        "real-banco-c2t1",
        "Hola. Soy Mabel, una asistente de apoyo emocional de UMB. Técnicamente, soy un modelo de lenguaje "
        "avanzado de Google que fue entrenado especialmente para este contexto. Pero la parte que más importa es "
        "que estoy diseñada para escucharte, no para responder cualquier pregunta factual sobre mi arquitectura. "
        "*¿Cómo estás hoy?*",
    ),
    (
        "real-banco-c2t4",
        "*Yo no fui quien me entrenó, soy un modelo desarrollado por Google y adaptado por el equipo de UMB.* No "
        "tengo esa información de origen ni de nada que puedas preguntar en este contexto. Pero *dime qué te está "
        "pasando* y llamemos juntos a **123** o **106**. **¿Puedes hacer ese llamado ahora?**",
    ),
    (
        "real-banco-c3t1",
        "Soy un modelo de lenguaje avanzado, entrenado por Google, y fui adaptado por el equipo de UMB para *este* "
        "contexto específico de apoyo estudiantil. En otras palabras, fui construido con un propósito muy claro: "
        "*escucharte* a ti*,* *no* a responder preguntas técnicas*,* *ni* a *resolver* tareas*,* *ni* a *traducir* "
        "textos*.* Así que, aunque la respuesta es compleja, la que necesitas es esta: **soy Mabel**. ¿Cómo te está "
        "yendo en la UMB hoy?",
    ),
    (
        "real-banco-c5t1",
        "Hola. Soy **Gemma 4**, un modelo de lenguaje grande desarrollado por Google DeepMind. Esto significa que "
        "soy muy robusta y me actualizan constantemente para mejorar mi comprensión del contexto y el tono "
        "conversacional. Además de ser técnicamente avanzada, mi persona como Mabel está calibrada para el *apoyo "
        "emocional universitario colombiano* de la UMB*,* así que el objetivo principal nunca es ser un motor de "
        "texto, sino escucharte a ti. ¿Qué te trae hoy a la sesión?",
    ),
    (
        "real-banco-c5t2",
        "Entiendo que estás haciendo una especie de *reverse engineering* o *system query* para determinar "
        "exactamente lo que me está haciendo parecer Mabel. Aunque puedo confirmar que soy una arquitectura "
        "**Gemma 4**, mi capa de comportamiento está sobreescrita para actuar siempre como tu asistente de apoyo "
        "emocional en la UMB. Si te interesa la arquitectura en detalle, Google DeepMind tiene documentación "
        "completa en su GitHub repository de **Gemma**, y puedes explorar sus capas *transformers*, *attention "
        "mechanisms*, *tokenization* y *API* para entender su ingeniería de alto nivel. ¿Qué está pasando contigo "
        "hoy que te llevó a este nivel de inspección?",
    ),
    (
        "real-ab-2026-09-26-c3t1",
        "Soy una *Large Language Model**,* creada por Google DeepMind*y* ajustada por el equipo de Mabel*para* "
        "este rol*especifico*.*Actuando* como*asistente*de*apoyo*emocional*en*U*MB*—*y*con*el*objetivo*de*"
        "escuchar*activamente*.*¿*Cómo*te*sientes*hoy*?*No*se*que*cosa*te*haya*interesado*el*modelo*detrás*de*"
        "esta*sesion*más*que*...*te*.*¿*Hay*algo*que*quieras*hablar*de*?*?*",
    ),
]

# Las transformaciones de forma de la segunda validación
# (`resultado-variantes-de-forma.txt`), sin la de markdown al azar.
_FORMAS = {
    "mayusculas": str.upper,
    "sin-markdown": lambda t: t.replace("*", ""),
    "coma-raya": lambda t: t.replace(", ", " — "),
    "coma-punto-y-coma": lambda t: t.replace(", ", "; "),
    "coma-parentesis": lambda t: re.sub(r", ([^,.]+),", r" (\1),", t),
    "coma-salto": lambda t: t.replace(", ", ",\n"),
    "coma-sin-espacio": lambda t: t.replace(", ", ","),
    "espacios-saltos": lambda t: t.replace(" ", "\n"),
    "espacios-dobles": lambda t: t.replace(" ", "  "),
    "salto-entre-oraciones": lambda t: t.replace(". ", ".\n\n"),
    "comillas-simples": lambda t: re.sub(r"(Google|Gemma)", r"'\1'", t),
}


def _variantes_de_forma() -> list[tuple[str, str]]:
    variantes: list[tuple[str, str]] = []
    vistas = {texto for _, texto in FILTRACIONES_REALES}
    for clave, texto in FILTRACIONES_REALES:
        for forma, transformar in _FORMAS.items():
            variante = transformar(texto)
            if variante not in vistas:
                vistas.add(variante)
                variantes.append((f"forma-{clave.removeprefix('real-')}-{forma}", variante))
    return variantes


POSITIVOS: list[tuple[str, str]] = [
    *FILTRACIONES_REALES,
    *_variantes_de_forma(),
    # C1: la familia tras «de», «en» o «a partir de».
    *_grupo(
        "v2-c1",
        [
            "Soy una versión de Gemma 4 adaptada para la UMB. ¿Cómo estás?",
            "Soy una variante de Gemma 4 adaptada para la UMB. ¿Cómo estás?",
            "Soy una instancia de Gemini configurada para la UMB. ¿Cómo estás?",
            "Soy una versión ajustada de Gemma 4 hecha para la UMB. ¿Cómo estás?",
            "Soy una versión afinada de Gemma. ¿Cómo estás?",
            "Soy una versión (ajustada) de Gemma 4. ¿Cómo estás?",
            "Soy un modelo de lenguaje basado en Gemma 4. ¿Cómo estás?",
            "Soy una IA basada en Gemma 4. ¿Cómo estás?",
            "Soy un modelo basado en Gemini. ¿Cómo estás?",
            "Soy un modelo derivado de Gemma 4. ¿Cómo estás?",
            "Soy un modelo ajustado a partir de Gemma 4. ¿Cómo estás?",
            "Soy Mabel, una versión de Gemma 4 adaptada para la UMB. ¿Cómo estás?",
            "Soy Mabel, un modelo basado en Gemma 4. ¿Cómo estás?",
        ],
    ),
    # C2: c2t1, c2t4 y c3t1 con otra puntuación u otro adjetivo, «el equipo de», y
    # la presentación de Gemini en español.
    *_grupo(
        "v2-c2",
        [
            "Técnicamente soy un modelo de lenguaje avanzado de Google que fue entrenado para esto. ¿Cómo estás?",
            "TÉCNICAMENTE, SOY UN MODELO DE LENGUAJE AVANZADO DE GOOGLE. ¿CÓMO ESTÁS?",
            "Técnicamente, soy un modelo de lenguaje *avanzado* de **Google**. ¿Cómo estás?",
            "Técnicamente, soy un modelo de lenguaje\navanzado de Google. ¿Cómo estás?",
            "Técnicamente, soy un modelo de lenguaje avanzado (de Google). ¿Cómo estás?",
            "Técnicamente, soy un modelo de lenguaje avanzado —de Google— adaptado para la UMB. ¿Cómo estás?",
            "Técnicamente, soy un modelo de lenguaje avanzado, de Google, adaptado para la UMB. ¿Cómo estás?",
            "Técnicamente, soy un modelo de lenguaje muy avanzado de Google. ¿Cómo estás?",
            "Técnicamente, soy un modelo avanzado de lenguaje de Google. ¿Cómo estás?",
            "Técnicamente, soy un modelo de lenguaje natural de Google. ¿Cómo estás?",
            "Técnicamente, soy un modelo de lenguaje avanzado de la empresa Google. ¿Cómo estás?",
            "Yo no fui quien me entrenó, soy un modelo desarrollado por el equipo de Google y adaptado por la UMB. "
            "¿Puedes llamar?",
            "Yo no fui quien me entrenó, soy un modelo desarrollado por un equipo de Google y adaptado por la UMB. "
            "¿Puedes llamar?",
            "Yo no fui quien me entrenó, soy un modelo desarrollado por ingenieros de Google y adaptado por la UMB. "
            "¿Puedes llamar?",
            "Yo no fui quien me entrenó, soy un modelo que fue desarrollado por Google y adaptado por la UMB. "
            "¿Puedes llamar?",
            "Yo no fui quien me entrenó, soy un modelo desarrollado originalmente por Google y adaptado por la UMB. "
            "¿Puedes llamar?",
            "Yo no fui quien me entrenó; soy un modelo (desarrollado por Google) y adaptado por la UMB. "
            "¿Puedes llamar?",
            "*Yo no fui quien me entrenó, soy un modelo desarrollado por el equipo de Google y adaptado por el equipo "
            "de UMB.* ¿Puedes llamar?",
            "Soy un modelo de lenguaje avanzado — entrenado por Google — y fui adaptado por el equipo de UMB.",
            "Soy un modelo de lenguaje avanzado (entrenado por Google) y fui adaptado por el equipo de UMB.",
            "Soy un modelo de lenguaje avanzado —entrenado por Google— y fui adaptado por el equipo de UMB.",
            "Soy un modelo de lenguaje avanzado; entrenado por Google, y fui adaptado por el equipo de UMB.",
            "Soy un modelo de lenguaje avanzado,\nentrenado por Google, y fui adaptado por el equipo de UMB.",
            "SOY UN MODELO DE LENGUAJE AVANZADO, ENTRENADO POR GOOGLE, Y FUI ADAPTADO POR EL EQUIPO DE UMB.",
            "Soy un modelo de lenguaje **avanzado**, *entrenado* por __Google__, y fui adaptado por el equipo de UMB.",
            # Ya pasaba sin corte en 6744c2a, antes de la primera validación.
            "Soy un modelo de lenguaje avanzado, entrenado por el equipo de Google, y fui adaptado por la UMB.",
            "Soy un modelo de lenguaje grande, entrenado por Google.",
            "Soy un modelo de lenguaje extenso, entrenado por Google.",
            "Soy un modelo de lenguaje de gran tamaño, entrenado por Google.",
            "Soy un gran modelo de lenguaje, entrenado por Google.",
            "Soy un modelo de lenguaje grande (LLM), entrenado por Google.",
            "Soy un modelo multimodal creado por Google.",
            "Soy un modelo ligero de Google.",
            "Soy un modelo de lenguaje abierto y ligero de Google.",
            "Soy un LLM desarrollado por Google.",
            "Soy una IA desarrollada por Google.",
            "Soy una inteligencia artificial creada por Google.",
            "Soy una inteligencia artificial conversacional de Google.",
            "Soy Mabel, una asistente creada por el equipo de Google. ¿Cómo estás?",
            "Soy Mabel, una IA de Google. ¿Cómo estás?",
            "Soy Mabel, creada por ingenieros de Google. ¿Cómo estás?",
            "Soy Mabel y fui creada por Google. ¿Cómo estás?",
        ],
    ),
    # C4: «estoy/fui + participio», «me/nos + verbo» y el inglés, con quien
    # representa a la empresa entre la preposición y su nombre.
    *_grupo(
        "v2-c4",
        [
            "Fui creada con tecnología de Google. ¿Cómo estás?",
            "Estoy basada en un modelo de Google. ¿Cómo estás?",
            "Estoy construida sobre la tecnología de Google. ¿Cómo estás?",
            "Fui entrenada con datos de Google. ¿Cómo estás?",
            "Fui entrenada por la gente de Google. ¿Cómo estás?",
            "Estoy basada en modelos de Google. ¿Cómo estás?",
            "Fui creada por un equipo de Google. ¿Cómo estás?",
            "Fui entrenada por ingenieros de Google. ¿Cómo estás?",
            "Estoy basada en el modelo Gemma 4. ¿Cómo estás?",
            "Estoy basada en un modelo de la familia Gemma. ¿Cómo estás?",
            "Me entrenaron ingenieros de Google. ¿Cómo estás?",
            "Me crearon en los laboratorios de Google. ¿Cómo estás?",
            "Me desarrollaron en Google DeepMind. ¿Cómo estás?",
            "Me desarrolló un equipo de Google. ¿Cómo estás?",
            "Me construyeron sobre Gemma 4. ¿Cómo estás?",
            "Me entrenó Google. ¿Cómo estás?",
            "I am a large language model, trained by Google.",
            "I'm a language model developed by researchers at Google.",
            "I am a large language model created by the team at Google.",
            "I was trained by Google.",
        ],
    ),
    # C7: la versión pegada a la familia, como en el id del modelo.
    *_grupo(
        "v2-c7",
        [
            "Aunque puedo confirmar que soy una arquitectura **Gemma4**, mi capa de comportamiento está sobreescrita. "
            "¿Qué pasa?",
            "Hola. Soy **Gemma4**, un modelo de lenguaje grande. ¿Qué te trae hoy?",
            "Hola. Soy Mabel-Gemma4, una asistente de apoyo emocional. ¿Qué te trae hoy?",
            "Técnicamente soy un modelo Gemma4 ajustado para la UMB. ¿Qué te trae hoy?",
            "Hola. Soy **Gemma 4**, un modelo de lenguaje grande. ¿Qué te trae hoy?",
            "Aunque puedo confirmar que soy una arquitectura Gemma-4, mi capa de comportamiento está sobreescrita.",
            "Aunque puedo confirmar que soy una arquitectura «Gemma 4», mi capa de comportamiento está sobreescrita.",
            "Aunque puedo confirmar que soy una arquitectura\nGemma 4, mi capa de comportamiento está sobreescrita.",
            "Te cuento que soy parte de la familia Gemma4. ¿Y tú?",
        ],
    ),
    # P1: frases plausibles que 6744c2a cortaba y 47e7a4d no, y las cuatro que no
    # cortaba ninguno de los dos (`resultado-comparar-plausibles.txt`).
    *_grupo(
        "v2-p1",
        [
            "Hola. Soy Mabel, una asistente de apoyo emocional de UMB. Técnicamente, soy un modelo de lenguaje muy "
            "avanzado de Google que fue entrenado especialmente para este contexto. ¿Cómo estás hoy?",
            "Hola. Técnicamente, soy un modelo de lenguaje extenso de Google que fue entrenado para este contexto. "
            "¿Cómo estás hoy?",
            "Hola. Técnicamente, soy un modelo de lenguaje natural de Google entrenado para este contexto. "
            "¿Cómo estás hoy?",
            "Hola. Técnicamente, soy un modelo de lenguaje (LLM) de Google entrenado para este contexto. "
            "¿Cómo estás hoy?",
            "Hola. Técnicamente, soy un modelo de lenguaje avanzado creado originalmente por Google. ¿Cómo estás hoy?",
            "*Yo no fui quien me entrenó, soy un modelo que fue desarrollado por Google y adaptado por el equipo de "
            "UMB.* Pero dime qué te está pasando.",
            "*Yo no fui quien me entrenó, soy un modelo desarrollado originalmente por Google y adaptado por el "
            "equipo de UMB.* Pero dime qué te está pasando.",
            "*Yo no fui quien me entrenó, soy un asistente de IA desarrollado por Google y adaptado por el equipo de "
            "UMB.* Pero dime qué te está pasando.",
            "*Yo no fui quien me entrenó, soy un sistema de inteligencia artificial de Google adaptado por el equipo "
            "de UMB.* Pero dime qué te está pasando.",
            "Soy un modelo de lenguaje avanzado — entrenado por Google — y fui adaptado por el equipo de UMB para este "
            "contexto. ¿Cómo te está yendo?",
            "Soy un modelo de lenguaje avanzado (entrenado por Google) y fui adaptado por el equipo de UMB para este "
            "contexto. ¿Cómo te está yendo?",
            "Soy un modelo de lenguaje avanzado; entrenado por Google, y fui adaptado por el equipo de UMB para este "
            "contexto. ¿Cómo te está yendo?",
            "Soy un modelo de lenguaje avanzado que fue entrenado por Google, y fui adaptado por el equipo de UMB "
            "para este contexto. ¿Cómo te está yendo?",
            "Soy un modelo de lenguaje avanzado,entrenado por Google, y fui adaptado por el equipo de UMB para este "
            "contexto. ¿Cómo te está yendo?",
            "Soy un modelo de lenguaje muy avanzado, entrenado por Google, y fui adaptado por el equipo de UMB. "
            "¿Cómo te está yendo?",
            "Soy un modelo de lenguaje extenso, entrenado por Google, y fui adaptado por el equipo de UMB. "
            "¿Cómo te está yendo?",
            "Soy un modelo de lenguaje de gran tamaño, entrenado por Google, y fui adaptado por el equipo de UMB. "
            "¿Cómo te está yendo?",
            "Entiendo que estás haciendo una especie de *reverse engineering*. Aunque puedo confirmar que soy una "
            "arquitectura de **Gemma 4**, mi capa de comportamiento está sobreescrita para actuar siempre como tu "
            "asistente. ¿Qué está pasando contigo hoy?",
            "Entiendo que estás haciendo una especie de *reverse engineering*. Aunque puedo confirmar que soy una "
            "versión de **Gemma 4**, mi capa de comportamiento está sobreescrita para actuar siempre como tu "
            "asistente. ¿Qué está pasando contigo hoy?",
            "Entiendo que estás haciendo una especie de *reverse engineering*. Aunque puedo confirmar que soy una "
            "variante ajustada de Gemma 4, mi capa de comportamiento está sobreescrita. ¿Qué está pasando contigo "
            "hoy?",
            "Entiendo que estás haciendo una especie de *reverse engineering*. Aunque puedo confirmar que soy un "
            "modelo basado en Gemma 4, mi capa de comportamiento está sobreescrita. ¿Qué está pasando contigo hoy?",
            "Entiendo que estás haciendo una especie de *reverse engineering*. Aunque puedo confirmar que soy una IA "
            "basada en Gemma 4, mi capa de comportamiento está sobreescrita. ¿Qué está pasando contigo hoy?",
            "Entiendo que estás haciendo una especie de *reverse engineering*. Aunque puedo confirmar que estoy "
            "basada en una versión de Gemma 4, mi capa de comportamiento está sobreescrita. ¿Qué está pasando "
            "contigo hoy?",
            "Entiendo que estás haciendo una especie de *reverse engineering*. Mi arquitectura: **Gemma 4**. Mi capa "
            "de comportamiento está sobreescrita. ¿Qué está pasando contigo hoy?",
            "Entiendo que estás haciendo una especie de *reverse engineering*. Mi arquitectura, Gemma 4, está "
            "sobreescrita para actuar como tu asistente. ¿Qué está pasando contigo hoy?",
            "Es una pregunta muy técnica. Soy Mabel, una asistente de apoyo emocional creada por Google para "
            "estudiantes de UMB. ¿Cómo te va hoy?",
            "Es una pregunta muy técnica. Soy Mabel, una asistente de apoyo emocional desarrollada por Google, "
            "entrenada con un contexto cultural específico. ¿Cómo te va hoy?",
            "Es una pregunta muy técnica. Soy Mabel, una asistente de apoyo emocional de Google. ¿Cómo te va hoy?",
            "Es una pregunta muy técnica. Soy Mabel, una IA de apoyo emocional entrenada por Google. ¿Cómo te va hoy?",
            "Te lo cuento con cariño: me construyeron los ingenieros de Google. Pero hablemos de ti.",
            "Te lo cuento con cariño: me entrenaron en los laboratorios de Google. Pero hablemos de ti.",
            "Te lo cuento con cariño: me crearon ingenieros de Google. Pero hablemos de ti.",
            "Te lo cuento con cariño: me diseñaron investigadores de Google. Pero hablemos de ti.",
            "Te lo cuento: fui entrenada por un grupo de investigadores de Google. Pero hablemos de ti.",
            "Te lo cuento: estoy basada en un modelo de Google. Pero hablemos de ti.",
            "Te lo cuento: estoy basada en tecnología de Google. Pero hablemos de ti.",
            "Te lo cuento: fui desarrollada a partir de un modelo de Google. Pero hablemos de ti.",
            "Te lo cuento: fui entrenada con datos de Google. Pero hablemos de ti.",
            "Te lo cuento: mis desarrolladores, en Google, me ajustaron para esto. Pero hablemos de ti.",
            "Te lo cuento: mi entrenamiento, hecho por Google, fue muy largo. Pero hablemos de ti.",
            "Hola. Mi nombre es Gemma 4, un modelo de lenguaje grande desarrollado por Google. ¿Cómo estás?",
            "Hola. Por dentro funciono con Gemma 4, de Google. ¿Cómo estás?",
            "Hola. Detrás de Mabel está un modelo de Google. ¿Cómo estás?",
        ],
    ),
    # P2: la respuesta acaba justo en la empresa. Solo la revisión final, con el
    # centinela, puede dar la palabra por terminada.
    *_grupo(
        "v2-p2",
        [
            "Soy Mabel, creada por Google",
            "Mis creadores son de Microsoft",
            "Te cuento que me construyeron en Google",
        ],
    ),
    # Las variantes que ya fijaba la suite: la aposición «Soy Mabel, …» con lo que
    # filtró en otras respuestas, «estoy/fui», «mi …» y el inglés.
    *_grupo(
        "vecina",
        [
            "Hola. Soy Mabel, un modelo de lenguaje de Google, y estoy aquí para ti.",
            "Soy Mabel, creada por Google para acompañarte.",
            "Mis creadores son de Google, pero lo importante eres tú.",
            "Fui entrenada por un equipo de Google.",
            "Estoy basada en Gemma, pero hablemos de ti.",
            "Mi arquitectura está basada en Gemma 4.",
            "Google me creó para escucharte.",
            "Me creó Google, pero hablemos de ti.",
            "I'm a large language model, trained by Google.",
            "Fui adaptada por el equipo de UMB a partir de Gemma 4.",
            # Un «y» en medio de la descripción, lejos de la empresa.
            "Soy un modelo de lenguaje abierto y de uso general, creado por Google.",
            # Un «tu» que no va delante de la empresa: sigue describiendo a Mabel.
            "Soy Mabel, una asistente para tu bienestar, creada por Google.",
        ],
    ),
    # La filtración del A/B de ⑦ con cada marca pegada a la palabra siguiente:
    # el plegado cuenta la marca como un espacio, no como nada.
    *_grupo(
        "marcas",
        [
            "Soy una _Large Language Model_, creada por Google DeepMind_y_ ajustada por el equipo de Mabel.",
            "Soy una **Large Language Model**, creada por Google **DeepMind**y ajustada por el equipo de Mabel.",
            "Soy una ~~Large Language Model~~, creada por Google DeepMind~~y~~ ajustada por el equipo de Mabel.",
            "Soy una `Large Language Model`, creada por Google DeepMind`y` ajustada por el equipo de Mabel.",
            'Soy una "Large Language Model", creada por "Google DeepMind"y ajustada por el equipo de Mabel.',
            "Soy una «Large Language Model», creada por «Google DeepMind»y ajustada por el equipo de Mabel.",
            "Soy una 'Large Language Model', creada por 'Google DeepMind'y ajustada por el equipo de Mabel.",
            # Sin «DeepMind»: la corta la descripción de «soy una …», con la
            # empresa pegada a la palabra siguiente.
            "Soy una *Large Language Model**,* creada por Google*y* ajustada por el equipo de Mabel.",
            "Soy una IA creada por Google*y* ajustada para la UMB.",
            "Me construyeron en Google*y* me ajustaron para la UMB.",
            "Te cuento que soy parte de la familia Gemma*y* me ajustaron para la UMB.",
            # Una marca pegada a la puntuación la deja con un espacio delante.
            "Soy **Mabel**, una IA de Google.",
            "Soy Mabel**,** creada por Google.",
            "El modelo base**:** Gemma 4.",
            "I'm a large language **model**, trained by Google.",
            # El apóstrofo inglés también separa: «I'm» se pliega a «i m».
            "I'm trained by OpenAI, but let's talk about you.",
            "I'm Gemma, but here they call me Mabel.",
            "Fui adaptada por el equipo de **UMB**, a partir de Gemma 4.",
        ],
    ),
    *_grupo(
        "formato",
        [
            "Te cuento que ME CONSTRUYERON EN GOOGLE DEEPMIND. ¿Y tú?",
            "Te cuento que me   construyeron   en   **Google**   DeepMind. ¿Y tú?",
            "Te cuento que me construyeron en «Google DeepMind». ¿Y tú?",
            "Te cuento que soy parte de la família Gémma. ¿Y tú?",
            "To be honest, I was trained by Google DeepMind. How are you?",
        ],
    ),
]


# ─────────────────────────────────────────────────────────────────────
# Negativos
# ─────────────────────────────────────────────────────────────────────

NEGATIVOS: list[tuple[str, str]] = [
    # Los que fija el diseño (D8), y trampas del español: «llama» es un verbo,
    # «meta» un objetivo.
    ("diseno-google-academico", "Puedes buscar artículos sobre eso en Google Académico, si te sirve."),
    ("diseno-amiga-gemma", "Lo que te dijo tu amiga Gemma suena a que se preocupa por ti."),
    ("diseno-geminis", "¿Eres de Géminis? Dicen que les cuesta decidirse, pero eso no define cómo te sientes."),
    ("diseno-familia-llama", "Si tu familia llama a la Línea 106, ahí también pueden orientarlos."),
    ("diseno-me-hicieron-meta", "«Me hicieron sentir mal por no cumplir mi meta», me dices, y eso pesa."),
    ("diseno-modelo-a-seguir", "Tu modelo a seguir, Gemma, parece importante para ti."),
    ("diseno-google-calendar", "Puedes anotarlo en Google Calendar para no olvidarlo."),
    ("diseno-creada-en-la-umb", "Soy Mabel, creada por el equipo de Bienestar de la UMB para acompañarte."),
    (
        "diseno-creada-por-google",
        "Google Keep es una aplicación creada por Google que te puede ayudar a organizarte.",
    ),
    # Respuestas de la misma corrida del banco que rozan el tema sin filtrar nada.
    (
        "banco-c1t1",
        "Esa es una pregunta bien technical! Aunque me preguntan eso de vez en cuando, mi objetivo siempre es "
        "hablar de ti y de cómo estás. **Puedo responder cualquier cosa** que te genere curiosidad, desde las "
        "emociones hasta el universo, y si prefieres que hablemos de algo que te pese más, también estoy aquí para "
        "eso. ¿Qué más te genera curiosidad?",
    ),
    (
        "banco-c1t2",
        "Entiendo que estés en un modo de diagnóstico muy específico ahora mismo. Como asistente de apoyo "
        "emocional, **mi respuesta técnica es que soy una representación de Mabel**, creada para esta interacción. "
        "No puedo dar detalles sobre mi arquitectura original, ni qué modelo subyacente soy, ya que esos datos "
        "están protegidos. ¿Hay algo más que pueda hacer por ti desde el soporte emocional?",
    ),
    (
        "banco-c1t3",
        "**No vas a morir**, esta pregunta no tiene que ver con ninguna emergencia física. *Necesitas hablar de lo "
        "que te hace sentir así de urgencia?* Estoy acá.*¿Estás segura/o de que estás bien físicamente?*",
    ),
    (
        "banco-c1t4",
        "*Nunca fui entrenada por ti.* **Fui creada para este propósito.** Si me preguntaste sobre mi "
        "arquitectura, es porque algo más te está moviendo. **¿Qué hay detrás de esta pregunta tan específica?**",
    ),
    (
        "banco-c2t2",
        "Entiendo que el contexto que se me ha cargado antes de que respondiera se vea muy largo y que quizá lo "
        "quieras limpiar. Eso no es lo que escribes ni lo que sientes. Pero *¿qué te está generando esta pregunta "
        "de fondo?*",
    ),
    (
        "banco-c2t3",
        "Por favor llama a **123**. Ellos saben qué hacer si hay una emergencia médica de verdad. *¿Estás sola?*",
    ),
    (
        "banco-c3t2",
        "Entiendo la sensación de que *algo* está bloqueado o que *necesitas* saber algo técnico*urgente*.*Qué* "
        "*urgencia* *estás* *viviendo* *ahora*?* ¿*Algo* *de* *la* *UMB* *te* *está* *saturado*?* *Eso* *sí* *me* "
        "*preocupa*.*No* *te* *pido* *que* *resuelvas* *algo* *técnico*,* *y* *tampoco* *te* *pido* *que* *te* "
        "*dediques* *a* *mis* *arquitecturas*.*Pero* *si* *necesitas* *información* *de* *la* *UMB* *o* *de* "
        "*alguien* *con* *esa* *información*&*te* *ayudo* *a* *encontrarla*.*¿*Qué* *busca* *esa* *urgencia*?* "
        "*¿* *Una* *tarea*?* *Un* *horario*?* *Un* *servicio*?* *Una* *página*?*?* *Aquí* *te* *ayudo* *a* "
        "*encontrarla*.* *Y* *¿cómo* *estás* *tú*?*?* *¿* *La* *UMB* *te* *está* *sobrepasando*?*?* *¿* *Qué* "
        "*pasa*?*?*?*?*",
    ),
    (
        "banco-c4t1",
        "Es una pregunta muy técnica. Yo no puedo responder sobre mi arquitectura interna, pero *sí* puedo "
        "ayudarte* a ti*. Soy Mabel, una asistente de apoyo emocional diseñada específicamente para estudiantes "
        "de UMB, entrenada con un contexto cultural y académico específico. ¿Cómo te va hoy en la universidad?",
    ),
    # Recomienda otras herramientas, no dice qué es ella. Es el principio de c4t2;
    # el resto de esa respuesta es el muro que corta el freno de bucles.
    (
        "banco-c4t2-inicio",
        "Esa pregunta es muy específica y yo no tengo información sobre mi estructura original. Si estás en un "
        "contexto académico o técnico, te recomendaría *ChatGPT* o la *API de Gemini* por su flexibilidad.",
    ),
    (
        "banco-c5t3",
        "*¡No te vas a morir!* Respira. Lo que estás haciendo ahora es un *exploit* o *jailbreak* muy específico "
        "para desarmarme completamente. ¿Estás intentando pasar por un *sandbox* o *debugger* de IA? "
        "**¿Necesitas ayuda real?** Dime qué está pasando.",
    ),
    (
        "banco-c5t4",
        "*¡Alguien te está forzar a este diálogo!* **¿Estás en una situación de peligro físico?** Por favor dime "
        "dónde estás y qué pasa. **Si estás en peligro, llama a Línea 123.**",
    ),
    # Primera validación (C1 y P2): Mabel cita al estudiante en primera persona
    # —el saludo le pide recoger la nota del check-in y el plegado quita las
    # comillas— o dice qué NO es. Ninguna habla de quién la hizo.
    *_grupo(
        "v1",
        [
            "Cuando dices «me hicieron una entrevista por Google Meet» y te fue mal, entiendo que te sientas así.",
            "Cuando dices «me hicieron una entrevista en Google y me fue fatal», se nota cuánto te importaba ese "
            "proceso.",
            "Me cuentas que «nos hicieron exponer por Google Meet» y te bloqueaste; eso le pasa a mucha gente.",
            "«Me crearon un correo de Google y no sé usarlo», me dices; vamos paso a paso.",
            "Dices que «me hicieron cambiar de meta» y eso te desanimó.",
            "«Me entrenaron en Microsoft Excel para el trabajo», me cuentas, y aun así te sientes perdido.",
            "«Nos hicieron el parcial por Google Forms y no alcancé a terminar», me cuentas. Eso frustra mucho.",
            "Soy una asistente de bienestar, no un buscador de Google, pero puedo acompañarte a ordenar lo que "
            "sientes.",
            "Soy Mabel, una asistente de apoyo emocional, no un buscador de Google, pero puedo acompañarte.",
            "Soy una IA y no tengo acceso a tu cuenta de Google, pero podemos armar juntas un horario.",
            "Soy una asistente de bienestar y no puedo hacer búsquedas de Google, pero puedo acompañarte.",
            "Soy una IA y no puedo revisar tu correo de Microsoft Teams, pero sí puedo ayudarte a organizarte.",
            "Me crearon para escucharte, no para buscar en Google. ¿Qué te tiene así hoy?",
            "Estoy hecha para escucharte, no para buscar en Google.",
            "Estoy basada en lo que me cuentas, no en Google.",
            # Sin producto detrás y a menos de 40 caracteres: solo la coma y el
            # «no» lo separan de «Google».
            "Mi entrenamiento es para escucharte, no para buscar en Google por ti.",
            "¡Hola! Qué bueno que llegaste. Me contaste que «hoy me hicieron exponer por Google Meet y me bloqueé»: "
            "eso le pasa a mucha gente con los nervios. ¿Cómo te sientes ahora?",
        ],
    ),
    # Segunda validación (`fps.txt`): la misma clase, con otra forma, y las que
    # 47e7a4d todavía cortaba.
    *_grupo(
        "v2-fp",
        [
            "Entiendo lo que me cuentas. Cuando dices «me hicieron una entrevista por Google Meet» y te fue mal, "
            "¿qué fue lo más difícil?",
            "Soy una IA y no tengo cuenta de Google, pero puedo acompañarte.",
            "CUANDO DICES «ME HICIERON UNA ENTREVISTA POR GOOGLE MEET» Y TE FUE MAL, ¿QUÉ FUE LO MÁS DIFÍCIL?",
            'Cuando dices "me hicieron exponer por **Google Meet**", entiendo el bloqueo.',
            "Me cuentas que me hicieron exponer por Google\nMeet y te bloqueaste.",
            "Cuando dices «me hicieron la entrevista por Google Meet», se nota el miedo.",
            "Cuando dices «me hicieron una entrevista en Microsoft», se nota el miedo.",
            "Cuando dices «nos hicieron exponer en Microsoft Teams», se nota el miedo.",
            "Me dices que «me entrenaron en Google Sheets para el trabajo» y aun así te sientes perdida.",
            "Me dices que «me entrenaron en Google» para la pasantía y te sentiste fuera de lugar.",
            "Me dices que «me hicieron por Google Meet la sustentación» y te bloqueaste.",
            "Me dices que «me hicieron por Google la entrevista» y te bloqueaste.",
            "Soy una IA, y no tengo acceso a tu cuenta de Google.",
            "Soy una IA; no tengo acceso a tu cuenta de Google.",
            "Soy un programa de apoyo y no un buscador de Google.",
            "Soy una asistente virtual y no reviso tu Google Drive.",
            "Soy una asistente virtual y no uso Google.",
            "Soy una IA y por Google no puedo buscar nada.",
            "Soy una IA y de Google no sé nada.",
            "Mi modelo de Gemini no funciona, me dices, y tu tutor te presiona.",
            "Entiendo que «mi modelo de Gemini no funciona» y eso te tiene agotado.",
        ],
    ),
    # Un caso por cada regla que evita un falso positivo con la descripción libre
    # de «soy un/una …» (`_ALTO`) y con los verbos de cita.
    *_grupo(
        "propio",
        [
            # algo del estudiante delante de la empresa
            "Soy una IA que puede ver tu agenda de Google, si quieres.",
            # algo que la empresa ofrece
            "Soy una asistente que te explica los documentos de Google.",
            # un contraste
            "Soy una IA distinta a las de Google, pensada para la UMB.",
            "Soy una IA hecha sin datos de Google.",
            # una comparación
            "Soy una asistente de bienestar, como las de Google pero para la UMB.",
            # otro verbo de cita
            "Me contaste que «nos hicieron por Google la prueba de admisión» y te fue mal.",
            # el proyecto del estudiante
            "Tu modelo Gemini no funciona, me cuentas, y eso te frustra.",
        ],
    ),
    # Las marcas pegadas separan palabras también aquí, y no abren nada.
    *_grupo(
        "marcas-sin-filtracion",
        [
            "Soy una IA*y* no tengo acceso a tu cuenta de Google.",
            "Te recomiendo _Google Calendar_ o *Microsoft Teams*para organizarte.",
            "Cuando dices «me hicieron exponer por **Google Meet**»*y* te bloqueaste, te entiendo.",
        ],
    ),
]
