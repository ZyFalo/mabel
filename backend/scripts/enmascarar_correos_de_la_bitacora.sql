-- Enmascara los correos en claro que quedan en `audit_logs.detail` (R-1, D-04).
--
-- Por qué. Hasta el 2026-09-22 el registro, el login fallido y la
-- recuperación de contraseña escribían el correo tal cual en la bitácora, y
-- `GET /admin/logs` se lo devolvía íntegro al administrador. El código ya
-- escribe `email_masked` y el listado filtra al leer, pero las filas viejas
-- siguen en la base con el correo en claro: cualquiera con acceso a la base
-- —o a una copia de seguridad— los lee sin pasar por el panel.
--
-- Qué hace, en una sola transacción:
--   1. Da a cada login fallido antiguo la cuenta intentada como destino,
--      igual que hace el código nuevo. Sin esto, al enmascarar se perdería la
--      única forma de encontrar esas filas cuando la persona borra su cuenta,
--      y su IP sobreviviría al borrado (ver `audit_service.anonimizar_bitacora`).
--   2. `email` → `email_masked`, en todas las acciones.
--   3. `anterior`/`nuevo` → `anterior_masked`/`nuevo_masked`: las dos
--      correcciones de dominio del 2026-09-19 (D-24), que se insertaron a mano
--      con un SQL que llevaba los correos en claro.
--   4. El filtro «Actor» de las exportaciones de la bitácora, que guardaba lo
--      tecleado: todo lo que no sea un UUID, porque un trozo de correo sin
--      arroba («ana.perez») identifica igual. En producción no hay ninguna
--      exportación (2026-09-22); el paso está para que el script siga siendo
--      correcto si alguien exporta antes del despliegue.
--   5. Comprueba que no queda NINGÚN valor que sea un correo en claro, a
--      cualquier profundidad. Si queda uno, aborta y no se guarda nada.
--
-- Enmascarado = la misma regla que `app/core/enmascarado.py::mask_email`:
-- `ana.perez@dominio` → `a***@dominio`; una parte local de 0 o 1 caracteres
-- → `***@dominio`; algo sin arroba → `***@***`.
--
-- CUÁNDO: después de desplegar el código de R-1. Antes, cada registro o
-- login fallido nuevo volvería a escribir un correo en claro. Es idempotente:
-- ejecutarlo otra vez no cambia nada, así que si entró alguna fila entre el
-- despliegue y la ejecución, basta con repetirlo.
--
-- CÓMO: entero, de una vez, con psql o el cliente habitual (en DBeaver,
-- «Ejecutar script», Alt+X). Para ensayarlo sin guardar nada, cambiar el
-- COMMIT del final por ROLLBACK: las consultas de antes y después muestran lo
-- mismo, y la base queda como estaba. No usa el operador `?` de JSONB a
-- propósito: DBeaver y otros clientes JDBC lo toman por un parámetro. En su
-- lugar, `detail->'clave' IS NOT NULL`, que es lo mismo.
--
-- Cifras esperadas en producción, medidas el 2026-09-22 con el usuario de
-- solo lectura: 64 filas con `email` (41 logins fallidos, 15 registros,
-- 6 recuperaciones, 2 correcciones de dominio); 29 de esos logins fallidos
-- corresponden a una cuenta que existe. Si al ejecutarlo salen más, es que
-- entraron filas nuevas antes del despliegue: se enmascaran igual.

BEGIN;

CREATE OR REPLACE FUNCTION pg_temp.enmascarar(correo text) RETURNS text
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE
    WHEN correo IS NULL THEN NULL
    WHEN position('@' IN correo) = 0 THEN '***@***'
    -- La arroba en la posición 1 o 2 = parte local de 0 o 1 caracteres. No se
    -- enseña ni la inicial: con una sola letra, la inicial ES el correo.
    WHEN position('@' IN correo) <= 2 THEN '***@' || substr(correo, position('@' IN correo) + 1)
    ELSE left(correo, 1) || '***@' || substr(correo, position('@' IN correo) + 1)
  END
$$;

