import { describe, expect, it, vi } from 'vitest'
import {
  claveAudio, etiquetas, LIMITE_CARACTERES, textoParaVoz,
} from '../supabase/functions/_compartido/audio.ts'
import { franjaDeEdad, localeDe, ordenarVoces, siguienteVoz } from '../supabase/functions/voces/elegir.ts'
import type { Voz } from '../supabase/functions/voces/elegir.ts'
import { crearElevenLabs } from '../supabase/functions/voces/elevenlabs.ts'
import { cambiarVoz, generarAudio, repartirVoces } from '../supabase/functions/voces/voces.ts'
import type { Almacen, Escena, Linea, Personaje, Reserva } from '../supabase/functions/voces/voces.ts'

describe('lo que se manda a ElevenLabs', () => {
  const sin = { acento: null }
  it('la dirección va como indicación y el texto, tal cual', () => {
    expect(textoParaVoz({ texto: 'Se lo pedí yo.', direccion: 'calm, slowly' }, sin)).toBe(
      '[calm] [slowly] Se lo pedí yo.',
    )
    expect(textoParaVoz({ texto: 'No.', direccion: null }, { acento: 'andaluz' })).toBe(
      '[Andalusian accent] No.',
    )
  })
  it('descarta direcciones que no son indicaciones cortas', () => {
    expect(etiquetas('sad. , di: "hola" ya, 1234, whispers')).toEqual(['sad', 'whispers'])
    expect(etiquetas('a'.repeat(60))).toEqual([])
    expect(etiquetas('uno, dos, tres, cuatro')).toHaveLength(3)
  })
  it('los corchetes del texto no se toman por indicaciones y el silencio no se genera', () => {
    expect(textoParaVoz({ texto: 'Es [shouts] raro', direccion: null }, sin)).toBe('Es shouts raro')
    expect(textoParaVoz({ texto: '...', direccion: 'sad' }, sin)).toBe('')
  })
  it('la clave cambia solo si cambian la voz o el texto', async () => {
    const a = await claveAudio('v1', 'Hola')
    expect(a).toMatch(/^[0-9a-f]{64}$/)
    expect(await claveAudio('v1', 'Hola')).toBe(a)
    expect(await claveAudio('v2', 'Hola')).not.toBe(a)
    expect(await claveAudio('v1', '[sad] Hola')).not.toBe(a)
  })
})

const voz = (voice_id: string, gender: string, age: string, extra: Partial<Voz> = {}): Voz => ({
  voice_id, name: voice_id, gender, age, locale: 'es-ES', use_case: 'conversational', rate: 1, ...extra,
})
const BIBLIOTECA = [
  voz('ella-joven', 'female', 'young'),
  voz('ella-mayor', 'female', 'old'),
  voz('el-medio', 'male', 'middle_aged'),
  voz('el-mayor', 'male', 'old'),
  voz('el-mayor-2', 'male', 'old', { use_case: 'news' }),
  voz('el-mexicano', 'male', 'old', { locale: 'es-MX' }),
  voz('el-caro', 'male', 'old', { rate: 2 }),
]

describe('elegir voz', () => {
  it('entiende las edades', () => {
    expect(['unos 30', '70', 'adolescente', 'anciana', null, '40-50'].map(franjaDeEdad)).toEqual([
      'young', 'old', 'young', 'old', 'middle', 'middle',
    ])
  })
  it('respeta género, edad y España, y prefiere actor a locutor', () => {
    const orden = ordenarVoces([...BIBLIOTECA, ...BIBLIOTECA], {
      genero: 'hombre', edad: '70', acento: null,
    }).map((v) => v.voice_id)
    expect(orden).toEqual(['el-mayor', 'el-mayor-2', 'el-medio', 'el-mexicano'])
  })
  it('con acento indicado busca ese país', () => {
    expect(localeDe('mexicano')).toBe('es-MX')
    expect(localeDe('andaluz')).toBe('es-ES')
    expect(
      ordenarVoces(BIBLIOTECA, { genero: 'hombre', edad: '70', acento: 'mejicano' })[0]?.voice_id,
    ).toBe('el-mexicano')
  })
  it('al cambiar recorre las libres y vuelve al principio', () => {
    const v = ['a', 'b', 'c'].map((id) => voz(id, 'male', 'old'))
    expect(siguienteVoz(v, 'a', new Set(['b']))?.voice_id).toBe('c')
    expect(siguienteVoz(v, 'c', new Set(['b']))?.voice_id).toBe('a')
    expect(siguienteVoz(v, 'a', new Set(['b', 'c']))).toBeNull()
  })
})

