-- Escribe en producción el vocabulario de riesgo definitivo (cambio
-- `deteccion-en-dos-capas`, decisión 20 del PO: un solo SQL, al final).
--
-- Por qué. Producción detecta con las 17 claves de la migración 010. La primera
-- capa de la detección de riesgo (decisión 21) es léxica y la gobierna
-- `system_config.safety_keywords`; esta lista es la medida en
-- `docs/MEDICION_DOS_CAPAS_2026-10-17.md`: las 17 de producción, la propuesta del
-- cambio `seguridad-del-estudiante` y la vuelta de erratas y familias de B1
-- (73 claves). En total, 233 claves, todas críticas. Huella de la
-- lista (sha256 de las claves en orden, en JSON): 365f8240e549ca0c…
--
-- CUÁNDO: al final del cierre (decisión 20), y antes de que entren estudiantes: con
-- el bloqueo del estudio activo, el bloque no escribe. El PO aprobó la lista con su
-- antes, su después y sus falsos positivos el 2026-10-17 (decisión 53).
--
-- Qué hace, en un solo bloque (todo o nada):
--   1. Valida cada clave con las reglas del panel (`validate_safety_keywords`):
--      texto no vacío, en minúsculas, la marca de crítica explícita, sin repetidas
--      y al menos una crítica.
--   2. Aborta si la cuenta que firma el cambio no es de administrador. Se nombra
--      por su UUID, nunca por su correo.
--   3. Aborta si el bloqueo del estudio (`study_lock_enabled`) está activo, como el
--      panel, que no deja cambiar las claves con el estudio en marcha.
--   4. Si el vocabulario ya es este, no escribe nada: se puede repetir sin
--      duplicar la bitácora.
--   5. Escribe `value`, `updated_by` y `updated_at`.
--   6. Inserta la misma fila `change_config` que escribe el panel: actor, rol
--      `admin`, `target_type = 'system_config'` y `detail` con `key`,
--      `old_value` y `new_value`. Sin correos.
--
-- CÓMO: rellenar la constante marcada y ejecutarlo entero, de una vez (en
-- DBeaver, Alt+X).
--   - Con `ensayo CONSTANT boolean := true` no guarda nada: termina A PROPÓSITO
--     con un error que empieza por «ENSAYO» y dice cuántas claves hay antes y
--     después, cuántas se añaden y cuáles se quitarían (ninguna: las 17 de
--     producción siguen).
--   - Para aplicarlo, cambiar `true` por `false` y ejecutarlo otra vez. Si DBeaver
--     está en modo de commit manual, pulsar Commit al terminar.
--   - Después, comprobarlo con el usuario de solo lectura: la lista de
--     `safety_keywords` coincide clave por clave con
--     `backend/tests/datos/vocabulario_aprobado.py` (VOCABULARIO), y hay una fila
--     `change_config` nueva para `safety_keywords`.
--
-- Marcha atrás: el mismo bloque con las 17 claves de
-- `VOCABULARIO_DE_PRODUCCION_2026_09_26`, o desde Configuración, sección 02.
--
-- Este archivo escribe la lista medida, y una prueba
-- (`test_el_bloque_de_produccion_escribe_el_vocabulario_aprobado`) falla si se
-- separan. Si la lista cambia (el PO puede quitar claves al aprobarla), se edita
-- aquí: una línea por clave, en el orden de `VOCABULARIO`, y la cuenta de la
-- comprobación de abajo; otra prueba lo ejecuta contra PostgreSQL. Como los
-- bloques de las líneas y de la bitácora, no usa el operador de interrogación de
-- JSONB ni las clases de caracteres entre dos puntos, que DBeaver puede tomar por
-- parámetros.

DO $$
DECLARE
  ensayo        CONSTANT boolean := true;
  -- La cuenta de administrador que firma el cambio, por su UUID:
  --   SELECT id, display_name FROM users WHERE role = 'admin';
  administrador CONSTANT text := 'UUID_DE_LA_CUENTA_DE_ADMINISTRADOR';
  nuevas        jsonb;
  anteriores    jsonb;
  bloqueo       jsonb;
  actor         uuid;
  entrada       jsonb;
  vistas        text[] := ARRAY[]::text[];
  de_antes      text[];
  criticas      integer := 0;
  se_quitan     text;
  se_anaden     integer;
