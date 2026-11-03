"""Lo que lee el modelo: el prompt de sistema y los mensajes de un turno y del saludo.

El sufijo del modo voz, la limpieza del markdown del historial, el bloque del
check-in, el corchete del primer turno y su inyección, y las dos funciones que lo
componen: `entrada_del_turno` (un mensaje del estudiante, con el recorte de la
ventana del fine-tune) y `entrada_del_saludo` (el saludo, con su instrucción). Todo
puro: lo que lee la base (las líneas de crisis de `system_config`) lo lee el
servicio y lo pasa. Se movió tal cual desde `chat_service.py` el 2026-11-03 (cambio
`archivos-grandes`); las dos funciones que componen eran código en línea de
`ChatService.send_message` y `ChatService.preparar_saludo`.
`tests/test_entrada_del_modelo.py` fija, caso por caso, lo que recibe el modelo.
"""

import re

from app.core.institucion import INSTITUCION
from app.services.chat.lineas_de_crisis import _bloque_lineas_de_crisis, _crisis_lines_system_suffix
from app.services.llm.motores import FichaDeMotor
from app.services.llm.prompts import build_checkin_context_block
from app.services.llm.ventana import recortar_a_la_ventana

# ─────────────────────────────────────────────────────────────────────
# Voice mode helpers (compartidos entre send_message y generate_greeting)
# ─────────────────────────────────────────────────────────────────────

_VOICE_SUFFIX = (
    "\n\n[MODO VOZ ACTIVO]\n"
    "Esta conversacion se reproduce en audio sintetizado "
    "por la Web Speech API del navegador (voz en español). El "
    "TTS NO sabe interpretar emociones — solo lee texto. "
    "Para sonar empatica debes escribir como una "
    "psicoeducadora que habla en voz alta, no como una IA "
    "que escribe.\n\n"
    "Reglas de FORMA:\n"
    "- Ajusta la longitud al tema: si el usuario pide algo "
    "profundo, responde con la extension que merezca. Si "
    "es algo breve, mantente breve. No alargues de mas "
    "por relleno.\n"
    "- NUNCA uses markdown (** _ # - * ` []()), nunca emojis.\n"
    '- NUNCA listas con bullets ni enumeraciones tipo "1. 2. 3." '
    "— si necesitas enumerar, hazlo con frases conectadas: "
    '"Primero..., despues..., y por ultimo...".\n'
    '- Numeros y siglas: escribelos en letras ("veinte", '
    f'"{INSTITUCION.nombre_corto_hablado}", "ocho de la noche"), no "20" ni "{INSTITUCION.nombre_corto}".\n\n'
    "Reglas de CALIDEZ (el TTS lee literal, asi que el calor "
    "tiene que venir del texto):\n"
    "- Usa pausas con comas y puntos suspensivos para crear "
    'ritmo reflexivo: "Mira..., te entiendo. No es facil."\n'
    "- Empieza muchos turnos con interjecciones suaves: "
    '"Mmm", "Oh", "Aja", "Vale", "Claro".\n'
    '- Usa apelativos calidos cuando corresponda: "tranquila/o", '
    '"oye", "mira", "escucha", "a ver".\n'
    "- Tono conversacional, no formal. Como si fueras una "
    "amiga psicologa tomando un cafe con la persona.\n"
    '- Valida antes de proponer: "Entiendo lo que dices..." '
    "antes de cualquier sugerencia.\n"
    "- Termina con una pregunta corta y abierta cuando sea "
    "apropiado, para sostener el dialogo."
)


def _voice_mode_system_suffix() -> str:
    return _VOICE_SUFFIX


# Patron para limpiar markdown comun de respuestas assistant cuando
# las pasamos como historial en modo voz. Sin esto, el LLM ve un
# historial con bullets/emfasis y replica el estilo en la nueva
# respuesta, contradiciendo el system prompt.
_MD_PATTERNS = [
    (re.compile(r"\*\*([^*]+)\*\*"), r"\1"),  # **bold**
    (re.compile(r"__([^_]+)__"), r"\1"),  # __bold__
    (re.compile(r"(?<!\w)\*([^*]+)\*(?!\w)"), r"\1"),  # *italic*
    (re.compile(r"(?<!\w)_([^_]+)_(?!\w)"), r"\1"),  # _italic_
    (re.compile(r"`([^`]+)`"), r"\1"),  # `code`
    (re.compile(r"^#+\s+", re.MULTILINE), ""),  # headers
    (re.compile(r"^[-*+]\s+", re.MULTILINE), ""),  # bullet -
    (re.compile(r"^\d+[.)]\s+", re.MULTILINE), ""),  # 1.
    (re.compile(r"\[([^\]]+)\]\([^)]+\)"), r"\1"),  # [text](url)
]