const persona = (id: string, sexo: string, cambios: Partial<Personaje> = {}): Personaje => ({
  id, nombre: id.toUpperCase(), sexo, edad: null, acento: null, voz_id: `voz-${id}`, ...cambios,
})
const dice = (id: string, personajes: string[], tipo: Linea['tipo'] = 'dialogo'): Linea => ({
  id, tipo, personajes, texto: `Texto ${id}.`, direccion: 'calm',
})
const escena = (cambios: Partial<Escena> = {}): Escena => ({
  userId: 'u',
  separataId: 's',
  miPersonajeId: 'yo',
  personajes: [persona('yo', 'mujer', { voz_id: null }), persona('ana', 'mujer'), persona('leo', 'hombre')],
  lineas: [
    dice('1', ['yo']), dice('2', ['ana']), dice('3', ['leo']), dice('4', ['yo', 'leo']),
    dice('5', ['ana', 'leo']), dice('6', []), dice('7', ['ana'], 'acotacion'),
  ],
  ...cambios,
})
function montar(reserva: Reserva = 'reservado', existe = true) {
  const eleven = {
    voces: vi.fn(async () => BIBLIOTECA),
    sintetizar: vi.fn(async () => new ArrayBuffer(8)),
  }
  const almacen = {
    ponerVoz: vi.fn<Almacen['ponerVoz']>(async () => {}),
    reservar: vi.fn<Almacen['reservar']>(async () => reserva),
    subir: vi.fn<Almacen['subir']>(async () => {}),
    retirar: vi.fn<Almacen['retirar']>(async () => {}),
    cerrar: vi.fn<Almacen['cerrar']>(async () => existe),
  }
  return { eleven, almacen }
}

describe('repartir y cambiar', () => {
  const sinVoz = { voz_id: null }
  it('da una voz distinta a cada uno, nunca a mi personaje', async () => {
    const { eleven, almacen } = montar()
    const personajes = [
      persona('yo', 'mujer', sinVoz),
      persona('leo', 'hombre', { ...sinVoz, edad: '70' }),
      persona('raúl', 'hombre', { ...sinVoz, edad: '70' }),
    ]
    await repartirVoces(
      escena({ personajes, lineas: [dice('1', ['leo']), dice('2', ['raúl']), dice('3', ['yo'])] }),
      eleven, almacen,
    )
    expect(almacen.ponerVoz.mock.calls.map(([p, v]) => [p, v.voice_id])).toEqual([
      ['leo', 'el-mayor'], ['raúl', 'el-mayor-2'],
    ])
  })
  it('no toca las voces ya puestas', async () => {
    const { eleven, almacen } = montar()
    await repartirVoces(escena(), eleven, almacen)
    expect(almacen.ponerVoz).not.toHaveBeenCalled()
  })
  it('sin sexo claro o sin personaje elegido, no adivina', async () => {
    const { eleven, almacen } = montar()
    const dudoso = escena({ personajes: [persona('ana', 'otro', sinVoz)] })
    await expect(repartirVoces(dudoso, eleven, almacen)).rejects.toMatchObject({ estado: 409 })
    await expect(
      repartirVoces(escena({ miPersonajeId: null }), eleven, almacen),
    ).rejects.toMatchObject({ estado: 409 })
    expect(eleven.voces).not.toHaveBeenCalled()
  })
  it('cambiar no acepta mi personaje', async () => {
    const { eleven, almacen } = montar()
    await expect(cambiarVoz(escena(), 'yo', eleven, almacen)).rejects.toMatchObject({ estado: 409 })
    await cambiarVoz(escena(), 'ana', eleven, almacen)
    expect(almacen.ponerVoz.mock.lastCall?.[1].voice_id).toBe('ella-joven')
  })
})

