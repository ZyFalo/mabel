import { PAYLOAD_KEY_LABEL } from './vocabulario'
import { formatPayloadValue } from './ayudas'

export default function ResumenDelEvento({ entradas }: { entradas: [string, unknown][] }) {
  return (
    <ul className="resumen-del-evento">
      {entradas.map(([k, v]) => (
        <li key={k}>
          <span className="resumen-del-evento__clave">{PAYLOAD_KEY_LABEL[k] ?? k}</span>:{' '}
          {formatPayloadValue(k, v)}
        </li>
      ))}
    </ul>
  )
}
