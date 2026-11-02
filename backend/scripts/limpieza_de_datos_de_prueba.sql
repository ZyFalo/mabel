-- Borra de producción los datos del periodo de pruebas, justo antes del estudio
-- (decisión 5 del PO: «limpieza completa de producción, justo antes del
-- estudio», `docs/PLAN_DE_CIERRE_2026-10-13.md` §2).
--
-- Por qué. Todo lo que hay hoy en producción son datos de prueba: las cuentas de
-- estudiante que creó el equipo, sus conversaciones, los eventos de seguridad
-- que dispararon, sus reportes y valoraciones, y la bitácora de todo eso. Si el
-- estudio empieza encima, se mezclan con los de los participantes en el panel,
-- en las exportaciones y en las cifras de la tesis.
--
-- CUÁNDO: lo último antes de invitar a los estudiantes. Después de publicar el
-- consentimiento v3.2 y de ejecutar los otros dos SQL (líneas de crisis y
-- vocabulario definitivo); con una copia de la base hecha justo antes
-- (`docs/DEPLOY_RUNBOOK.md` §7.bis), porque sin ella no hay vuelta atrás; con
-- nadie usando la aplicación, y con el bloqueo del estudio todavía apagado, que
-- se enciende después. Los pasos, en `docs/DEPLOY_RUNBOOK.md` §7.ter.
--
-- Y con la migración 016 (`016_retiro_del_estudio`) ya aplicada: este bloque
-- conoce las 13 tablas del modelo que quedan, no `survey_responses` ni
-- `empathy_ratings`, que esa migración borra. Si la base todavía las tiene (el
-- despliegue no ha corrido), la guarda 3 aborta nombrándolas y no guarda nada.
--
-- Qué BORRA:
--   - Todas las cuentas de estudiante, con sus consentimientos, sus preferencias
--     y sus enlaces de contraseña.
--   - Todas las conversaciones, sean de quien sean, con sus mensajes, sus
--     adjuntos, su check-in y sus valoraciones.
--   - Todos los eventos de seguridad y los reportes de mensajes.
--   - Los enlaces de contraseña que el personal ya usó.
--   - De la bitácora, todo lo que no está en la lista de abajo.
--
-- Qué CONSERVA:
--   - Las cuentas del personal (administración y revisión clínica), con sus
--     preferencias, sus consentimientos y sus enlaces de contraseña sin usar: la
--     persona de revisión clínica puede estar dada de alta y sin haber elegido
--     todavía su contraseña.
--   - `system_config` y `consent_versions` enteras, y `alembic_version`.
--   - De la bitácora, lo que documenta la configuración y los roles del personal
--     que se queda:
--       · `change_config`, menos la asignación de grupo desde la ficha de un
--         estudiante (`target_type = 'user_cohort'`), que usa la misma acción y
--         no es configuración;
--       · `grant_admin`, `grant_clinical_reviewer`, `revoke_clinical_reviewer`,
--         `disable_user` y `enable_user` cuyo destino es una cuenta de personal
--         que se queda, o ninguno. Los dos últimos, porque el SQL que retira a un
--         administrador (`docs/DEPLOY_RUNBOOK.md` §6.4.bis) deja un `disable_user`
--         con el motivo, y esa fila es lo único que lo dice;
--       · las filas de una limpieza anterior.
--
-- Y deja su propia fila en la bitácora: `limpieza_de_datos_de_prueba`, firmada
-- por la cuenta de administración que lo ejecuta, con lo que se borró de cada
-- tabla y nada más (ningún dato personal).
--
-- Aborta sin guardar nada si:
--   1. la cuenta que firma no es de administración o está deshabilitada (una
--      cuenta retirada con el SQL de `docs/DEPLOY_RUNBOOK.md` §6.4.bis): la fila
--      de la limpieza quedaría firmada por una cuenta inactiva. Se nombra por su
--      UUID, nunca por su correo;
--   2. el bloqueo del estudio (`study_lock_enabled`) está activo: el estudio ya
--      empezó, y lo que hay ya no son datos de prueba;
--   3. la base tiene una tabla que este bloque no conoce: sus filas se quedarían
--      sin que nadie lo hubiera decidido. Se añade a `tablas` y se decide qué se
--      borra de ella;
--   4. los recuentos no cuadran: alguna fila ha desaparecido sin que la borrara
--      una orden de este bloque (una cascada o un disparador que nadie esperaba).
--      Así se sabe que no falta ninguna cuenta del personal, ni nada de la
--      configuración ni del consentimiento. Una fila que se queda y cambia (un
--      `SET NULL`, el `UPDATE` de un disparador) no mueve ningún recuento: eso lo
--      comprueba la prueba contra PostgreSQL, fila a fila;
--   5. al terminar no quedaría ninguna cuenta de administración activa. Con la
--      guarda 1, solo si algo la deshabilita mientras corre el bloque.
--
-- CÓMO: rellenar la constante marcada y ejecutarlo entero, de una vez (en
-- DBeaver, Alt+X).
--   - Con `ensayo CONSTANT boolean := true` no guarda nada: hace la limpieza,
--     pasa las guardas y termina A PROPÓSITO con un error que empieza por
--     «ENSAYO» y dice, tabla por tabla, cuántas filas se borran y cuántas se
--     quedan, y cuántas cuentas de personal se conservan.
--   - Para aplicarlo, cambiar `true` por `false` y ejecutarlo otra vez. Si
--     DBeaver está en modo de commit manual, pulsar Commit al terminar.
--   - Después, comprobarlo con el usuario de solo lectura: ninguna cuenta con
--     `role = 'student'`, ninguna fila en `sessions` ni en `safety_events`, y la
--     fila `limpieza_de_datos_de_prueba` en la bitácora.
--   - Se puede repetir: lo ya borrado no vuelve a contar, la fila de la primera
--     limpieza se queda, y si no hay nada que borrar no escribe nada, tampoco en
--     la bitácora.
--
-- Como los bloques de las líneas, del vocabulario y de la bitácora, no usa el
-- operador de interrogación de JSONB ni las clases de caracteres entre dos
-- puntos, que DBeaver puede tomar por parámetros. Una prueba lo ejecuta contra
-- PostgreSQL (`backend/tests/postgres/test_limpieza_de_datos_de_prueba_en_postgres.py`),
-- sobre el esquema que dejan las migraciones de Alembic, y comprueba además que
-- cada fila que se queda sigue idéntica: la guarda 4 solo ve filas que faltan.
-- Otra, sin base, falla si se añade una tabla al modelo y este bloque no la
-- nombra (`backend/tests/test_limpieza_de_datos_de_prueba.py`).

