# escala-tipografica Specification

## Purpose
TBD - created by archiving change repaso-del-panel. Update Purpose after archive.
## Requirements
### Requirement: Ningún tamaño de letra fraccionario en el panel, y ninguno nuevo en el resto
Ningún archivo de `frontend/src/pages/admin/`, `frontend/src/components/admin/` ni del CSS del panel SHALL declarar un tamaño de letra fraccionario: ni en un estilo en línea (`fontSize: 12.5`), ni en una clase de Tailwind (`text-[12.5px]`), ni en un `.css` (`font-size: 12.5px`). Cada tamaño SHALL salir de la escala `--text-*`: en línea, con `var(--text-…)`; en Tailwind, con la utilidad con nombre. La conversión SHALL elegir el token más cercano y, en empate, el mayor: 10,5 y 11,5 → `--text-xs`; 12,5 → `--text-sm`; 13,5 → `--text-base`; 14,5 → `--text-md`. En el resto de `frontend/src`, fuera de las pruebas, el número de tamaños fraccionarios NO SHALL crecer.

#### Scenario: El panel
- **WHEN** se recorre el código del panel
- **THEN** no hay ningún tamaño fraccionario
- **Verificado por**: `frontend/src/test/escala-tipografica.test.ts`, caso «ningún tamaño de letra fraccionario en el panel»

#### Scenario: El resto no crece
- **WHEN** se recorre el resto de `frontend/src`
- **THEN** hay como mucho los tamaños fraccionarios que había el 2026-10-17
- **Verificado por**: `frontend/src/test/escala-tipografica.test.ts`, caso «en el resto del frontend no aparecen nuevos»

#### Scenario: La propuesta sigue la regla
- **WHEN** la prueba encuentra 10,5, 11,5, 12,5, 13,5 o 14,5
- **THEN** su mensaje nombra el archivo y la línea y propone `--text-xs`, `--text-xs`, `--text-sm`, `--text-base` o `--text-md`
- **Verificado por**: `frontend/src/test/escala-tipografica.test.ts`, caso «la propuesta sigue la regla: el token más cercano y, en empate, el mayor»

#### Scenario: Guarda invertida
- **WHEN** aparece `fontSize: 12.5` en el panel, o un fraccionario nuevo fuera de él
- **THEN** falla la prueba, con el archivo y la línea
- **Verificado por**: mutaciones D1P-M20 y D1P-M20b del diseño

