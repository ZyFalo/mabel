/**
 * El rol de una cuenta, del mismo color en todo el panel.
 *
 * Hasta el 2026-10-17 Usuarios y la Bitácora tenían cada una su mapa, y el
 * rol de administración era gris en una y rojo de marca en la otra (⑬,
 * CON2-01b). Gana la paleta que documenta `ADMIN_PANEL.md` §10.4, la de la
 * Bitácora, que es donde el rol sirve para rendir cuentas: administración en
 * el rojo de marca, estudiante en azul, revisión clínica en ámbar y el
 * sistema en gris. Un rol desconocido se pinta gris y con su identificador,
 * en vez de disfrazarse de otro (`formatRole`).
 */
import Chip from './Chip'
import type { ColorDeChip } from './paletaDeChip'
import { ROLE_LABEL_COMPACT, formatRole } from '../../constants/roles'

const COLOR_DEL_ROL: Record<string, ColorDeChip> = {
  admin: 'marca',
  student: 'azul',
  clinical_reviewer: 'ambar',
  system: 'gris',
}

interface ChipDeRolProps {
  rol: string | null | undefined
  /** «Admin» y «Rev. clínica» en vez del nombre entero, para tablas densas. */
  compacto?: boolean
}

export default function ChipDeRol({ rol, compacto = false }: ChipDeRolProps) {
  const clave = rol ?? ''
  const nombre = compacto ? (ROLE_LABEL_COMPACT[clave] ?? formatRole(rol)) : formatRole(rol)
  return <Chip color={COLOR_DEL_ROL[clave] ?? 'gris'}>{nombre}</Chip>
}
