import { createClient } from '@supabase/supabase-js'
import { corsHeaders } from '@supabase/supabase-js/cors'
import { BUCKET_AUDIOS } from '../_compartido/audio.ts'
import { autorizar, ErrorHttp, esUuid } from '../_compartido/peticion.ts'
import { crearElevenLabs } from './elevenlabs.ts'
import { cambiarVoz, generarAudio, repartirVoces } from './voces.ts'
import type { Almacen, Escena, Reserva } from './voces.ts'

declare const Deno: {
  env: { get(nombre: string): string | undefined }
  serve(atender: (peticion: Request) => Promise<Response>): void
}

const responder = (estado: number, cuerpo: unknown) =>
  Response.json(cuerpo, { status: estado, headers: corsHeaders })

/** Acciones: repartir | cambiar (personaje_id) | generar (linea_id, personaje_id). */
Deno.serve(async (peticion) => {
  if (peticion.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (peticion.method !== 'POST') return responder(405, { mensaje: 'Método no permitido.' })
  try {
    const autorizacion = peticion.headers.get('Authorization')
    // Actúa con la sesión del usuario: RLS sigue mandando.
    const supabase = createClient(
      Deno.env.get('SUPABASE_URL')!,
      JSON.parse(Deno.env.get('SUPABASE_PUBLISHABLE_KEYS')!)['default'],
      {
        global: { headers: { Authorization: autorizacion ?? '' } },
        auth: { persistSession: false, autoRefreshToken: false },
      },
    )
    await autorizar(autorizacion, Deno.env.get('USUARIO_PERMITIDO_ID'), async (token) => {
      const { data } = await supabase.auth.getUser(token)
      return data.user?.id ?? null
    })

    const cuerpo = (await peticion.json().catch(() => null)) as Record<string, unknown> | null
    const separataId = cuerpo?.['separata_id']
    const personajeId = cuerpo?.['personaje_id']
    const lineaId = cuerpo?.['linea_id']
    if (!esUuid(separataId)) throw new ErrorHttp(400, 'Falta la separata.')

    const [separata, personajes, lineas, quienes] = await Promise.all([
      supabase
        .from('separatas')
        .select('user_id, estado, mi_personaje_id')
        .eq('id', separataId)
        .maybeSingle(),
      supabase
        .from('personajes')
        .select('id, nombre, sexo, edad, acento, voz_id')
        .eq('separata_id', separataId)
        .order('orden'),
      supabase
        .from('lineas')
        .select('id, tipo, texto, direccion')
        .eq('separata_id', separataId)
        .order('orden'),
      supabase
        .from('lineas_personajes')
        .select('linea_id, personaje_id')
        .eq('separata_id', separataId),
    ])
    for (const r of [separata, personajes, lineas, quienes]) if (r.error) throw r.error
    if (!separata.data) throw new ErrorHttp(404, 'Esa separata no existe.')
    if (separata.data.estado !== 'lista') throw new ErrorHttp(409, 'La escena no está lista.')
    const escena: Escena = {
      userId: separata.data.user_id,
      separataId,
      miPersonajeId: separata.data.mi_personaje_id,
      personajes: personajes.data ?? [],
      lineas: (lineas.data ?? []).map((l) => ({
        ...l,
        personajes: (quienes.data ?? [])
          .filter((q) => q.linea_id === l.id)
          .map((q) => q.personaje_id),
      })),
    }

    const almacen: Almacen = {
      async ponerVoz(id, voz) {
        const { error } = await supabase
          .from('personajes')
          .update({ voz_id: voz.voice_id, voz_nombre: voz.name.slice(0, 200) })
          .eq('id', id)
        if (error) throw error
      },
      async reservar(linea, clave, caracteres, limite) {
        const { data, error } = await supabase.rpc('reservar_audio', {
          p_separata: separataId, p_linea: linea, p_clave: clave,
          p_caracteres: caracteres, p_limite: limite,
        })
        if (error) throw error
        return data as Reserva
      },
      async subir(ruta, audio) {
        const { error } = await supabase.storage
          .from(BUCKET_AUDIOS)
          .upload(ruta, audio, { upsert: true, contentType: 'audio/mpeg' })
        if (error) throw error
      },
      async retirar(ruta) {
        const { error } = await supabase.storage.from(BUCKET_AUDIOS).remove([ruta])
        if (error) throw error
      },
      async cerrar(linea, clave, listo, devolver) {
        const { data, error } = await supabase.rpc('cerrar_audio', {
          p_linea: linea, p_clave: clave, p_listo: listo, p_devolver: devolver,
        })
        if (error) throw error
        return data === true
      },
    }
    const eleven = crearElevenLabs(Deno.env.get('ELEVENLABS_API_KEY'))

    switch (cuerpo?.['accion']) {
      case 'repartir':
        await repartirVoces(escena, eleven, almacen)
        break
      case 'cambiar':
        if (!esUuid(personajeId)) throw new ErrorHttp(400, 'Falta el personaje.')
        await cambiarVoz(escena, personajeId, eleven, almacen)
        break
      case 'generar':
        if (!esUuid(personajeId) || !esUuid(lineaId)) throw new ErrorHttp(400, 'Falta la frase.')
        await generarAudio(escena, lineaId, personajeId, eleven, almacen)
        break
      default:
        throw new ErrorHttp(400, 'Acción desconocida.')
    }
    return responder(200, { ok: true })
  } catch (error) {
    if (error instanceof ErrorHttp) return responder(error.estado, { mensaje: error.message })
    console.error('voces: error inesperado', (error as { code?: string })?.code ?? '')
    return responder(500, { mensaje: 'No se ha podido preparar la voz.' })
  }
})
