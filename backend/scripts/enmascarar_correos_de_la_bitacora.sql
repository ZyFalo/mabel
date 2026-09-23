-- Enmascara los correos en claro que quedan en `audit_logs.detail` (R-1, D-04).
--
-- Por qué. Hasta el 2026-09-22 el registro, el login fallido y la
-- recuperación de contraseña escribían el correo tal cual en la bitácora, y
-- `GET /admin/logs` se lo devolvía íntegro al administrador. El código ya
-- escribe `email_masked` y el listado filtra al leer, pero las filas viejas
-- siguen en la base con el correo en claro: cualquiera con acceso a la base
-- —o a una copia de seguridad— los lee sin pasar por el panel.
--
-- Qué hace:
--   1. Da a cada login fallido antiguo la cuenta intentada como destino,
--      igual que hace el código nuevo. Sin esto, al enmascarar se perdería la
--      única forma de encontrar esas filas cuando la persona borra su cuenta,
--      y su IP sobreviviría al borrado (ver `audit_service.anonimizar_bitacora`).
--      Sin distinguir mayúsculas ni espacios, como el inicio de sesión.
--   2. `email` → `email_masked`, en todas las acciones.
--   3. `anterior`/`nuevo` → `anterior_masked`/`nuevo_masked`: las dos
--      correcciones de dominio del 2026-09-19 (D-24), que se insertaron a mano
--      con un SQL que llevaba los correos en claro.
--   4. El filtro «Actor» de las exportaciones de la bitácora, que guardaba lo
--      tecleado: todo lo que no sea un UUID, porque un trozo de correo sin
--      arroba («ana.perez») identifica igual.
--   5. Comprueba que no queda NINGÚN valor que sea un correo en claro, a
--      cualquier profundidad. Si queda uno, aborta y no se guarda nada. Un
--      texto que solo MENCIONA un correo —una nota de revisión— no cuenta.
--
-- Enmascarado = la misma regla que `mask_email` en `app/core/enmascarado.py`:
-- `ana.perez@dominio` → `a***@dominio`; una parte local de 0 o 1 caracteres
-- → `***@dominio`; algo sin arroba → `***@***`.
--
-- Por qué UN SOLO BLOQUE `DO`. La primera versión (2026-09-22) eran varias
-- sentencias entre BEGIN y COMMIT con una función en `pg_temp`, y en DBeaver
-- falló en el paso 2 («missing FROM-clause entry for table "pg_temp"»): la
-- función temporal solo existe en la sesión que la crea, y la sentencia que
-- la usaba no la encontró. Un bloque es una sola sentencia: ningún cliente
-- puede partirlo, no depende de la sesión y es todo o nada. Tampoco usa el
-- operador de interrogación de JSONB ni las clases de caracteres entre dos
-- puntos, que DBeaver puede tomar por parámetros.
--
-- CUÁNDO: después de desplegar el código de R-1. Es idempotente: si entró
-- alguna fila entre el despliegue y la ejecución, basta con repetirlo.
--
-- CÓMO: entero, de una vez (en DBeaver, Alt+X).
--   - Con `ensayo CONSTANT boolean := true` no guarda nada: termina A
--     PROPÓSITO con un error que empieza por «ENSAYO» y trae las cifras.
--   - Para aplicarlo, cambiar `true` por `false` y ejecutarlo otra vez. Si
--     DBeaver está en modo de commit manual, pulsar Commit al terminar.
--
-- Cifras esperadas en producción (2026-09-23, usuario de solo lectura): 64
-- filas con correo en claro —41 logins fallidos, 15 registros, 6
-- recuperaciones y 2 correcciones de dominio—; 29 de esos logins fallidos
-- corresponden a una cuenta que existe.

DO $$
DECLARE
  ensayo        CONSTANT boolean := true;
  antes         text;
  destinos      integer;
  correos       integer;
  correcciones  integer;
  exportaciones integer;
  quedan        integer;
