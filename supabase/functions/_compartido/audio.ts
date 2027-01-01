/** Qué se manda a ElevenLabs y con qué clave se guarda. Lo usan la web y la función. */
export const MODELO_VOZ = 'eleven_v4'
/** Caracteres que se pueden gastar en una escena, contando lo que se regenera. */
export const LIMITE_CARACTERES = 10_000
export const BUCKET_AUDIOS = 'audios'

const ETIQUETA = /^[a-z][a-z' -]{1,39}$/i

/** "nervous, slowly" → ["nervous", "slowly"]. Descarta lo que no sea una indicación corta. */
export const etiquetas = (direccion: string | null): string[] =>
  (direccion ?? '')
    .split(/[,;]/)
    .map((e) => e.replace(/[[\]().]/g, '').trim())
    .filter((e) => ETIQUETA.test(e))
    .slice(0, 3)

const ACENTOS: [RegExp, string][] = [
  [/andalu|sevill|gadit|malag/, 'Andalusian'],
  [/galleg/, 'Galician'],
  [/catal/, 'Catalan'],
  [/vasc/, 'Basque'],
  [/canari/, 'Canarian'],
  [/frances/, 'French'],
  [/ingles|britanic/, 'British'],
  [/american|estadounid/, 'American'],
  [/italian/, 'Italian'],
  [/aleman/, 'German'],
  [/portugu/, 'Portuguese'],
  [/brasil/, 'Brazilian'],
  [/ruso|rusa/, 'Russian'],
  [/ruman/, 'Romanian'],
  [/arabe|marroqu/, 'Arabic'],
  [/chin/, 'Chinese'],
  [/argentin|porten/, 'Argentine'],
  [/mexican|mejican/, 'Mexican'],
  [/colombian/, 'Colombian'],
  [/cuban/, 'Cuban'],
  [/venezolan/, 'Venezuelan'],
  [/chilen/, 'Chilean'],
  [/peruan/, 'Peruvian'],
]

export const sinTildes = (texto: string) =>
  texto.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

/**
 * Lo que recibe ElevenLabs: las indicaciones entre corchetes, que el modelo
 * interpreta y no pronuncia, y el texto tal cual. Los corchetes que traiga el
 * texto se quitan para que no se tomen por indicaciones.
 * Vacío si no hay nada que pronunciar ("...").
 */
export function textoParaVoz(
  linea: { texto: string; direccion: string | null },
  personaje: { acento: string | null },
): string {
  const texto = linea.texto.replace(/[[\]]/g, '').trim()
  if (!/[\p{L}\p{N}]/u.test(texto)) return ''
  const acento = ACENTOS.find(([patron]) => patron.test(sinTildes(personaje.acento ?? '')))?.[1]
  const marcas = [...(acento ? [`${acento} accent`] : []), ...etiquetas(linea.direccion)]
  return [...marcas.map((m) => `[${m}]`), texto].join(' ')
}

/** Cambia si cambia la voz, el texto o la dirección: solo entonces se regenera. */
export async function claveAudio(vozId: string, texto: string): Promise<string> {
  const datos = new TextEncoder().encode(`${MODELO_VOZ}|${vozId}|${texto}`)
  const huella = new Uint8Array(await crypto.subtle.digest('SHA-256', datos))
  return [...huella].map((b) => b.toString(16).padStart(2, '0')).join('')
}

export const rutaAudio = (userId: string, separataId: string, lineaId: string, clave: string) =>
  `${userId}/${separataId}/${lineaId}-${clave.slice(0, 16)}.mp3`
