import type { TabId } from '../../types/studentOutlet'

/**
 * Los textos de cada sección de Ajustes, en un solo sitio.
 *
 * El título y la descripción se ven dos veces según el ancho: en escritorio, en
 * la cabecera del contenido (junto a la ×); en el móvil, arriba de la sección,
 * porque allí esa cabecera no se muestra. El subtítulo es el del menú. Con una
 * sola fuente, lo que se lee en un lugar y en el otro no puede separarse.
 */
export interface TextoDeSeccion {
  titulo: string
  subtitulo: string
  descripcion: string
}

export const TEXTO_DE_SECCION: Record<TabId, TextoDeSeccion> = {
  account: {
    titulo: 'Cuenta',
    subtitulo: 'Tu perfil y seguridad',
    descripcion: 'Tu nombre, tu correo y tu contraseña.',
  },
  privacy: {
    titulo: 'Privacidad',
    subtitulo: 'Historial y check-in',
    descripcion: 'Qué guarda Mabel de ti y cómo lo usa.',
  },
  voice: {
    titulo: 'Voz',
    subtitulo: 'Lectura en voz alta y modo voz',
    descripcion: 'Si Mabel te habla en voz alta, y cómo.',
  },
  arco: {
    titulo: 'Mis datos',
    subtitulo: 'Consultar o retirar tus datos',
    descripcion: 'Consulta o retira lo que Mabel guarda de ti.',
  },
}