-- 0. Antes: qué filas se van a tocar. Solo cuentas, ningún valor.
SELECT action, count(*) AS filas_con_correo_en_claro
  FROM audit_logs
 WHERE detail->'email' IS NOT NULL OR detail->'anterior' IS NOT NULL OR detail->'nuevo' IS NOT NULL
    OR (action = 'export_data'
        AND detail #>> '{filters,actor_id}' IS NOT NULL
        AND detail #>> '{filters,actor_id}' NOT LIKE '%***@%'
        AND detail #>> '{filters,actor_id}'
            !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
 GROUP BY action
 ORDER BY action;

-- 1. La cuenta intentada, como destino de los logins fallidos antiguos. Va
--    ANTES del enmascarado: es la última vez que se puede leer el correo.
--    Sin distinguir mayúsculas ni espacios, como el inicio de sesión desde el
--    2026-09-22 (`schemas/auth.py::normalizar_correo`): «Ana.Perez@…» era un
--    intento contra la cuenta de ana.perez aunque entonces no la encontrara.
UPDATE audit_logs AS a
   SET target_id = u.id
  FROM users AS u
 WHERE a.action = 'user_login_failed'
   AND a.target_id IS NULL
   AND a.detail->'email' IS NOT NULL
   AND lower(u.email) = lower(btrim(a.detail->>'email'));

-- 2. `email` → `email_masked`.
UPDATE audit_logs
   SET detail = (detail - 'email')
             || jsonb_build_object('email_masked', pg_temp.enmascarar(detail->>'email'))
 WHERE detail->'email' IS NOT NULL;

-- 3. Las correcciones de dominio del 2026-09-19. `jsonb_strip_nulls`: si una
--    fila tuviera solo una de las dos claves, la otra no aparece como `null`,
--    que el panel leería como un dato perdido.
UPDATE audit_logs
   SET detail = (detail - 'anterior' - 'nuevo')
             || jsonb_strip_nulls(jsonb_build_object(
                  'anterior_masked', pg_temp.enmascarar(detail->>'anterior'),
                  'nuevo_masked',    pg_temp.enmascarar(detail->>'nuevo')))
 WHERE action = 'profile_updated'
   AND (detail->'anterior' IS NOT NULL OR detail->'nuevo' IS NOT NULL);

-- 4. El filtro «Actor» de una exportación de la bitácora: todo lo que no sea
--    un UUID. Un trozo sin arroba («ana.perez») queda como `***@***`: no se
--    puede enmascarar a medias, y dice tanto como el correo entero.
UPDATE audit_logs
   SET detail = jsonb_set(detail, '{filters,actor_id}',
                          to_jsonb(pg_temp.enmascarar(detail #>> '{filters,actor_id}')))
 WHERE action = 'export_data'
   AND detail #>> '{filters,actor_id}' IS NOT NULL
   AND detail #>> '{filters,actor_id}' NOT LIKE '%***@%'
   AND detail #>> '{filters,actor_id}'
       !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';

-- 5. La comprobación: ninguna clave pendiente, y ningún valor que SEA un
--    correo, a cualquier profundidad. Es la misma regla que el filtro de
--    lectura (`bitacora_para_el_administrador.py`): un texto que MENCIONA un
--    correo —una nota de revisión, por ejemplo— no cuenta, porque lo escribió
--    una persona y no es un campo de correo. Lo ya enmascarado tampoco.
DO $$
DECLARE
  quedan integer;
BEGIN
  SELECT count(*) INTO quedan
    FROM audit_logs AS a
   WHERE a.detail->'email' IS NOT NULL OR a.detail->'anterior' IS NOT NULL OR a.detail->'nuevo' IS NOT NULL
      OR EXISTS (
           SELECT 1
             FROM jsonb_path_query(a.detail, 'strict $.**') AS v
            WHERE jsonb_typeof(v) = 'string'
              AND (v #>> '{}') ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
              AND (v #>> '{}') NOT LIKE '%***@%'
         );
  IF quedan > 0 THEN
    RAISE EXCEPTION 'Quedan % filas con un correo en claro. No se ha guardado nada.', quedan
      USING HINT = 'Revisar qué acción las escribe antes de volver a ejecutar el script.';
  END IF;
END
$$;

-- 6. Después: lo mismo, ya enmascarado, y cuántos logins fallidos tienen destino.
--    Puede salir alguna fila más que en el paso 0: aquí cuentan también las
--    que el código nuevo escribió ya enmascaradas desde el despliegue.
SELECT action,
       count(*) AS filas_enmascaradas,
       count(*) FILTER (WHERE target_id IS NOT NULL) AS con_destino
  FROM audit_logs
 WHERE detail->'email_masked' IS NOT NULL OR detail->'anterior_masked' IS NOT NULL
 GROUP BY action
 ORDER BY action;

COMMIT;
