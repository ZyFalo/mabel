import Avatar from '../layout/barraLateral/Avatar'
import { getInitials } from '../layout/barraLateral/ayudas'

interface ResumenDeLaCuentaProps {
  nombre: string | null
  correo: string
}

/**
 * Quién tiene la sesión abierta, al pie del menú de Ajustes en escritorio.
 *
 * Solo informa: el nombre se cambia en Cuenta y el correo no se cambia desde
 * Ajustes. Usa el mismo avatar de iniciales que el menú de la cuenta de la
 * barra lateral, para que la persona se reconozca igual en los dos sitios. En
 * el móvil no se muestra (`settings.css`): allí el menú es la fila de pestañas.
 */
export default function ResumenDeLaCuenta({ nombre, correo }: ResumenDeLaCuentaProps) {
  if (!nombre && !correo) return null
  return (
    <div className="ajustes-resumen-cuenta">
      <Avatar initials={getInitials(nombre, correo)} size={34} />
      <div className="ajustes-resumen-texto">
        {nombre ? <span className="ajustes-resumen-nombre">{nombre}</span> : null}
        <span className="ajustes-resumen-correo" title={correo}>
          {correo}
        </span>
      </div>
    </div>
  )
}