DO $$
DECLARE
  ensayo         CONSTANT boolean := true;
  -- La cuenta de administración que firma la limpieza, por su UUID:
  --   SELECT id, display_name FROM users WHERE role = 'admin' AND disabled_at IS NULL;
  administrador  CONSTANT text := 'UUID_DE_LA_CUENTA_DE_ADMINISTRADOR';
  -- Las tablas que este bloque conoce, en el orden del informe: es la única
  -- lista de tablas, y las dos de abajo son partes de ella. Una tabla que entra
  -- o sale del modelo se añade o se quita aquí (una prueba lo exige) y se decide
  -- qué se borra de ella. `alembic_version` no se toca.
  tablas         CONSTANT text[] := ARRAY[
    'users', 'consents', 'preferences', 'password_reset_tokens',
    'sessions', 'messages', 'attachments', 'session_ratings',
    'message_reports', 'safety_events', 'audit_logs', 'system_config',
    'consent_versions'];
  -- Las que se vacían enteras, en este orden: lo que cuelga de otra fila, antes
  -- que ella, para que nada se vaya por una cascada sin contarlo.
  vaciadas       CONSTANT text[] := ARRAY[
    'attachments', 'message_reports', 'safety_events', 'session_ratings',
    'messages', 'sessions'];
  -- Las que se conservan enteras. De las demás se borra lo que dicen los pasos 5 a 7.
  intactas       CONSTANT text[] := ARRAY['system_config', 'consent_versions'];
  actor          uuid;
  bloqueo        jsonb;
  desconocidas   text;
  tabla          text;
  n              bigint;
  antes          jsonb := '{}';
  despues        jsonb := '{}';
  explicitas     jsonb := '{}';
  borradas       jsonb := '{}';
  descuadres     text[] := ARRAY[]::text[];
  informe        text := '';
  total          bigint := 0;
  administracion integer;
  revision       integer;