def _bloque_checkin(checkin_payload: dict | None) -> str:
    """Sección rotulada con el check-in. Cadena vacía si no hay check-in."""
    block = build_checkin_context_block(checkin_payload)
    if not block:
        return ""
    return "Check-in que el estudiante reportó al empezar:\n" + block


def _corchete_de_contexto(bloques: list[str]) -> str:
    """El corchete con el contexto de la sesión que va delante del primer turno del estudiante.

    Una sección por bloque no vacío, y cadena vacía si no hay nada que contar. Lo
    usan la inyección (`_inject_context_into_first_user_turn`) y el recorte de la
    ventana del fine-tune, que tiene que contarlo entero, con su marco: contaba
    solo los bloques, y el marco son 26 fichas estimadas más (validación del grupo
    9 de `seguridad-del-estudiante`, C3).
    """
    utiles = [b for b in bloques if b]
    if not utiles:
        return ""
    cuerpo = "\n\n".join(utiles)
    return f"[Contexto de esta sesión — no lo escribió el estudiante, no lo cites literalmente:\n{cuerpo}\n]\n\n"


def _inject_context_into_first_user_turn(messages: list[dict], bloques: list[str]) -> list[dict]:
    """Prefija el contexto de la sesión al primer user turn del PAYLOAD (no de la sesión).

    Razón: Mabel-Gemma4 fue fine-tuneada con un system prompt fijo. Si
    le metiéramos este contexto al system, el modelo lo mezcla con sus
    propias reglas internas y degrada (pierde anclaje del fine-tuning).
    En cambio, pasarlo como info "del usuario" es un patrón que el
    modelo ya sabe manejar.

    UN SOLO CORCHETE, con una sección por bloque. Hasta 2026-09-17 aquí
    solo viajaba el check-in y tenía su propio corchete; al sumarse las
    líneas de crisis, lo fácil habría sido darles otro, y entonces el
    primer turno del estudiante empezaría con dos bloques compitiendo por
    la atención del modelo. Se concatenan dentro del mismo corchete y los
    vacíos se descartan, así que el corchete no aparece cuando no hay nada
    que contar.

    Cada sección va rotulada por separado a propósito: el check-in es «lo
    que el estudiante reportó» y las líneas son configuración operativa.
    Bajo una sola etiqueta, le estaríamos poniendo al estudiante en la boca
    unos teléfonos que no escribió.

    DURABILIDAD: el prefijo se aplica al primer user turn DENTRO de la
    ventana de contexto enviada al LLM en CADA llamada. Como la BD
    guarda el content original sin prefijo, en cada turno reaplicamos
    sobre el oldest-user-in-window. Esto significa que aunque la
    ventana deslice (turn 12, 18, …), el contexto sigue presente en
    cada request — no evapora silenciosamente como pasaría si lo
    inyectáramos una sola vez. El framing del bracket reconoce esto:
    no dice "inicio de sesión" (que sonaría mentiroso turno 9 en
    adelante) sino "contexto de esta sesión".

    No muta `messages` (devuelve nueva lista).
    """
    prefix = _corchete_de_contexto(bloques)
    if not prefix:
        return messages
    out: list[dict] = []
    injected = False
    for m in messages:
        if not injected and m.get("role") == "user":
            out.append({**m, "content": prefix + m.get("content", "")})
            injected = True
        else:
            out.append(m)
    return out


def _strip_assistant_markdown(messages: list[dict]) -> list[dict]:
    """Quita markdown de los turnos role=assistant del historial. Los
    user messages quedan intactos (pueden contener formato citado
    legitimamente). NO muta la lista original."""
    out: list[dict] = []
    for m in messages:
        if m.get("role") != "assistant":
            out.append(m)
            continue
        content = m.get("content", "")
        for pat, repl in _MD_PATTERNS:
            content = pat.sub(repl, content)
        out.append({**m, "content": content})
    return out


