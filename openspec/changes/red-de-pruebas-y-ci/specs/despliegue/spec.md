## ADDED Requirements

### Requirement: La imagen de producción no contiene el emisor de tokens de prueba
La imagen Docker que se despliega NO SHALL contener `backend/scripts/token_de_prueba.py`. El archivo SHALL seguir en el repositorio, porque lo usan los e2e, y sus dos guardas en `main()` (dominio público y base remota) SHALL tener prueba.

#### Scenario: Construcción de la imagen
- **WHEN** se construye la imagen con el `Dockerfile` y el `.dockerignore` del repositorio
- **THEN** `scripts/token_de_prueba.py` no está dentro de la imagen
- **Verificado por**: `backend/tests/test_despliegue.py::test_dockerignore_excluye_el_emisor_de_tokens` y, si Docker está disponible, la construcción local (tarea 5.2)

#### Scenario: main() con un dominio público configurado
- **GIVEN** `CANONICAL_HOST` con un dominio
- **WHEN** se ejecuta `main()`
- **THEN** termina sin emitir ningún token
- **Verificado por**: `backend/tests/test_token_de_prueba.py::test_main_se_niega_con_dominio_publico`

#### Scenario: main() con una base remota
- **GIVEN** `DATABASE_URL` apuntando a un host que no es local
- **WHEN** se ejecuta `main()`
- **THEN** termina sin emitir ningún token
- **Verificado por**: `backend/tests/test_token_de_prueba.py::test_main_se_niega_con_base_remota`

#### Scenario: Guarda invertida
- **WHEN** se quita cualquiera de las dos comprobaciones de `main()`
- **THEN** falla su prueba
- **Verificado por**: mutaciones M11 y M12 del diseño
