import { useMemo } from 'react'
import ChipDeRol from '../ChipDeRol'
import { ROLE_LABEL } from '../../../constants/roles'
import { formatEventType } from '../../../constants/eventTypes'
import { nombreDelEstado } from '../../../constants/estadosDeEventos'
import { SafetyEventAdminItem } from './tipos'
import { ROTULO_DE_BLOQUE } from './vocabulario'
import { avisoDeNotaRetirada, cuandoOcurrio, entradasDelResumen, sanitizePayload } from './ayudas'
import StudentIdentityBlock from './StudentIdentityBlock'
import ActionsForm from './ActionsForm'
import ResumenDelEvento from './ResumenDelEvento'
import { fechaYHora } from '../../../utils/formatoDeFechas'

// Vive en `utils/formatoDeFechas` desde el 2026-10-17 (⑬): era una copia.
const formatDateTime = fechaYHora

export default function ExpandedDetail({
  row,
  onUpdated,
  onOpenStudentFile,
}: {
  row: SafetyEventAdminItem
  onUpdated: (updated: SafetyEventAdminItem | null) => void
  onOpenStudentFile: (userId: string) => void
}) {
  const history = row.notes_history ?? []
  const sanitized = useMemo(() => sanitizePayload(row.payload ?? {}), [row.payload])
  const prettyJson = useMemo(() => {
    try {
      return JSON.stringify(sanitized, null, 2)
    } catch {
      return '{}'
    }
  }, [sanitized])
  const resumen = useMemo(() => entradasDelResumen(row.payload), [row.payload])

  // El orden es el de lo que se viene a hacer (cambio `repaso-del-panel`,
  // 2026-10-17): a quién le pasa, qué pasó, qué hago, qué se hizo ya, y al
  // final los códigos y el registro técnico. Hasta entonces el detalle abría
  // con los códigos y un bloque de JSON y dejaba la acción para el final.
  return (
    <div className="flex flex-col gap-4">
      {/* Identidad primero: lo técnico no sirve de nada si no se sabe a
          quién le está pasando. */}
      <StudentIdentityBlock student={row.student} onOpenStudentFile={onOpenStudentFile} />

      {/* Qué pasó, en palabras: lo mismo que el registro técnico de abajo,
          traducido. Es lo que ya pintaba la línea de tiempo del revisor. */}
      {resumen.length > 0 && (
        <div>
          <p className={`${ROTULO_DE_BLOQUE} mb-1`}>Qué anotó el sistema</p>
          <ResumenDelEvento entradas={resumen} />
        </div>
      )}

      <ActionsForm current={row.status} eventId={row.id} onSuccess={onUpdated} />

      {/* Notes history */}
      <div>
        <p className={`${ROTULO_DE_BLOQUE} mb-2`}>Historial de revisiones</p>
        {history.length === 0 ? (
          <p className="text-[12px] text-ink-500 italic">
            Aún no hay revisiones registradas para este evento.
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {history.map((entry, i) => (
              <li
                key={i}
                className="bg-white border border-gray-200 rounded-md px-3 py-2 text-[12px]"
              >
                {/* El autor solo se pinta si el backend lo manda: las
                    entradas anteriores al rol clínico no llevan `by_role`,
                    y ponerles una firma inventada sería peor que dejarlas
                    sin ella. La trazabilidad completa vive en `audit_logs`
                    (action='review_safety_event'). */}
                <div className="flex flex-wrap items-center mb-1" style={{ gap: 8 }}>
                  <span className="text-[11px] font-semibold text-text-primary/70">
                    {entry.status ? nombreDelEstado(entry.status) : 'Nota'}
                  </span>
                  {/* Quién firmó la revisión, en palabras y con el color de
                      su rol en todo el panel. Lo que no esté en `ROLE_LABEL`
                      no se muestra: antes que enseñar un identificador crudo,
                      mejor no atribuir. */}
                  {entry.by_role && ROLE_LABEL[entry.by_role] && <ChipDeRol rol={entry.by_role} />}
                  <span className="ml-auto text-ink-500 tabular-nums text-[11px] whitespace-nowrap">
                    {entry.at ? formatDateTime(entry.at) : '—'}
                  </span>
                </div>
                <p className="text-text-primary whitespace-pre-wrap">
                  {entry.note?.trim() ? (
                    entry.note
                  ) : entry.note_purged_at ? (
                    // Hubo nota y su texto ya no existe (SEG-09b): «sin dejar
                    // nota» diría que el revisor no anotó nada.
                    <span className="italic text-ink-500">{avisoDeNotaRetirada(entry)}</span>
                  ) : entry.note_hidden ? (
                    // Hay nota, y no es para quien mira. Decir «sin dejar
                    // nota» sería falso, y callarlo, peor: el administrador
                    // tiene que saber que el caso está anotado. No dice si su
                    // texto sigue o ya se retiró: el administrador no recibe
                    // esa marca en las notas clínicas (`note_purged_at`), así
                    // que la frase tiene que ser cierta en los dos casos.
                    <span className="italic text-ink-500">
                      Hay una nota de revisión clínica. Su texto no se muestra a la administración.
                    </span>
                  ) : (
                    <span className="italic text-ink-500">Se cambió el estado sin dejar nota.</span>
                  )}
                </p>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Los datos del evento. Los códigos siguen en monoespaciada porque son
          códigos —se copian y se pegan en un correo de soporte—, pero el tipo
          de evento ya no: eso es una frase. */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-[12px]">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-500">
            Código del evento
          </p>
          <p className="font-mono text-text-primary/80">{row.id.slice(0, 8)}</p>
        </div>
        {/* Solo cuando hay conversación que nombrar: al administrador no le
            llega la de ningún evento (cambio `eventos-sueltos`), y un campo
            siempre vacío parecería un dato que falta. */}
        {row.session_id_truncated && (
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-500">
              Código de la conversación
            </p>
            <p className="font-mono text-text-primary/80">{row.session_id_truncated}</p>
          </div>
        )}
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-500">
            Tipo de evento
          </p>
          <p className="text-text-primary/80">{formatEventType(row.event_type)}</p>
        </div>
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-500">
            Registrado
          </p>
          <p className="text-text-primary/80 tabular-nums">{cuandoOcurrio(row)}</p>
        </div>
      </div>

      {/* El registro técnico, plegado. Se llamaba «Payload (sanitizado)», que a
          una psicóloga de bienestar no le dice nada, y abría el detalle sobre un
          fondo verde azulado que no era del sistema de diseño. Se deja literal
          a propósito: es el registro exacto, el que se copia tal cual si hay
          que reportar un fallo. La versión en palabras está arriba. */}
      <details>
        {/* `list-item` conserva el triángulo que dice que se despliega; el
            relleno le da los 24 px de una zona táctil. */}
        <summary
          className={ROTULO_DE_BLOQUE}
          style={{ cursor: 'pointer', display: 'list-item', padding: '5px 0' }}
        >
          Registro técnico del evento
        </summary>
        <p className="text-xs text-text-primary/60 leading-relaxed mt-2 mb-2">
          Lo que el sistema anotó en el momento de detectar el evento, tal cual quedó guardado.
          Sirve para revisar o reportar un fallo; no hace falta entenderlo para atender el caso. No
          contiene lo que escribió la persona.
        </p>
        {/* Una región que se alcanza con el tabulador: si el registro es más
            largo que la caja, se desplaza con las flechas. */}
        <div
          role="region"
          aria-label="Registro técnico del evento"
          tabIndex={0}
          style={{
            background: 'var(--ink-900)',
            borderRadius: 'var(--r-sm)',
            maxHeight: 320,
            overflow: 'auto',
          }}
        >
          <pre
            className="font-mono whitespace-pre"
            style={{
              margin: 0,
              padding: '12px 16px',
              color: 'var(--ink-50)',
              fontSize: 'var(--text-xs)',
              lineHeight: 'var(--leading-relaxed)',
            }}
          >
            {prettyJson}
          </pre>
        </div>
      </details>

      {/* Aviso de privacidad. Decía «no se expone al administrador», que era
          cierto pero sonaba a que existe alguien que sí lo ve; y quien lee
          esta pantalla puede ser una psicóloga, no un administrador. Se
          reescribe para que valga para cualquiera que lo lea y siga siendo
          exacto: el contenido no se muestra a NINGÚN rol.

          Al revisor clínico se le añade que sus consultas de identidad
          quedan registradas. Es algo que tiene derecho a saber antes de
          mirar, no un detalle que se le oculta hasta que aparece en una
          auditoría. */}
      <div
        style={{
          fontSize: 'var(--text-xs)',
          color: 'var(--ink-500)',
          borderTop: '1px solid var(--ink-200)',
          paddingTop: 10,
          lineHeight: 1.55,
        }}
      >
        <p style={{ margin: 0, fontStyle: 'italic' }}>
          El contenido del mensaje que activó el evento no se muestra en este panel, y no se le
          muestra a ningún rol: tampoco al de revisión clínica.
        </p>
        {row.student && (
          <p style={{ margin: '5px 0 0', fontStyle: 'italic' }}>
            Los datos del estudiante que ves arriba solo se entregan al rol de revisión clínica, y
            cada consulta queda registrada en la bitácora de auditoría.
          </p>
        )}
      </div>
    </div>
  )
}