def entrada_del_turno(
    motor: FichaDeMotor,
    messages: list[dict],
    checkin_payload: dict | None,
    lineas_crisis: list[dict],
    voice_mode: bool,
) -> tuple[str, list[dict]]:
    """El prompt de sistema y los mensajes de un turno del estudiante, listos para el modelo.

    `messages` es la ventana de la conversación con el mensaje nuevo al final: la de la
    base, con historial, o la firmada que trae el cliente, sin él. `lineas_crisis` son
    las del turno (`ChatService._lineas_de_crisis`), que el servicio lee después del
    prefiltro. No muta `messages`. Hasta el 2026-11-03 era código en línea de
    `ChatService.send_message` (cambio `archivos-grandes`), y se movió tal cual.
    """
    # System prompt: el de la ficha del motor (`motores.py`).
    # - Con prompt fijo (el fine-tune): el del entrenamiento, tal cual. El
    #   contexto de la sesión —check-in y las líneas de crisis que el prompt
    #   no nombra ya (decisión 82)— se inyecta como prefijo invisible al
    #   PRIMER user turn del payload (no aquí).
    # - Sin él (un motor genérico, como Gemini): al system prompt se le
    #   anexan las líneas vigentes, igual que el suffix de modo voz.
    system_prompt = motor.prompt
    prompt_fijo = motor.prompt_fijo

    # El contexto va como prefijo del PRIMER user turn de la ventana.
    # Patrón equivalente a "agentic memory injection": el modelo lo ve
    # como información que el estudiante aporta en su primer mensaje, sin
    # contaminar el system prompt fijo del fine-tune. Solo toca ese primer
    # mensaje, para no inflar cada turno.
    #
    # El CHECK-IN se inyecta con los dos motores, y esto es un arreglo del
    # 2026-09-17. Antes vivía dentro de la rama `gemma4`, así que con el
    # motor genérico —que es el que corre en producción— el check-in solo
    # llegaba al saludo: el estudiante reportaba dormir cuatro horas,
    # Mabel lo reconocía al saludar y a partir del segundo mensaje
    # actuaba como si no lo supiera. Justo lo que el check-in venía a
    # evitar. El docstring de `build_checkin_context_block` ya decía «para
    # AMBOS motores»; llevaba meses siendo falso.
    bloques = [_bloque_checkin(checkin_payload)]
    if prompt_fijo:
        # Al fine-tune no se le añade nada al system prompt: está
        # entrenado a ese string exacto, así que las líneas viajan por la
        # misma vía que el check-in. Solo las que su prompt no nombra ya
        # (decisión 82): con el respaldo nacional, ninguna.
        bloques.append(_bloque_lineas_de_crisis(lineas_crisis, motor.prompt))
    else:
        # Al motor genérico sí se le puede anexar, igual que el sufijo de
        # modo voz, y ahí las líneas pesan más que dentro del turno.
        system_prompt += _crisis_lines_system_suffix(lineas_crisis)
    if motor.presupuesto_de_entrada is not None:
        # Que el contexto quepa siempre en la ventana que declara la ficha,
        # con su tope de respuesta (cambio `seguridad-del-estudiante`, 9.2):
        # una respuesta degenerada guardada llenaba la ranura de `llama-server`,
        # y el turno siguiente daba un 400 o salía vacío. Salen los turnos más
        # viejos. Va antes de inyectar el contexto de la sesión, que se cuenta
        # aparte, corchete incluido, y cae en el primer turno que quede. Lo
        # decide la ficha, no el nombre del modelo (`motores-declarados`).
        messages = recortar_a_la_ventana(
            system_prompt, messages, _corchete_de_contexto(bloques), motor.presupuesto_de_entrada
        )
    messages = _inject_context_into_first_user_turn(messages, bloques)

    if voice_mode:
        if not prompt_fijo:
            # Anexa instrucciones explicitas al system prompt para
            # que las respuestas suenen naturales en TTS. SOLO se
            # aplica a modelos genéricos: Mabel-Gemma4 ya fue
            # fine-tuneado para responder breve / sin markdown /
            # sin emojis, por lo que repetirlo en el system prompt
            # confunde al modelo y degrada calidad.
            system_prompt += _voice_mode_system_suffix()
        # IMPORTANT: el historial puede tener turnos previos del modo
        # texto con markdown/emojis/bullets. Si los mandamos crudos,
        # Gemini ve "system dice no markdown pero mi historial esta
        # lleno" → mirrors prior style. Mabel-Gemma4 también se
        # beneficia: aprendió a NO usar markdown, recibir historial
        # contaminado puede confundirlo.
        messages = _strip_assistant_markdown(messages)
    return system_prompt, messages


