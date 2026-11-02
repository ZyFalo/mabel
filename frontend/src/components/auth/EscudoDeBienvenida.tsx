import EscudoDeLaInstitucion from '../ui/EscudoDeLaInstitucion'

/**
 * El escudo de la institución, centrado encima del título de la columna blanca,
 * en escritorio (decisión 79 del PO, 2026-11-02). Ocupa el sitio del círculo con
 * la cara de Mabel, que el PO retiró de todas las pantallas de la entrada: la
 * entrada vuelve a tener el escudo, y Mabel se queda en la lámina del panel rojo.
 *
 * La usan la portada, «Iniciar sesión» y «Recuperar contraseña», donde cabe sin
 * bajar la acción principal de la pantalla. Es decorativo: el nombre de la
 * institución ya está en el panel. Dónde se pinta lo dice `index.css` (bloque
 * «La entrada con Mabel»).
 */
export default function EscudoDeBienvenida() {
  return (
    <span className="entrada-bienvenida" aria-hidden="true">
      <EscudoDeLaInstitucion size={72} variant="color" alt="" />
    </span>
  )
}