BEGIN
  SELECT coalesce(string_agg(action || ' ' || n, ', ' ORDER BY action), 'ninguna')
    INTO antes
    FROM (SELECT action, count(*) AS n
            FROM audit_logs
           WHERE detail->'email' IS NOT NULL OR detail->'anterior' IS NOT NULL OR detail->'nuevo' IS NOT NULL
           GROUP BY action) AS t;

  -- 1. La cuenta intentada, como destino de los logins fallidos antiguos. Va
  --    antes del enmascarado: es la última vez que se puede leer el correo.
  UPDATE audit_logs AS a
     SET target_id = u.id
    FROM users AS u
   WHERE a.action = 'user_login_failed'
     AND a.target_id IS NULL
     AND a.detail->'email' IS NOT NULL
     AND lower(u.email) = lower(btrim(a.detail->>'email'));
  GET DIAGNOSTICS destinos = ROW_COUNT;

  -- 2. `email` → `email_masked`.
  UPDATE audit_logs
     SET detail = (detail - 'email') || jsonb_build_object('email_masked',
           CASE
             WHEN detail->>'email' IS NULL THEN NULL
             WHEN position('@' IN detail->>'email') = 0 THEN '***@***'
             WHEN position('@' IN detail->>'email') <= 2
               THEN '***@' || substr(detail->>'email', position('@' IN detail->>'email') + 1)
             ELSE left(detail->>'email', 1) || '***@' || substr(detail->>'email', position('@' IN detail->>'email') + 1)
           END)
   WHERE detail->'email' IS NOT NULL;
  GET DIAGNOSTICS correos = ROW_COUNT;

  -- 3. Las correcciones de dominio. `jsonb_strip_nulls`: si una fila tuviera
  --    solo una de las dos claves, la otra no aparece como `null`.
  UPDATE audit_logs
     SET detail = (detail - 'anterior' - 'nuevo') || jsonb_strip_nulls(jsonb_build_object(
           'anterior_masked',
           CASE
             WHEN detail->>'anterior' IS NULL THEN NULL
             WHEN position('@' IN detail->>'anterior') = 0 THEN '***@***'
             WHEN position('@' IN detail->>'anterior') <= 2
               THEN '***@' || substr(detail->>'anterior', position('@' IN detail->>'anterior') + 1)
             ELSE left(detail->>'anterior', 1) || '***@' || substr(detail->>'anterior', position('@' IN detail->>'anterior') + 1)
           END,
           'nuevo_masked',
           CASE
             WHEN detail->>'nuevo' IS NULL THEN NULL
             WHEN position('@' IN detail->>'nuevo') = 0 THEN '***@***'
             WHEN position('@' IN detail->>'nuevo') <= 2
               THEN '***@' || substr(detail->>'nuevo', position('@' IN detail->>'nuevo') + 1)
             ELSE left(detail->>'nuevo', 1) || '***@' || substr(detail->>'nuevo', position('@' IN detail->>'nuevo') + 1)
           END))
   WHERE action = 'profile_updated'
     AND (detail->'anterior' IS NOT NULL OR detail->'nuevo' IS NOT NULL);
  GET DIAGNOSTICS correcciones = ROW_COUNT;

  -- 4. El filtro «Actor» de las exportaciones antiguas: todo lo que no sea un UUID.
  UPDATE audit_logs
     SET detail = jsonb_set(detail, '{filters,actor_id}', to_jsonb(
           CASE
             WHEN position('@' IN detail #>> '{filters,actor_id}') = 0 THEN '***@***'
             WHEN position('@' IN detail #>> '{filters,actor_id}') <= 2
               THEN '***@' || substr(detail #>> '{filters,actor_id}', position('@' IN detail #>> '{filters,actor_id}') + 1)
             ELSE left(detail #>> '{filters,actor_id}', 1) || '***@'
                  || substr(detail #>> '{filters,actor_id}', position('@' IN detail #>> '{filters,actor_id}') + 1)
           END))
   WHERE action = 'export_data'
     AND detail #>> '{filters,actor_id}' IS NOT NULL
     AND detail #>> '{filters,actor_id}' NOT LIKE '%***@%'
     AND detail #>> '{filters,actor_id}' !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
  GET DIAGNOSTICS exportaciones = ROW_COUNT;

  -- 5. La comprobación: ninguna clave pendiente y ningún valor que SEA un
  --    correo, a cualquier profundidad. Lo ya enmascarado no cuenta.
  SELECT count(*) INTO quedan
    FROM audit_logs AS a
   WHERE a.detail->'email' IS NOT NULL OR a.detail->'anterior' IS NOT NULL OR a.detail->'nuevo' IS NOT NULL
      OR EXISTS (
           SELECT 1
             FROM jsonb_path_query(a.detail, 'strict $.**') AS v
            WHERE jsonb_typeof(v) = 'string'
              AND (v #>> '{}') ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'
              AND (v #>> '{}') NOT LIKE '%***@%'
         );
  IF quedan > 0 THEN
    RAISE EXCEPTION 'Quedan % filas con un correo en claro. No se ha guardado nada.', quedan
      USING HINT = 'Revisar qué acción las escribe antes de volver a ejecutar el script.';
  END IF;

  IF ensayo THEN
    RAISE EXCEPTION 'ENSAYO, no se ha guardado nada. Con correo en claro había: %. Se anotaría la cuenta a % logins fallidos y se enmascararían % correos, % correcciones de dominio y % filtros de exportación. No quedaría ninguno en claro.',
      antes, destinos, correos, correcciones, exportaciones
      USING HINT = 'Para aplicarlo, cambiar ensayo := true por false y volver a ejecutar.';
  END IF;

  RAISE NOTICE 'Hecho. Con correo en claro había: %. Cuenta anotada a % logins fallidos; enmascarados % correos, % correcciones de dominio y % filtros de exportación. No queda ninguno en claro.',
    antes, destinos, correos, correcciones, exportaciones;
END
$$;
