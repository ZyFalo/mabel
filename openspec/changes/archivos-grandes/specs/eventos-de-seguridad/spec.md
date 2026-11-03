## ADDED Requirements

### Requirement: La cola de crisis y Reportes comparten el formulario de cambio de estado sin mezclar vocabularios
La cola de crisis y Reportes SHALL cambiar el estado con un único componente, `FormularioDeEstado` (`components/admin/FormularioDeEstado.tsx`), que recibe de cada pantalla sus transiciones, sus etiquetas, sus textos y la función que guarda.
- Cada pantalla SHALL conservar su vocabulario: la cola de crisis, el de `constants/estadosDeEventos.ts` («Sin revisar / Revisado / Resuelto»), y Reportes, el suyo.
- El formulario SHALL enviar el estado elegido y la nota sin espacios en los bordes, u omitirla si queda vacía.
- NO SHALL admitir notas de más de `NOTA_DE_REVISION_MAX` caracteres.
- El formulario no muestra ni usa la identidad del estudiante.

#### Scenario: Guardar en la cola de crisis
- **GIVEN** un evento en estado `active`
- **WHEN** quien revisa pulsa «Marcar como revisado», escribe una nota con espacios en los bordes y confirma
- **THEN** sale `PATCH /admin/safety-events/{id}` con `status: "reviewed"` y la nota recortada, y el aviso dice «Evento marcado como «Revisado».»
- **Verificado por**: `frontend/src/pages/admin/__pruebas__/cambio-de-estado.test.tsx`, caso «guarda el estado y la nota recortada, y avisa con el vocabulario de la cola»

#### Scenario: Guardar en Reportes
- **GIVEN** un reporte en estado `open`
- **WHEN** el administrador pulsa «Empezar a revisar», deja la nota vacía y confirma
- **THEN** sale `PATCH /admin/reports/{id}` con `status: "triaged"` y sin nota, y el aviso dice «Reporte actualizado a "En revisión".»
- **Verificado por**: `frontend/src/pages/admin/__pruebas__/cambio-de-estado.test.tsx`, caso «guarda el estado, omite la nota vacía y avisa con el vocabulario de Reportes»

#### Scenario: Un conflicto de estado
- **WHEN** el servidor responde 409 en cualquiera de las dos pantallas
- **THEN** el aviso usa el texto de conflicto de esa pantalla y el formulario sigue abierto
- **Verificado por**: `frontend/src/pages/admin/__pruebas__/cambio-de-estado.test.tsx`, casos «un 409 usa el texto de conflicto de la cola y deja el formulario abierto» y «un 409 usa el texto de conflicto de Reportes y deja el formulario abierto»

#### Scenario: Sin transiciones posibles
- **WHEN** se abre un evento resuelto o un reporte cerrado
- **THEN** no se ofrece ninguna acción y se muestra el texto de cierre de esa pantalla
- **Verificado por**: `frontend/src/pages/admin/__pruebas__/cambio-de-estado.test.tsx`, casos «un evento resuelto no ofrece acciones» y «un reporte cerrado no ofrece acciones»

#### Scenario: Guarda invertida
- **WHEN** se quita el recorte de la nota, la cola recibe el aviso de éxito de Reportes, se quita el tope del campo o cambia el texto de conflicto de una pantalla
- **THEN** falla el caso afectado; el tope lo vigilan, en las dos pantallas a la vez, los casos «el campo de notas de la cola no admite más de 2 000 caracteres» y «el de Reportes, tampoco» de `estados-de-eventos-en-el-panel.test.tsx`
- **Verificado por**: mutaciones M10, M11, M12 y M13 del diseño
