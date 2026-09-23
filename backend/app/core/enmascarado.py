"""El enmascarado de correos del panel (D-04), en un solo sitio.

Estaba escrito dos veces con la misma regla —en `users_service` y en el
router de la bitácora—, y desde el 2026-09-22 lo usan también el registro,
el inicio de sesión fallido y la recuperación de contraseña, que escriben en
la bitácora el correo ya enmascarado (R-1 de la auditoría del 2026-09-20).
Tres dominios distintos importando la función de un servicio del panel
habría sido la dependencia al revés.

`email_service._enmascarar` NO es una copia de esto: sirve a los logs de
envío de correo, con otro formato y otro propósito.
"""


def mask_email(email: str | None) -> str:
    """`ana.perez@academia.umb.edu.co` → `a***@academia.umb.edu.co` (D-04)."""
    if not email or "@" not in email:
        return "***@***"
    local, _, domain = email.partition("@")
    if not local:
        return f"***@{domain}"
    # Una parte local de UN solo carácter no se enmascara: se muestra
    # entera. Como `***` es literal y no proporcional a la longitud, quien
    # lee `a***@dominio` sabe que la parte local es exactamente «a», y el
    # correo queda reconstruido. Por eso, por debajo de dos caracteres se
    # oculta del todo.
    #
    # Hoy la UMB no reparte cuentas de una letra, pero esta función escribe
    # rastros que quedan en `audit_logs.detail`: lo que se enmascare mal
    # aquí no se borra solo. Detectado el 2026-09-15 al escribir las pruebas
    # de D-04.
    if len(local) < 2:
        return f"***@{domain}"
    return f"{local[0]}***@{domain}"
