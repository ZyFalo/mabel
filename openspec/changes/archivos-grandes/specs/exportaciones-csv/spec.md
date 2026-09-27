## MODIFIED Requirements

### Requirement: Ninguna exportación CSV empieza sin clave de seudónimos
Las cuatro exportaciones CSV del panel (métricas, bitácora, cola de crisis y reportes) SHALL comprobar que existe la clave de seudónimos antes de abrir el flujo de respuesta.
- Si no existe, SHALL responder con error sin enviar ninguna fila y sin registrar la exportación en la bitácora.
- La comprobación SHALL hacerse en un solo sitio, `respuesta_csv()`, por el que pasan las cuatro.

#### Scenario: Exportación sin clave
- **GIVEN** un entorno sin clave de seudónimos
- **WHEN** el administrador pide cualquiera de las cuatro exportaciones
- **THEN** la respuesta es un error, no contiene ninguna fila y la bitácora no registra ninguna exportación
- **Verificado por**: `backend/tests/test_exportaciones_sin_clave.py::test_ninguna_exportacion_empieza_sin_clave` (parametrizada por ruta y, en métricas, por pestaña)

#### Scenario: Ninguna exportación queda fuera de la prueba
- **WHEN** aparece en cualquier router una ruta cuyo path termina en `.csv`
- **THEN** la prueba de la clave la cubre, o falla nombrándola; en métricas se prueban las cinco pestañas
- **Verificado por**: `backend/tests/test_exportaciones_sin_clave.py::test_todas_las_exportaciones_csv_estan_cubiertas` (mutación M16 del diseño de `red-de-pruebas-y-ci`: una exportación nueva sin cubrir)

#### Scenario: Guarda invertida
- **WHEN** se quita `exigir_clave()` de `respuesta_csv()`, o lo que una ruta registra antes de abrir el flujo pasa a ejecutarse antes de la clave
- **THEN** fallan los casos de todas las exportaciones o, en el segundo caso, los de métricas y bitácora, porque queda registrada una exportación que no se produjo
- **Verificado por**: mutaciones M18 y M19 del diseño de `archivos-grandes`. La M8 de `red-de-pruebas-y-ci` (quitar la llamada de una ruta) deja de tener objeto: las rutas ya no la hacen.

## ADDED Requirements

### Requirement: Una sola función arma las respuestas CSV del panel
Las rutas de exportación CSV del panel SHALL construir su respuesta con `respuesta_csv()` (`app/routers/admin/exportacion_csv.py`).
- Ninguna ruta SHALL crear por su cuenta un `StreamingResponse` de `text/csv` ni llamar a `exigir_clave()`.
- Lo que una ruta registra antes de abrir el flujo SHALL pasarse a `respuesta_csv()`, que lo ejecuta después de comprobar la clave y antes de enviar la primera fila.

#### Scenario: Ninguna ruta arma su propia respuesta
- **WHEN** se recorren los módulos de `app/routers/`
- **THEN** ninguno, salvo `exportacion_csv.py`, crea un `StreamingResponse` con `media_type="text/csv"` ni llama a `exigir_clave()`
- **Verificado por**: `backend/tests/test_respuesta_csv.py::test_ninguna_ruta_arma_su_propia_respuesta_csv` y `::test_solo_respuesta_csv_exige_la_clave`

#### Scenario: Primero la clave, después el registro y después las filas
- **GIVEN** una exportación que registra algo antes de abrir el flujo
- **WHEN** se pide con clave
- **THEN** se comprueba la clave, después se ejecuta el registro y después sale la primera fila
- **Verificado por**: `backend/tests/test_respuesta_csv.py::test_lo_de_antes_de_abrir_va_despues_de_la_clave`

#### Scenario: Guarda invertida
- **WHEN** una ruta vuelve a armar su propio `StreamingResponse` de `text/csv`
- **THEN** falla la prueba estructural nombrando el archivo
- **Verificado por**: mutación M20 del diseño

### Requirement: El formato de cada exportación CSV está fijado
Para unas mismas filas, cada exportación SHALL producir exactamente los mismos bytes que antes de consolidarse: reportes, cola de crisis, bitácora y las cinco pestañas de métricas.
- Eso incluye la cabecera, los separadores, las comillas, el fin de línea y el nombre del archivo en `Content-Disposition`.
- Cada identificador SHALL seguir firmado en el espacio de seudónimos de su exportación.
- Cambiar el formato SHALL hacerse a propósito, actualizando la referencia de la prueba en el mismo commit.

#### Scenario: Los mismos bytes
- **GIVEN** unas filas fijas, con comas, comillas, saltos de línea, tildes y valores vacíos, y una clave de prueba fija
- **WHEN** se pide cada exportación
- **THEN** el cuerpo y las cabeceras coinciden byte a byte con la referencia guardada antes del cambio
- **Verificado por**: `backend/tests/test_formato_de_las_exportaciones.py::test_cada_exportacion_produce_los_mismos_bytes` (parametrizada por exportación y pestaña)

#### Scenario: Las mismas descargas en producción
- **GIVEN** un rango de fechas cerrado en el pasado y la misma clave de seudónimos
- **WHEN** el PO descarga las exportaciones antes y después del despliegue
- **THEN** los archivos son idénticos según `cmp`
- **Verificado por**: la comprobación tras el despliegue (tarea 12.5)

#### Scenario: Guarda invertida
- **WHEN** cambia el fin de línea, las comillas o el nombre del archivo, o una exportación firma en otro espacio de seudónimos
- **THEN** falla el caso de esa exportación; el cambio de espacio lo detecta también `backend/tests/test_espacios_de_seudonimos.py`
- **Verificado por**: mutaciones M21 y M22 del diseño