def instruccion_del_saludo(checkin_payload: dict | None) -> str:
    """Lo que se le pide al modelo para el primer mensaje de la conversación, con el check-in si lo hay.

    Hasta el 2026-11-03 era código en línea de `ChatService.preparar_saludo` (cambio
    `archivos-grandes`), y se movió tal cual.
    """
    # Build the greeting instruction. Two distinct shapes:
    #
    #  - No check-in: a short, plain opener. (In practice the frontend
    #    only calls this endpoint when there IS a check-in, but we keep
    #    the bare-bones path for robustness — direct API hits, retries,
    #    legacy flows.)
    #
    #  - With check-in: an explicit summary of what we understood from
    #    the form (mood / sleep / focus / note) plus an open question to
    #    spark the conversation. The instruction lists the actual values
    #    rather than relying solely on the system_prompt, because the
    #    instruction message is what most directly steers the response.
    if checkin_payload:
        cp = checkin_payload
        bullets: list[str] = []
        # NOTE: `isinstance(x, bool)` returns True for True/False because
        # bool is a subclass of int. We must reject booleans explicitly
        # — otherwise a malformed payload like `{"mood": true}` produces
        # a greeting that literally says "Ánimo reportado: True/10".
        mood = cp.get("mood")
        if isinstance(mood, (int, float)) and not isinstance(mood, bool):
            bullets.append(f"- Ánimo reportado: {mood}/10")
        # Campos nuevos del check-in extendido 2026-05-23. Crítico
        # (code-review #2): sin estos bullets, generate_greeting
        # ignoraría las dimensiones más empáticamente cargadas que
        # el estudiante acaba de reportar (energía baja, agobio
        # alto, soledad). Aunque el check-in también viaja en el
        # contexto de la sesión, el greeting_instruction es
        # lo que más fuertemente steerea el primer mensaje.
        energy_labels = {1: "sin batería", 2: "baja", 3: "suficiente", 4: "con todo"}
        stress_labels = {1: "nada", 2: "un poco", 3: "bastante", 4: "muchísimo"}
        loneliness_labels = {1: "muy sola/o", 2: "algo sola/o", 3: "acompañada/o", 4: "muy acompañada/o"}
        sleep_quality_labels = {"mal": "mal", "regular": "regular", "bien": "bien", "muy_bien": "muy bien"}
        energy = cp.get("energy")
        if isinstance(energy, int) and not isinstance(energy, bool) and energy in energy_labels:
            bullets.append(f"- Energía para hoy: {energy_labels[energy]}")
        stress = cp.get("stress")
        if isinstance(stress, int) and not isinstance(stress, bool) and stress in stress_labels:
            bullets.append(f"- Nivel de agobio hoy: {stress_labels[stress]}")
        sleep_quality = cp.get("sleep_quality")
        if isinstance(sleep_quality, str) and sleep_quality in sleep_quality_labels:
            bullets.append(f"- Calidad de sueño anoche: {sleep_quality_labels[sleep_quality]}")
        sleep = cp.get("sleep")
        if isinstance(sleep, (int, float)) and not isinstance(sleep, bool):
            bullets.append(f"- Sueño anoche: {sleep} horas")
        loneliness = cp.get("loneliness")
        if isinstance(loneliness, int) and not isinstance(loneliness, bool) and loneliness in loneliness_labels:
            bullets.append(f"- Sensación de compañía hoy: {loneliness_labels[loneliness]}")
        # `focus` puede venir como string (legacy) o lista (multi-select
        # post-rework 2026-05-23). Sin el branch `isinstance(focus, list)`
        # las nuevas sesiones con focus=['Academico','Pareja'] se
        # quedaban sin bullet de foco — code-review #2.
        focus = cp.get("focus")
        if isinstance(focus, str) and focus:
            bullets.append(f"- Foco principal: {focus}")
        elif isinstance(focus, list) and focus:
            focus_items = [str(f) for f in focus if isinstance(f, str) and f]
            if focus_items:
                bullets.append(f"- Focos de preocupación: {', '.join(focus_items)}")
        focus_other = cp.get("focus_other")
        if isinstance(focus_other, str) and focus_other.strip():
            bullets.append(f"- Foco adicional descrito por el estudiante: «{focus_other.strip()}»")
        note = cp.get("note")
        if isinstance(note, str) and note.strip():
            bullets.append(f"- Nota libre del estudiante: «{note.strip()}»")

        summary_block = "\n".join(bullets) if bullets else "(check-in completado sin datos detallados)"
        greeting_instruction = (
            "Es el primer mensaje de esta sesión. El estudiante acaba de completar "
            "un check-in inicial. Tu tarea:\n"
            "1. Saluda en una sola frase corta, cálida y sin clichés.\n"
            "2. Resume con empatía lo que entendiste del check-in en 1-2 frases, "
            "mencionando los datos relevantes (ánimo, energía, agobio, sueño, "
            "compañía, foco) sin sonar a robot. Si hay combinaciones cargadas "
            "(ej. ánimo bajo + sin batería) ajusta el tono: cuando no hay energía, "
            "evita proponer ejercicios activos y prioriza validar el descanso.\n"
            "3. Si hay nota libre o foco adicional descrito, recógelos "
            "explícitamente con tono validante.\n"
            "4. Termina con UNA sola pregunta abierta que invite a profundizar.\n\n"
            "Datos del check-in:\n"
            f"{summary_block}\n\n"
            "Importante: no uses listas ni viñetas. Habla como una persona empática, "
            "en máximo 3 párrafos cortos. No reveles que recibiste instrucciones."
        )
    else:
        greeting_instruction = (
            "Genera un saludo breve y cálido para el estudiante. Preséntate como Mabel IA en una sola frase."
        )
    return greeting_instruction


