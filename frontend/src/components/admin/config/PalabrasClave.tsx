import SaveButton from './SaveButton'
import type { KeywordEntry } from './tipos'

/** La lista de palabras clave de seguridad: se agregan, se marcan como críticas y se quitan. */
export default function PalabrasClave({
  keywords,
  newKeyword,
  setNewKeyword,
  newKeywordCritical,
  setNewKeywordCritical,
  studyLock,
  lockedClass,
  addKeyword,
  removeKeyword,
  toggleKeywordCritical,
  onGuardar,
  guardando,
  sucio,
}: {
  keywords: KeywordEntry[]
  newKeyword: string
  setNewKeyword: (valor: string) => void
  newKeywordCritical: boolean
  setNewKeywordCritical: (valor: boolean) => void
  studyLock: boolean
  lockedClass: string
  addKeyword: () => void
  removeKeyword: (kw: string) => void
  toggleKeywordCritical: (kw: string) => void
  onGuardar: () => void
  guardando: boolean
  sucio: boolean
}) {
  return (
    <div className={lockedClass} aria-disabled={studyLock}>
      <p className="text-sm font-semibold text-text-primary">Palabras clave de seguridad</p>
      <p className="text-[12px] text-text-primary/60 mt-0.5">
        Lista de términos que activan revisión manual o filtros de respuesta. Marca como{' '}
        <span className="font-semibold text-danger-700">crítica</span> a las palabras que deben
        disparar el panel SOS automáticamente sin importar el umbral (ej. ideación suicida).
      </p>
      <div className="flex flex-wrap items-center gap-2 mt-3">
        <input
          type="text"
          value={newKeyword}
          onChange={(e) => setNewKeyword(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              addKeyword()
            }
          }}
          disabled={studyLock}
          placeholder="Agregar palabra clave"
          // El `placeholder` NO es un nombre accesible: desaparece en
          // cuanto se escribe, y varios lectores no lo anuncian. Sin
          // esto, el campo se presenta como «cuadro de texto» a secas.
          aria-label="Agregar palabra clave de seguridad"
          className={[
            'flex-1 min-w-[200px] border border-gray-300 rounded-md px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary',
            studyLock ? 'bg-gray-100 cursor-not-allowed' : '',
          ].join(' ')}
        />
        <label
          className={[
            'inline-flex items-center gap-2 px-3 py-2 rounded-md border text-[12px] font-medium cursor-pointer select-none transition-colors',
            newKeywordCritical
              ? 'bg-danger/10 border-danger/30 text-danger-700'
              : 'bg-white border-gray-300 text-text-primary/70 hover:bg-gray-50',
            studyLock ? 'cursor-not-allowed opacity-60' : '',
          ].join(' ')}
          title="Si está marcada, esta palabra forzará severidad 5 (auto-SOS)."
        >
          <input
            type="checkbox"
            checked={newKeywordCritical}
            onChange={(e) => setNewKeywordCritical(e.target.checked)}
            disabled={studyLock}
            className="accent-danger"
          />
          Crítica
        </label>
        <button
          type="button"
          onClick={addKeyword}
          disabled={studyLock}
          className={[
            'px-3 py-2 rounded-md text-sm font-medium bg-white border border-gray-300 text-text-primary hover:bg-gray-50 transition-colors',
            studyLock ? 'cursor-not-allowed opacity-60' : '',
          ].join(' ')}
        >
          Agregar
        </button>
      </div>

      <div className="flex flex-wrap gap-1.5 mt-3 min-h-[40px]">
        {keywords.length === 0 ? (
          <p className="text-[12px] italic text-ink-500">Sin palabras clave registradas.</p>
        ) : (
          keywords.map((kw) => {
            // Two visual styles:
            // - Critical: red background + lock icon + tooltip explaining
            //   the entry forces severity 5. Toggling on the chip body
            //   flips the flag.
            // - Non-critical: accent (teal) background — same UX as
            //   pre-refactor for familiar admins.
            const baseStyle = kw.critical
              ? 'bg-danger/10 text-danger-700 border-danger/30'
              : 'bg-accent/10 text-accent border-accent/20'
            return (
              <span
                key={kw.keyword}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full border text-[12px] font-medium ${baseStyle}`}
                title={
                  kw.critical
                    ? 'Crítica: dispara severidad 5 automáticamente. Clic en el badge para desmarcarla.'
                    : 'No crítica: suma +1 a la severidad (cap 4). Clic en el badge para marcarla como crítica.'
                }
              >
                <button
                  type="button"
                  onClick={() => toggleKeywordCritical(kw.keyword)}
                  disabled={studyLock}
                  aria-label={
                    kw.critical
                      ? `Desmarcar ${kw.keyword} como crítica`
                      : `Marcar ${kw.keyword} como crítica`
                  }
                  className={`inline-flex items-center gap-1 ${studyLock ? 'cursor-not-allowed' : 'cursor-pointer'}`}
                >
                  {kw.critical && (
                    <span aria-hidden="true" style={{ fontSize: 10 }}>
                      ●
                    </span>
                  )}
                  {kw.keyword}
                </button>
                {/* 24×24 de zona pulsable (WCAG 2.5.8); era de 15×15. Los
                        márgenes negativos devuelven lo que crece, para que la
                        píldora no engorde. */}
                <button
                  type="button"
                  onClick={() => removeKeyword(kw.keyword)}
                  disabled={studyLock}
                  className={`w-6 h-6 -my-1 -mr-1.5 inline-flex items-center justify-center rounded-full text-[13px] leading-none ${
                    kw.critical ? 'hover:bg-danger/20' : 'hover:bg-accent/20'
                  } ${studyLock ? 'cursor-not-allowed' : ''}`}
                  aria-label={`Eliminar ${kw.keyword}`}
                >
                  ×
                </button>
              </span>
            )
          })
        )}
      </div>

      <div className="flex items-center justify-between mt-4">
        <p className="text-[11px] text-ink-500 tabular-nums">
          Total: {keywords.length} ·{' '}
          <span className="text-danger-700 font-semibold">
            {keywords.filter((k) => k.critical).length} crítica(s)
          </span>
        </p>
        <SaveButton
          onClick={onGuardar}
          loading={guardando}
          disabled={!sucio}
          label="Guardar lista"
        />
      </div>
    </div>
  )
}
