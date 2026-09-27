## ADDED Requirements

### Requirement: Ningún tamaño de letra es fraccionario
Ningún archivo de `frontend/src`, fuera de las pruebas, SHALL declarar un tamaño de letra fraccionario:
- ni en un estilo en línea (`fontSize: 12.5` o `fontSize: '12.5px'`);
- ni en una clase de Tailwind (`text-[12.5px]`);
- ni en un `.css` (`font-size: 12.5px`).

Cada tamaño SHALL salir de la escala `--text-*`: en línea, con `var(--text-…)`; en Tailwind, con la utilidad con nombre, que en este proyecto resuelve al token. La conversión SHALL elegir el token más cercano y, en empate, el mayor:
- 10,5 y 11,5 → `--text-xs`;
- 12,5 → `--text-sm`;
- 13,5 → `--text-base`;
- 14,5 → `--text-md`.

#### Scenario: El panel
- **WHEN** se recorre el código de `frontend/src/pages/admin/` y `frontend/src/components/admin/`
- **THEN** no hay ningún tamaño fraccionario
- **Verificado por**: `frontend/src/test/escala-tipografica.test.ts`, caso «ningún tamaño de letra fraccionario en el panel» (por crear)

#### Scenario: El resto del frontend
- **WHEN** se recorre el resto de `frontend/src`, fuera de las pruebas
- **THEN** tampoco hay ninguno
- **Verificado por**: `frontend/src/test/escala-tipografica.test.ts`, caso «ni en el resto del frontend» (por crear)

#### Scenario: La propuesta sigue la regla
- **WHEN** la prueba encuentra 10,5, 11,5, 12,5, 13,5 o 14,5
- **THEN** su mensaje nombra el archivo y la línea y propone `--text-xs`, `--text-xs`, `--text-sm`, `--text-base` o `--text-md`
- **Verificado por**: `frontend/src/test/escala-tipografica.test.ts`, caso «la propuesta sigue la regla: el token más cercano y, en empate, el mayor» (por crear)

#### Scenario: Lo que se ve
- **WHEN** se comparan las capturas de antes y de después, del panel a 1440 y 768 px y de las pantallas del estudiante afectadas a 390 y 1440 px
- **THEN** no aparece ningún recorte, solape ni salto de línea nuevo, y todo lo pulsable sigue llegando a 24 × 24 px
- **Verificado por**: la revisión de las capturas por el PO (tareas 9.4 y 10.4), y `frontend/e2e/objetivos-tactiles.spec.ts`, `responsive.spec.ts` y `cabecera-comun.spec.ts` (existentes)

#### Scenario: Guarda invertida
- **WHEN** alguien escribe un tamaño fraccionario en línea, en una clase o en un `.css`, en el panel o fuera
- **THEN** la prueba falla con el archivo, la línea y el token propuesto
- **Verificado por**: mutaciones M22, M22b, M22c y M22d del diseño