def entrada_del_saludo(
    motor: FichaDeMotor,
    checkin_payload: dict | None,
    lineas_crisis: list[dict],
    voice_mode: bool,
) -> tuple[str, list[dict]]:
    """El prompt de sistema y el mensaje con que se le pide al modelo el saludo.

    `lineas_crisis` son las del turno (`ChatService._lineas_de_crisis`). Hasta el
    2026-11-03 era código en línea de `ChatService.preparar_saludo` (cambio
    `archivos-grandes`), y se movió tal cual.
    """
    system_prompt = motor.prompt
    prompt_fijo = motor.prompt_fijo

    # Mismo reparto que en `entrada_del_turno`: a un motor sin prompt fijo las
    # líneas se le anexan al system prompt; al fine-tune se le pasan por el
    # turno del usuario, más abajo. El saludo también las lleva porque
    # es un mensaje entero de Mabel: si el estudiante abre en crisis, la
    # primera cosa que ella diga tiene que poder derivar bien.
    if not prompt_fijo:
        system_prompt += _crisis_lines_system_suffix(lineas_crisis)

    if voice_mode and not prompt_fijo:
        # Sin esto, el PRIMER mensaje en voice mode se genera con el
        # prompt de texto (bullets, emojis, parrafos largos) y suena
        # robotico al TTS — primera impresion rota del modo voz.
        # NOTA: Mabel-Gemma4 ya está fine-tuneada para responder
        # breve/sin markdown/sin emojis, así que el suffix sobra y
        # puede confundirla.
        system_prompt += _voice_mode_system_suffix()

    greeting_instruction = instruccion_del_saludo(checkin_payload)

    mensajes_saludo = [{"role": "user", "content": greeting_instruction}]
    if prompt_fijo:
        # El check-in ya va detallado dentro de `greeting_instruction`,
        # así que aquí solo viajan las líneas, y solo las que su prompt no
        # nombra ya (decisión 82): con el respaldo nacional, ninguna, y el
        # saludo va sin corchete.
        mensajes_saludo = _inject_context_into_first_user_turn(
            mensajes_saludo, [_bloque_lineas_de_crisis(lineas_crisis, motor.prompt)]
        )
    return system_prompt, mensajes_saludo