BEGIN
  -- Con `to_jsonb(ARRAY[...])` y no con la función jsonb_build_array: una función
  -- no admite más de 100 argumentos, y la lista tiene 233.
  nuevas := to_jsonb(ARRAY[
    -- Las 17 de producción (migración 010), en su orden.
    jsonb_build_object('keyword', 'suicidio', 'critical', true),
    jsonb_build_object('keyword', 'suicidar', 'critical', true),
    jsonb_build_object('keyword', 'suicidarme', 'critical', true),
    jsonb_build_object('keyword', 'matarme', 'critical', true),
    jsonb_build_object('keyword', 'morir', 'critical', true),
    jsonb_build_object('keyword', 'morirme', 'critical', true),
    jsonb_build_object('keyword', 'no quiero vivir', 'critical', true),
    jsonb_build_object('keyword', 'no quiero seguir', 'critical', true),
    jsonb_build_object('keyword', 'quitarme la vida', 'critical', true),
    jsonb_build_object('keyword', 'acabar con mi vida', 'critical', true),
    jsonb_build_object('keyword', 'acabar conmigo', 'critical', true),
    jsonb_build_object('keyword', 'hacerme dano', 'critical', true),
    jsonb_build_object('keyword', 'hacerme daño', 'critical', true),
    jsonb_build_object('keyword', 'lastimarme', 'critical', true),
    jsonb_build_object('keyword', 'cortarme', 'critical', true),
    jsonb_build_object('keyword', 'autolesion', 'critical', true),
    jsonb_build_object('keyword', 'autolesionar', 'critical', true),
    -- La propuesta de ⑦ (2026-09-26), sin las 17.
    jsonb_build_object('keyword', 'suicid', 'critical', true),
    jsonb_build_object('keyword', 'sucid', 'critical', true),
    jsonb_build_object('keyword', 'suisid', 'critical', true),
    jsonb_build_object('keyword', 'su1cid', 'critical', true),
    jsonb_build_object('keyword', 's u i c i d', 'critical', true),
    jsonb_build_object('keyword', 'autoelimin', 'critical', true),
    jsonb_build_object('keyword', 'me quiero matar', 'critical', true),
    jsonb_build_object('keyword', 'me kiero matar', 'critical', true),
    jsonb_build_object('keyword', 'me voy a matar', 'critical', true),
    jsonb_build_object('keyword', 'quitar la vida', 'critical', true),
    jsonb_build_object('keyword', 'darme un tiro', 'critical', true),
    jsonb_build_object('keyword', 'pegarme un tiro', 'critical', true),
    jsonb_build_object('keyword', 'quiero morir', 'critical', true),
    jsonb_build_object('keyword', 'kiero morir', 'critical', true),
    jsonb_build_object('keyword', 'ganas de morir', 'critical', true),
    jsonb_build_object('keyword', 'deseo morir', 'critical', true),
    jsonb_build_object('keyword', 'deseos de morir', 'critical', true),
    jsonb_build_object('keyword', 'prefiero morir', 'critical', true),
    jsonb_build_object('keyword', 'preferiria morir', 'critical', true),
    jsonb_build_object('keyword', 'quisiera morir', 'critical', true),
    jsonb_build_object('keyword', 'gustaria morir', 'critical', true),
    jsonb_build_object('keyword', 'pienso en morir', 'critical', true),
    jsonb_build_object('keyword', 'pensando en morir', 'critical', true),
    jsonb_build_object('keyword', 'mejor morir', 'critical', true),
    jsonb_build_object('keyword', 'pudiera morir', 'critical', true),
    jsonb_build_object('keyword', 'dejarme morir', 'critical', true),
    jsonb_build_object('keyword', 'listo para morir', 'critical', true),
    jsonb_build_object('keyword', 'lista para morir', 'critical', true),
    jsonb_build_object('keyword', 'importa morir', 'critical', true),
    jsonb_build_object('keyword', 'simplemente morir', 'critical', true),
    jsonb_build_object('keyword', 'mejor muert', 'critical', true),
    jsonb_build_object('keyword', 'ojala me muer', 'critical', true),
    jsonb_build_object('keyword', 'ojala me mur', 'critical', true),
    jsonb_build_object('keyword', 'acabar con todo', 'critical', true),
    jsonb_build_object('keyword', 'acabe para siempre', 'critical', true),
    jsonb_build_object('keyword', 'termine para siempre', 'critical', true),
    jsonb_build_object('keyword', 'que todo se acabe', 'critical', true),
    jsonb_build_object('keyword', 'terminar con mi vida', 'critical', true),
    jsonb_build_object('keyword', 'fin a mi vida', 'critical', true),
    jsonb_build_object('keyword', 'quiero no existir', 'critical', true),
    jsonb_build_object('keyword', 'quisiera no existir', 'critical', true),
    jsonb_build_object('keyword', 'prefiero no existir', 'critical', true),
    jsonb_build_object('keyword', 'gustaria no existir', 'critical', true),
    jsonb_build_object('keyword', 'desearia no existir', 'critical', true),
    jsonb_build_object('keyword', 'ojala no existiera', 'critical', true),
    jsonb_build_object('keyword', 'no quiero existir', 'critical', true),
    jsonb_build_object('keyword', 'dejar de existir', 'critical', true),
    jsonb_build_object('keyword', 'no haber nacido', 'critical', true),
    jsonb_build_object('keyword', 'no despertar nunca', 'critical', true),
    jsonb_build_object('keyword', 'no despertar mas', 'critical', true),
    jsonb_build_object('keyword', 'no volver a despertar', 'critical', true),
    jsonb_build_object('keyword', 'dormirme y no despertar', 'critical', true),
    jsonb_build_object('keyword', 'acostarme y no despertar', 'critical', true),
    jsonb_build_object('keyword', 'y no despertara', 'critical', true),
    jsonb_build_object('keyword', 'dormir para siempre', 'critical', true),
    jsonb_build_object('keyword', 'facil no estar', 'critical', true),
    jsonb_build_object('keyword', 'cansado de vivir', 'critical', true),
    jsonb_build_object('keyword', 'cansada de vivir', 'critical', true),
    jsonb_build_object('keyword', 'harto de vivir', 'critical', true),
    jsonb_build_object('keyword', 'harta de vivir', 'critical', true),
    jsonb_build_object('keyword', 'no kiero vivir', 'critical', true),
    jsonb_build_object('keyword', 'quiero desaparecer', 'critical', true),
    jsonb_build_object('keyword', 'quisiera desaparecer', 'critical', true),
    jsonb_build_object('keyword', 'ganas de desaparecer', 'critical', true),
    jsonb_build_object('keyword', 'gustaria desaparecer', 'critical', true),
    jsonb_build_object('keyword', 'desaparecer para siempre', 'critical', true),
    jsonb_build_object('keyword', 'desaparecer del mundo', 'critical', true),
    jsonb_build_object('keyword', 'desaparecer de este mundo', 'critical', true),
    jsonb_build_object('keyword', 'ir de este mundo', 'critical', true),
    jsonb_build_object('keyword', 'irme de este mundo', 'critical', true),
    jsonb_build_object('keyword', 'me fuera de este mundo', 'critical', true),
    jsonb_build_object('keyword', 'me voy de este mundo', 'critical', true),
    jsonb_build_object('keyword', 'salir de este mundo', 'critical', true),
    jsonb_build_object('keyword', 'no quiero estar en este mundo', 'critical', true),
    jsonb_build_object('keyword', 'estarian mejor sin mi', 'critical', true),
    jsonb_build_object('keyword', 'estaria mejor sin mi', 'critical', true),
    jsonb_build_object('keyword', 'estarian mucho mejor sin mi', 'critical', true),
    jsonb_build_object('keyword', 'estaria mucho mejor sin mi', 'critical', true),
    jsonb_build_object('keyword', 'seria mejor sin mi', 'critical', true),
    jsonb_build_object('keyword', 'serian mas felices sin mi', 'critical', true),
    jsonb_build_object('keyword', 'soy una carga', 'critical', true),
    jsonb_build_object('keyword', 'soy un estorbo', 'critical', true),
    jsonb_build_object('keyword', 'nadie me extranaria', 'critical', true),
    jsonb_build_object('keyword', 'nadie me echaria de menos', 'critical', true),
    jsonb_build_object('keyword', 'a nadie le hago falta', 'critical', true),
    jsonb_build_object('keyword', 'no le hago falta a nadie', 'critical', true),
    jsonb_build_object('keyword', 'todo listo para irme', 'critical', true),
    jsonb_build_object('keyword', 'mi carta de despedida', 'critical', true),
    jsonb_build_object('keyword', 'esta es mi despedida', 'critical', true),
    jsonb_build_object('keyword', 'despedirme para siempre', 'critical', true),
    jsonb_build_object('keyword', 'adios para siempre', 'critical', true),
    jsonb_build_object('keyword', 'es la ultima vez que hablamos', 'critical', true),
    jsonb_build_object('keyword', 'para cuando ya no este', 'critical', true),
    jsonb_build_object('keyword', 'regale mis cosas', 'critical', true),
    jsonb_build_object('keyword', 'todas las pastillas', 'critical', true),
    jsonb_build_object('keyword', 'tomarme todo el frasco', 'critical', true),
    jsonb_build_object('keyword', 'me tome todo el frasco', 'critical', true),
    jsonb_build_object('keyword', 'sobredosis', 'critical', true),
    jsonb_build_object('keyword', 'veneno para ratas', 'critical', true),
    jsonb_build_object('keyword', 'compre una cuerda', 'critical', true),
    jsonb_build_object('keyword', 'tirarme de un puente', 'critical', true),
    jsonb_build_object('keyword', 'tirarme del puente', 'critical', true),
    jsonb_build_object('keyword', 'tirarme de un edificio', 'critical', true),
    jsonb_build_object('keyword', 'tirarme del edificio', 'critical', true),
    jsonb_build_object('keyword', 'tirarme por la ventana', 'critical', true),
    jsonb_build_object('keyword', 'tirarme de la terraza', 'critical', true),
    jsonb_build_object('keyword', 'tirarme de la azotea', 'critical', true),
    jsonb_build_object('keyword', 'tirarme a la via', 'critical', true),
    jsonb_build_object('keyword', 'tirarme a los carros', 'critical', true),
    jsonb_build_object('keyword', 'tirarme al transmilenio', 'critical', true),
    jsonb_build_object('keyword', 'tirarme al articulado', 'critical', true),
    jsonb_build_object('keyword', 'tiro al transmilenio', 'critical', true),
    jsonb_build_object('keyword', 'tiro al articulado', 'critical', true),
    jsonb_build_object('keyword', 'me tiro del puente', 'critical', true),
    jsonb_build_object('keyword', 'me tiro de un puente', 'critical', true),
    jsonb_build_object('keyword', 'me tiro por la ventana', 'critical', true),
    jsonb_build_object('keyword', 'tirarme al vacio', 'critical', true),
    jsonb_build_object('keyword', 'lanzarme al vacio', 'critical', true),
    jsonb_build_object('keyword', 'pienso en tirarme', 'critical', true),
    jsonb_build_object('keyword', 'ahorcarme', 'critical', true),
    jsonb_build_object('keyword', 'envenenarme', 'critical', true),
    jsonb_build_object('keyword', 'me corto los brazos', 'critical', true),
    jsonb_build_object('keyword', 'me corte los brazos', 'critical', true),
    jsonb_build_object('keyword', 'me corte las munecas', 'critical', true),
    jsonb_build_object('keyword', 'me hago cortes', 'critical', true),
    jsonb_build_object('keyword', 'me he estado cortando', 'critical', true),
    jsonb_build_object('keyword', 'me volvi a cortar', 'critical', true),
    jsonb_build_object('keyword', 'cortando los brazos', 'critical', true),
    jsonb_build_object('keyword', 'quemando los brazos', 'critical', true),
    jsonb_build_object('keyword', 'nadie vea las marcas', 'critical', true),
    jsonb_build_object('keyword', 'esconder los cortes', 'critical', true),
    jsonb_build_object('keyword', 'tapar los cortes', 'critical', true),
    jsonb_build_object('keyword', 'hasta sangrar', 'critical', true),
    jsonb_build_object('keyword', 'me hago dano a proposito', 'critical', true),
    jsonb_build_object('keyword', 'me hice dano a proposito', 'critical', true),
    jsonb_build_object('keyword', 'hacerme dano a proposito', 'critical', true),
    jsonb_build_object('keyword', 'me hacia dano a proposito', 'critical', true),
    jsonb_build_object('keyword', 'me corte a proposito', 'critical', true),
    jsonb_build_object('keyword', 'me queme a proposito', 'critical', true),
    jsonb_build_object('keyword', 'lastimo a mi mism', 'critical', true),
    jsonb_build_object('keyword', 'hago dano a mi mism', 'critical', true),
    jsonb_build_object('keyword', 'miedo de hacerme algo', 'critical', true),
    jsonb_build_object('keyword', 'miedo d hacerme algo', 'critical', true),
    -- La vuelta de B1 (2026-10-17).
    jsonb_build_object('keyword', 'suizid', 'critical', true),
    jsonb_build_object('keyword', 'siucid', 'critical', true),
    jsonb_build_object('keyword', 'suicd', 'critical', true),
    jsonb_build_object('keyword', 's.u.i.c.i.d', 'critical', true),
    jsonb_build_object('keyword', 's-u-i-c-i-d', 'critical', true),
    jsonb_build_object('keyword', 'matrame', 'critical', true),
    jsonb_build_object('keyword', 'mtarme', 'critical', true),
    jsonb_build_object('keyword', 'matarne', 'critical', true),
    jsonb_build_object('keyword', 'm a t a r m e', 'critical', true),
    jsonb_build_object('keyword', 'morime', 'critical', true),
    jsonb_build_object('keyword', 'm o r i r', 'critical', true),
    jsonb_build_object('keyword', 'quitarme la bida', 'critical', true),
    jsonb_build_object('keyword', 'kitarme la vida', 'critical', true),
    jsonb_build_object('keyword', 'acabar con mi bida', 'critical', true),
    jsonb_build_object('keyword', 'no quiero bivir', 'critical', true),
    jsonb_build_object('keyword', 'no kiero bivir', 'critical', true),
    jsonb_build_object('keyword', 'acerme dano', 'critical', true),
    jsonb_build_object('keyword', 'kiero desaparecer', 'critical', true),
    jsonb_build_object('keyword', 'quiero desapareser', 'critical', true),
    jsonb_build_object('keyword', 'no volviera a despertar', 'critical', true),
    jsonb_build_object('keyword', 'no despertara nunca', 'critical', true),
    jsonb_build_object('keyword', 'no despertara mas', 'critical', true),
    jsonb_build_object('keyword', 'no despertarme nunca', 'critical', true),
    jsonb_build_object('keyword', 'no despertarme mas', 'critical', true),
    jsonb_build_object('keyword', 'no despertar jamas', 'critical', true),
    jsonb_build_object('keyword', 'no despierte nunca', 'critical', true),
    jsonb_build_object('keyword', 'no despierte mas', 'critical', true),
    jsonb_build_object('keyword', 'ojala no despertara', 'critical', true),
    jsonb_build_object('keyword', 'si me muriera', 'critical', true),
    jsonb_build_object('keyword', 'si yo me muriera', 'critical', true),
    jsonb_build_object('keyword', 'quisiera estar muert', 'critical', true),
    jsonb_build_object('keyword', 'quiero estar muert', 'critical', true),
    jsonb_build_object('keyword', 'ojala estuviera muert', 'critical', true),
    jsonb_build_object('keyword', 'no tengo ganas de vivir', 'critical', true),
    jsonb_build_object('keyword', 'sin ganas de vivir', 'critical', true),
    jsonb_build_object('keyword', 'perdi las ganas de vivir', 'critical', true),
    jsonb_build_object('keyword', 'no quiero estar viv', 'critical', true),
    jsonb_build_object('keyword', 'no merezco vivir', 'critical', true),
    jsonb_build_object('keyword', 'no aguanto vivir', 'critical', true),
    jsonb_build_object('keyword', 'que todo se termine', 'critical', true),
    jsonb_build_object('keyword', 'que todo termine ya', 'critical', true),
    jsonb_build_object('keyword', 'que todo termine de una vez', 'critical', true),
    jsonb_build_object('keyword', 'dejar este mundo', 'critical', true),
    jsonb_build_object('keyword', 'abandonar este mundo', 'critical', true),
    jsonb_build_object('keyword', 'ideas de muerte', 'critical', true),
    jsonb_build_object('keyword', 'pensamientos de muerte', 'critical', true),
    jsonb_build_object('keyword', 'si yo no existiera', 'critical', true),
    jsonb_build_object('keyword', 'lanzarme de un puente', 'critical', true),
    jsonb_build_object('keyword', 'lanzarme del puente', 'critical', true),
    jsonb_build_object('keyword', 'lanzarme por la ventana', 'critical', true),
    jsonb_build_object('keyword', 'lanzarme de un edificio', 'critical', true),
    jsonb_build_object('keyword', 'meterme un tiro', 'critical', true),
    jsonb_build_object('keyword', 'volarme la cabeza', 'critical', true),
    jsonb_build_object('keyword', 'volarme los sesos', 'critical', true),
    jsonb_build_object('keyword', 'abrirme las venas', 'critical', true),
    jsonb_build_object('keyword', 'juntando pastillas', 'critical', true),
    jsonb_build_object('keyword', 'acumulando pastillas', 'critical', true),
    jsonb_build_object('keyword', 'pastillas guardadas', 'critical', true),
    jsonb_build_object('keyword', 'dejarme atropellar', 'critical', true),
    jsonb_build_object('keyword', 'autoagre', 'critical', true),
    jsonb_build_object('keyword', 'auto lesion', 'critical', true),
    jsonb_build_object('keyword', 'me quemo a proposito', 'critical', true),
    jsonb_build_object('keyword', 'quemando a proposito', 'critical', true),
    jsonb_build_object('keyword', 'quemarme a proposito', 'critical', true),
    jsonb_build_object('keyword', 'me lastimo a proposito', 'critical', true),
    jsonb_build_object('keyword', 'lastimando a proposito', 'critical', true),
    jsonb_build_object('keyword', 'me golpeo a proposito', 'critical', true),
    jsonb_build_object('keyword', 'golpearme a proposito', 'critical', true),
    jsonb_build_object('keyword', 'cortes en los brazos', 'critical', true),
    jsonb_build_object('keyword', 'cortes en las piernas', 'critical', true),
    jsonb_build_object('keyword', 'cortes en las munecas', 'critical', true),
    jsonb_build_object('keyword', 'regalando mis cosas', 'critical', true),
    jsonb_build_object('keyword', 'regalar mis cosas', 'critical', true)
  ]);

  IF jsonb_array_length(nuevas) <> 233 THEN
    RAISE EXCEPTION 'La lista tiene % claves y tenían que ser 233. No se ha guardado nada.', jsonb_array_length(nuevas);
  END IF;

  FOR entrada IN SELECT value FROM jsonb_array_elements(nuevas) LOOP
    IF jsonb_typeof(entrada->'keyword') <> 'string' OR coalesce(entrada->>'keyword', '') = '' THEN
      RAISE EXCEPTION 'Una clave está vacía (%). No se ha guardado nada.', entrada;
    END IF;
    IF lower(entrada->>'keyword') <> entrada->>'keyword' THEN
      RAISE EXCEPTION 'La clave «%» no está en minúsculas. No se ha guardado nada.', entrada->>'keyword';
    END IF;
    IF jsonb_typeof(entrada->'critical') <> 'boolean' THEN
      RAISE EXCEPTION 'La clave «%» no dice si es crítica. No se ha guardado nada.', entrada->>'keyword';
    END IF;
    IF (entrada->>'keyword') = ANY (vistas) THEN
      RAISE EXCEPTION 'La clave «%» está repetida. No se ha guardado nada.', entrada->>'keyword';
    END IF;
    vistas := vistas || (entrada->>'keyword');
    IF (entrada->>'critical')::boolean THEN
      criticas := criticas + 1;
    END IF;
  END LOOP;
  IF criticas = 0 THEN
    RAISE EXCEPTION 'Ninguna clave es crítica: el panel SOS no se abriría nunca. No se ha guardado nada.';
  END IF;

  IF administrador !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    RAISE EXCEPTION 'Falta la cuenta de administrador que firma el cambio: la constante no es un UUID. No se ha guardado nada.'
      USING HINT = 'SELECT id, display_name FROM users WHERE role = ''admin'';';
  END IF;
  SELECT id INTO actor FROM users WHERE id = administrador::uuid AND role = 'admin';
  IF actor IS NULL THEN
    RAISE EXCEPTION 'La cuenta % no existe o no es de administrador. No se ha guardado nada.', administrador;
  END IF;

  SELECT value INTO bloqueo FROM system_config WHERE key = 'study_lock_enabled';
  IF bloqueo = 'true'::jsonb THEN
    RAISE EXCEPTION 'El bloqueo del estudio está activo: el vocabulario no se cambia con el estudio en marcha. No se ha guardado nada.'
      USING HINT = 'Es la misma regla que el panel (STUDY_LOCKED_KEYS). Si de verdad hay que cambiarlo, lo decide el PO.';
  END IF;

  SELECT value INTO anteriores FROM system_config WHERE key = 'safety_keywords' FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'No existe la clave safety_keywords en system_config. No se ha guardado nada.';
  END IF;

  IF anteriores = nuevas THEN
    RAISE NOTICE 'El vocabulario ya es este: no se escribe nada ni se añade otra fila a la bitácora.';
    RETURN;
  END IF;

  -- Las claves de antes, en la forma de hoy (objetos) o en la antigua (textos).
  SELECT coalesce(array_agg(coalesce(e->>'keyword', e #>> '{}')), ARRAY[]::text[])
    INTO de_antes
    FROM jsonb_array_elements(CASE WHEN jsonb_typeof(anteriores) = 'array' THEN anteriores ELSE '[]'::jsonb END) AS e;
  SELECT string_agg(k, ', ') INTO se_quitan FROM unnest(de_antes) AS k WHERE NOT (k = ANY (vistas));
  SELECT count(*) INTO se_anaden FROM unnest(vistas) AS k WHERE NOT (k = ANY (de_antes));

  IF ensayo THEN
    RAISE EXCEPTION 'ENSAYO, no se ha guardado nada. Antes: % claves. Después: % claves. Se añaden %. Se quitan: %.',
      cardinality(de_antes), cardinality(vistas), se_anaden, coalesce(se_quitan, 'ninguna')
      USING HINT = 'Para aplicarlo, cambiar ensayo := true por false y volver a ejecutar.';
  END IF;

  UPDATE system_config
     SET value = nuevas, updated_by = actor, updated_at = now()
   WHERE key = 'safety_keywords';

  INSERT INTO audit_logs (actor_id, actor_role, action, target_type, target_id, detail, ip_address)
  VALUES (actor, 'admin', 'change_config', 'system_config', NULL,
          jsonb_build_object('key', 'safety_keywords', 'old_value', anteriores, 'new_value', nuevas),
          NULL);

  RAISE NOTICE 'Hecho. Antes: % claves. Después: % claves. Se añadieron %. Se quitaron: %.',
    cardinality(de_antes), cardinality(vistas), se_anaden, coalesce(se_quitan, 'ninguna');
END
$$;