describe('generar', () => {
  it('genera la frase de otro y la guarda', async () => {
    const { eleven, almacen } = montar()
    await generarAudio(escena(), '2', 'ana', eleven, almacen)
    expect(eleven.sintetizar).toHaveBeenCalledExactlyOnceWith('voz-ana', '[calm] Texto 2.')
    expect(almacen.subir.mock.calls[0]?.[0]).toMatch(/^u\/s\/2-[0-9a-f]{16}\.mp3$/)
    expect(almacen.cerrar).toHaveBeenCalledExactlyOnceWith('2', expect.any(String), true, 0)
  })
  it.each([
    ['mi frase', '1', 'yo'], ['una compartida conmigo', '4', 'leo'], ['una sin dueño', '6', 'ana'],
    ['una acotación', '7', 'ana'], ['la de otro con mi voz', '2', 'yo'],
  ])('nunca genera %s', async (_caso, linea, quien) => {
    const { eleven, almacen } = montar()
    await expect(generarAudio(escena(), linea, quien, eleven, almacen)).rejects.toMatchObject({ estado: 409 })
    expect(almacen.reservar).not.toHaveBeenCalled()
    expect(eleven.sintetizar).not.toHaveBeenCalled()
  })
  it('lo ya generado, lo ocupado y el límite no gastan', async () => {
    for (const r of ['listo', 'ocupado', 'limite'] as const) {
      const { eleven, almacen } = montar(r)
      const fin = generarAudio(escena(), '2', 'ana', eleven, almacen)
      if (r === 'listo') await fin
      else await expect(fin).rejects.toThrow(r === 'limite' ? 'límite' : 'generando')
      expect(eleven.sintetizar).not.toHaveBeenCalled()
      expect(almacen.reservar.mock.calls[0]?.[3]).toBe(LIMITE_CARACTERES)
    }
  })
  it('si falla ElevenLabs devuelve los caracteres; si falla guardar, no', async () => {
    const a = montar()
    a.eleven.sintetizar.mockRejectedValue(new Error('x'))
    await expect(generarAudio(escena(), '2', 'ana', a.eleven, a.almacen)).rejects.toThrow()
    expect(a.almacen.cerrar).toHaveBeenCalledWith('2', expect.any(String), false, '[calm] Texto 2.'.length)
    const b = montar()
    b.almacen.subir.mockRejectedValue(new Error('x'))
    await expect(generarAudio(escena(), '2', 'ana', b.eleven, b.almacen)).rejects.toThrow()
    expect(b.almacen.cerrar).toHaveBeenCalledWith('2', expect.any(String), false, 0)
  })
  it('si la separata se borró mientras tanto, no deja el archivo', async () => {
    const { eleven, almacen } = montar('reservado', false)
    await generarAudio(escena(), '2', 'ana', eleven, almacen)
    expect(almacen.retirar).toHaveBeenCalledWith(almacen.subir.mock.calls[0]?.[0])
  })
})

describe('ElevenLabs', () => {
  const cliente = (...respuestas: Response[]) => {
    const pedir = vi.fn<typeof fetch>(async () => respuestas.shift()!)
    return { pedir, eleven: crearElevenLabs('clave', pedir, async () => {}) }
  }
  const fallo = (estado: number, code: string) => Response.json({ detail: { code } }, { status: estado })
  it('pide el modelo más expresivo, en español', async () => {
    const { pedir, eleven } = cliente(new Response('mp3'))
    await eleven.sintetizar('v1', '[sad] Hola')
    const [url, opciones] = pedir.mock.calls[0]!
    expect(String(url)).toContain('/v1/text-to-speech/v1?')
    expect(JSON.parse(String(opciones?.body))).toMatchObject({
      text: '[sad] Hola', model_id: 'eleven_v4', language_code: 'es',
    })
  })
  it('espera si hay demasiadas a la vez', async () => {
    const { pedir, eleven } = cliente(fallo(429, 'concurrent_limit_exceeded'), new Response('mp3'))
    await eleven.sintetizar('v1', 'Hola')
    expect(pedir).toHaveBeenCalledTimes(2)
  })
  it.each([
    [401, 'invalid_api_key', 'no es válida'],
    [401, 'missing_permissions', 'permiso'],
    [402, 'insufficient_credits', 'saldo'],
    [401, 'quota_exceeded', 'saldo'],
    [402, 'paid_plan_required', 'plan de pago'],
    [403, 'subscription_required', 'plan de pago'],
    [404, 'voice_not_found', 'Cambiar voz'],
    [503, '', 'no está disponible'],
  ])('%i %s se explica', async (estado, code, texto) => {
    const { pedir, eleven } = cliente(fallo(estado, code))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await expect(eleven.sintetizar('v1', 'Hola')).rejects.toThrow(texto)
    expect(pedir).toHaveBeenCalledOnce()
  })
  it('sin clave no llama', async () => {
    const pedir = vi.fn<typeof fetch>()
    await expect(crearElevenLabs(undefined, pedir).sintetizar('v', 'x')).rejects.toThrow('Falta la clave')
    expect(pedir).not.toHaveBeenCalled()
  })
})
