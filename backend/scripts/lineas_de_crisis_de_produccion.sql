-- Escribe en producción las líneas de crisis que decidió el PO (cambio
-- `seguridad-del-estudiante`, tareas 4.2 y 4.3).
--
-- Por qué. `system_config.sos_hotline_numbers` está vacía en producción desde el
-- 2026-09-18, así que el chat y el panel SOS enseñan su respaldo. El PO decidió
-- el 2026-09-25 las líneas definitivas: 123, 106 y 155 —las que nombra el
-- prompt fijo del fine-tune— más la línea de Bienestar UMB.
--
-- LA VÍA RECOMENDADA ES EL PANEL (decisión del PO del 2026-09-26): Configuración,
-- sección 03, una vez desplegada la regla común de número marcable. El panel
-- valida y deja la misma fila en la bitácora. Este bloque es el respaldo, por si
-- el panel no se puede usar.
--
-- CUÁNDO: después de desplegar la regla común (`abb54cc`). Antes, el panel SOS
-- descartaba las líneas de tres dígitos: escribirlas no servía de nada.
--
-- Qué hace, en un solo bloque (todo o nada):
--   1. Aborta si el número de Bienestar UMB sigue siendo el marcador.
--   2. Valida cada línea con la regla común (la de `validate_sos_hotline_numbers`
--      y la del panel SOS): nombre no vacío y número de 3 dígitos, o de 7 a 12,
--      solo 0-9.
--   3. Aborta si la cuenta que firma el cambio no es de administrador. Se nombra
--      por su UUID, nunca por su correo.
--   4. Si la lista ya es esa, no escribe nada: se puede repetir sin duplicar la
--      bitácora.
--   5. Escribe `value`, `updated_by` y `updated_at`.
--   6. Inserta la misma fila `change_config` que escribe el panel: actor, rol
--      `admin`, `target_type = 'system_config'` y `detail` con `key`,
--      `old_value` y `new_value`. Sin correos.
--
-- CÓMO: rellenar las dos constantes marcadas y ejecutarlo entero, de una vez (en
-- DBeaver, Alt+X).
--   - Con `ensayo CONSTANT boolean := true` no guarda nada: termina A PROPÓSITO
--     con un error que empieza por «ENSAYO» y trae el valor anterior y el nuevo.
--   - Para aplicarlo, cambiar `true` por `false` y ejecutarlo otra vez. Si DBeaver
--     está en modo de commit manual, pulsar Commit al terminar.
--   - Después, comprobarlo con el usuario de solo lectura (tarea 4.4), sin abrir
--     el panel SOS en producción: cada apertura deja un `redirect_shown`.
--
-- La 155 es la línea nacional de orientación a mujeres víctimas de violencia
-- de la Policía Nacional, no una de crisis de salud mental. El PO decidió el
-- 2026-09-26 rotularla con su nombre, y Bienestar lo confirma después (tarea
-- 3.1). Si cambia un rótulo, cambiarlo aquí y en los dos archivos de la institución
-- (`core/institucion.py` y `constants/institucion.ts`): `TestCoherenciaConElPanel`
-- compara los tres.
--
-- Como el script de la bitácora, no usa el operador de interrogación de JSONB ni
-- las clases de caracteres entre dos puntos, que DBeaver puede tomar por
-- parámetros.

DO $$
DECLARE
  ensayo           CONSTANT boolean := true;
  -- El número de la línea de Bienestar UMB, solo dígitos. Lo da el PO (4.1).
  numero_bienestar CONSTANT text := 'NUMERO_DE_BIENESTAR_UMB';
  -- La cuenta de administrador que firma el cambio, por su UUID:
  --   SELECT id, display_name FROM users WHERE role = 'admin';
  administrador    CONSTANT text := 'UUID_DE_LA_CUENTA_DE_ADMINISTRADOR';
  nuevas           jsonb;
  anteriores       jsonb;
  actor            uuid;
  entrada          jsonb;
BEGIN
  IF numero_bienestar = 'NUMERO_DE_BIENESTAR_UMB' THEN
    RAISE EXCEPTION 'Falta el número de Bienestar UMB: la constante sigue con el marcador. No se ha guardado nada.'
      USING HINT = 'Rellenar numero_bienestar con el número que dé el PO, solo dígitos.';
  END IF;

  nuevas := jsonb_build_array(
    jsonb_build_object('name', 'Línea 106 — Apoyo psicológico', 'number', '106'),
    jsonb_build_object('name', 'Línea 123 — Emergencias', 'number', '123'),
    jsonb_build_object('name', 'Línea 155 — Mujeres víctimas de violencia', 'number', '155'),
    jsonb_build_object('name', 'Bienestar UMB', 'number', numero_bienestar)
  );

  FOR entrada IN SELECT value FROM jsonb_array_elements(nuevas) LOOP
    IF coalesce(btrim(entrada->>'name'), '') = '' THEN
      RAISE EXCEPTION 'Una línea no tiene nombre (%). No se ha guardado nada.', entrada;
    END IF;
    IF jsonb_typeof(entrada->'number') <> 'string' OR (entrada->>'number') !~ '^([0-9]{3}|[0-9]{7,12})$' THEN
      RAISE EXCEPTION 'El número de «%» no se puede marcar (%): solo dígitos, 3 o de 7 a 12. No se ha guardado nada.',
        entrada->>'name', entrada->>'number';
    END IF;
  END LOOP;

  IF administrador !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    RAISE EXCEPTION 'Falta la cuenta de administrador que firma el cambio: la constante no es un UUID. No se ha guardado nada.'
      USING HINT = 'SELECT id, display_name FROM users WHERE role = ''admin'';';
  END IF;
  SELECT id INTO actor FROM users WHERE id = administrador::uuid AND role = 'admin';
  IF actor IS NULL THEN
    RAISE EXCEPTION 'La cuenta % no existe o no es de administrador. No se ha guardado nada.', administrador;
  END IF;

  SELECT value INTO anteriores FROM system_config WHERE key = 'sos_hotline_numbers' FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'No existe la clave sos_hotline_numbers en system_config. No se ha guardado nada.';
  END IF;

  IF anteriores = nuevas THEN
    RAISE NOTICE 'Las líneas ya son esas: no se escribe nada ni se añade otra fila a la bitácora.';
    RETURN;
  END IF;

  IF ensayo THEN
    RAISE EXCEPTION 'ENSAYO, no se ha guardado nada. Antes: %. Después: %.', anteriores, nuevas
      USING HINT = 'Para aplicarlo, cambiar ensayo := true por false y volver a ejecutar.';
  END IF;

  UPDATE system_config
     SET value = nuevas, updated_by = actor, updated_at = now()
   WHERE key = 'sos_hotline_numbers';

  INSERT INTO audit_logs (actor_id, actor_role, action, target_type, target_id, detail, ip_address)
  VALUES (actor, 'admin', 'change_config', 'system_config', NULL,
          jsonb_build_object('key', 'sos_hotline_numbers', 'old_value', anteriores, 'new_value', nuevas),
          NULL);

  RAISE NOTICE 'Hecho. Antes: %. Después: %.', anteriores, nuevas;
END
$$;