BEGIN
  -- 1. Quién firma.
  IF administrador !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    RAISE EXCEPTION 'Falta la cuenta de administrador que firma la limpieza: la constante no es un UUID. No se ha guardado nada.'
      USING HINT = 'SELECT id, display_name FROM users WHERE role = ''admin'' AND disabled_at IS NULL;';
  END IF;
  SELECT id INTO actor FROM users WHERE id = administrador::uuid AND role = 'admin' AND disabled_at IS NULL;
  IF actor IS NULL THEN
    RAISE EXCEPTION 'La cuenta % no existe, no es de administrador o está deshabilitada. No se ha guardado nada.', administrador
      USING HINT = 'SELECT id, display_name FROM users WHERE role = ''admin'' AND disabled_at IS NULL;';
  END IF;

  -- 2. El bloqueo del estudio, en booleano o en texto, como lo lee el panel.
  SELECT value INTO bloqueo FROM system_config WHERE key = 'study_lock_enabled';
  IF lower(coalesce(bloqueo #>> '{}', '')) = 'true' THEN
    RAISE EXCEPTION 'El bloqueo del estudio está activo: el estudio ya empezó y lo que hay ya no son datos de prueba. No se ha guardado nada.'
      USING HINT = 'Si de verdad no ha empezado, apagar el bloqueo en Configuración, ejecutar la limpieza y volver a encenderlo.';
  END IF;

  -- 3. Ninguna tabla que el bloque no conozca.
  SELECT string_agg(tablename::text, ', ' ORDER BY tablename) INTO desconocidas
    FROM pg_catalog.pg_tables
   WHERE schemaname = current_schema()
     AND tablename::text <> ALL (tablas || 'alembic_version'::text);
  IF desconocidas IS NOT NULL THEN
    RAISE EXCEPTION 'La base tiene tablas que este bloque no conoce (%): sus filas se quedarían sin que nadie lo hubiera decidido. No se ha guardado nada.', desconocidas
      USING HINT = 'Añadirlas a la lista de tablas del bloque y decidir qué se borra de ellas.';
  END IF;

  FOREACH tabla IN ARRAY tablas LOOP
    EXECUTE format('SELECT count(*) FROM %I', tabla) INTO n;
    antes := antes || jsonb_build_object(tabla, n);
  END LOOP;
  SELECT count(*) FILTER (WHERE role = 'admin'), count(*) FILTER (WHERE role = 'clinical_reviewer')
    INTO administracion, revision
    FROM users;

  -- 4. Las que se vacían enteras: las conversaciones de todas las cuentas, con
  --    sus mensajes, sus adjuntos y sus valoraciones; los eventos y los
  --    reportes.
  FOREACH tabla IN ARRAY vaciadas LOOP
    EXECUTE format('DELETE FROM %I', tabla);
    GET DIAGNOSTICS n = ROW_COUNT;
    explicitas := explicitas || jsonb_build_object(tabla, n);
  END LOOP;

  -- 5. Lo de las cuentas de estudiante, y los enlaces que el personal ya usó.
  DELETE FROM password_reset_tokens
   WHERE used_at IS NOT NULL
      OR user_id IN (SELECT id FROM users WHERE role = 'student');
  GET DIAGNOSTICS n = ROW_COUNT;
  explicitas := explicitas || jsonb_build_object('password_reset_tokens', n);
  DELETE FROM consents WHERE user_id IN (SELECT id FROM users WHERE role = 'student');
  GET DIAGNOSTICS n = ROW_COUNT;
  explicitas := explicitas || jsonb_build_object('consents', n);
  DELETE FROM preferences WHERE user_id IN (SELECT id FROM users WHERE role = 'student');
  GET DIAGNOSTICS n = ROW_COUNT;
  explicitas := explicitas || jsonb_build_object('preferences', n);

  -- 6. La bitácora: todo menos lo que documenta la configuración y los roles del
  --    personal que se queda (la lista de la cabecera).
  DELETE FROM audit_logs
   WHERE NOT (
           (action = 'change_config' AND target_type IS DISTINCT FROM 'user_cohort')
        OR action = 'limpieza_de_datos_de_prueba'
        OR (action IN ('grant_admin', 'grant_clinical_reviewer', 'revoke_clinical_reviewer',
                       'disable_user', 'enable_user')
            AND (target_id IS NULL OR target_id IN (SELECT id FROM users WHERE role <> 'student'))));
  GET DIAGNOSTICS n = ROW_COUNT;
  explicitas := explicitas || jsonb_build_object('audit_logs', n);

  -- 7. Las cuentas de estudiante, ya sin nada que cuelgue de ellas.
  DELETE FROM users WHERE role = 'student';
  GET DIAGNOSTICS n = ROW_COUNT;
  explicitas := explicitas || jsonb_build_object('users', n);

  -- 8. Que cada fila que falta la haya borrado una orden de arriba, y ninguna más.
  FOREACH tabla IN ARRAY tablas LOOP
    EXECUTE format('SELECT count(*) FROM %I', tabla) INTO n;
    despues := despues || jsonb_build_object(tabla, n);
    IF (antes ->> tabla)::bigint - coalesce((explicitas ->> tabla)::bigint, 0) <> n THEN
      descuadres := descuadres || format('%s: %s antes, %s borradas aquí y %s después',
                                         tabla, antes ->> tabla, coalesce(explicitas ->> tabla, '0'), n);
    END IF;
  END LOOP;
  IF cardinality(descuadres) > 0 THEN
    RAISE EXCEPTION 'Los recuentos no cuadran (%): alguna fila ha cambiado sin que la tocara una orden de este bloque, una cascada o un disparador que nadie esperaba. No se ha guardado nada.', array_to_string(descuadres, '; ')
      USING HINT = 'Revisar las claves foráneas y los disparadores de esas tablas antes de volver a ejecutarlo.';
  END IF;

  -- 9. Que quede quien pueda entrar al panel.
  IF NOT EXISTS (SELECT 1 FROM users WHERE role = 'admin' AND disabled_at IS NULL) THEN
    RAISE EXCEPTION 'Al terminar no quedaría ninguna cuenta de administrador activa. No se ha guardado nada.'
      USING HINT = 'Reactivar o crear una cuenta de administración antes de la limpieza (docs/DEPLOY_RUNBOOK.md, 6.4.bis).';
  END IF;

  -- El informe: lo borrado y lo que se queda, tabla por tabla.
  FOREACH tabla IN ARRAY tablas LOOP
    n := (antes ->> tabla)::bigint - (despues ->> tabla)::bigint;
    total := total + n;
    IF NOT (tabla = ANY (intactas)) THEN
      borradas := borradas || jsonb_build_object(tabla, n);
    END IF;
    informe := informe || format(E'\n  %s: se borran %s, se quedan %s', tabla, n, despues ->> tabla);
    IF tabla = 'audit_logs' THEN
      informe := informe || ', más la fila de esta limpieza';
    END IF;
  END LOOP;
  informe := informe || format(E'\nCuentas de personal que se conservan: %s (%s de administración y %s de revisión clínica).',
                               administracion + revision, administracion, revision);

  IF total = 0 THEN
    RAISE NOTICE 'No hay nada que borrar: no se escribe nada, tampoco en la bitácora.';
    RETURN;
  END IF;

  IF ensayo THEN
    RAISE EXCEPTION 'ENSAYO, no se ha guardado nada. Esto es lo que haría:%', informe
      USING HINT = 'Para aplicarlo, cambiar ensayo := true por false y volver a ejecutar.';
  END IF;

  INSERT INTO audit_logs (actor_id, actor_role, action, target_type, target_id, detail, ip_address)
  VALUES (actor, 'admin', 'limpieza_de_datos_de_prueba', NULL, NULL,
          jsonb_build_object('filas_borradas', borradas), NULL);

  RAISE NOTICE 'Hecho. Esto es lo que se hizo:%', informe;
END
$$;
