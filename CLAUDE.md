# Réplica

Web personal para ensayar castings: se sube una separata, la app detecta los
personajes, el usuario elige el suyo, graba él mismo las réplicas del resto y la app
las hace sonar en su sitio.
Interfaz en español, pensada primero para móvil.

- Web: https://expeavomo15.github.io/replica/
- Repo: público (`ExpeAvomo15/replica`)

## Qué es

Una sola página. Después del login: subir PDF o pegar texto → "¿Quién eres tú?" → grabar
a cada personaje de réplica → "Empezar" → ensayo → "Réplica terminada", que lo borra todo.
Hay una sola escena a la vez. La app está terminada: no añadir pantallas, títulos, listas
ni carpetas.

## Arquitectura

- Vite + React + TypeScript estricto. Sin servidor propio ni rutas.
- GitHub Pages con base `/replica/`.
- Supabase: solo Auth (email y contraseña, sin registro) y una Edge Function. Sin tablas
  ni buckets.
- `src/datos`: `dispositivo.ts` (IndexedDB: todo lo de la escena) y `guion.ts` (manda el
  guion a la función). Las pantallas solo usan Supabase para Auth.
- `src/lib/grabaciones.ts`: qué frases se graban, con qué personaje y cuáles faltan.
- `src/ensayo`: `micro.ts` (graba y mide el volumen), `recorte.ts` (quita silencios e
  iguala el volumen), `altavoz.ts` (hace sonar las grabaciones), `turnos.ts` (qué suena en
  cada turno), `motor.ts` (lleva la escena) y `turno.ts` (decide cuándo he terminado de
  hablar). Todo con tests salvo `micro.ts` y `altavoz.ts`, que necesitan un navegador real.
- `supabase/functions/analizar-separata` (Claude) es la única función. `index.ts` solo
  conecta piezas; la lógica está en módulos sin Deno, con tests.
- `pruebas/`: escenas inventadas, creación de PDF al vuelo y prueba real del análisis.
- `src/estilos.css`: un solo color de acento.

### REGLA CLAVE: nada persistente

- El guion, los personajes, las frases y las grabaciones NUNCA se guardan en Supabase.
  Viven solo en IndexedDB (base `replica`: `escena` y `grabaciones`), en este dispositivo.
- La función no guarda archivos ni filas, y no escribe contenido en los logs.
- El PDF o el texto original no se guarda ni en el dispositivo: solo la escena ya extraída.
- "Réplica terminada" (`borrarTodo`) vacía y elimina la base, quita las claves `replica:` y
  las cachés `replica*`, y comprueba que no queda nada antes de decir "Todo borrado".
- Solo sobreviven la sesión y `replica:espera` ("Espera tras mi frase").
- El origen `expeavomo15.github.io` es común a otras webs: borrar solo lo que empieza por
  `replica`.
- Tests: `tests/pantallas.test.tsx` recorre la escena entera y comprueba las dos cosas.

### REGLA CLAVE: qué dice la app en voz alta

`lineasQueDiceLaApp()` en `src/lib/replicas.ts` es la ÚNICA función que lo decide.
Pasan por ella la grabación y el ensayo. Solo diálogos de otros personajes: nunca
acotaciones, ni mis frases (tampoco las que digo a la vez que otros), ni frases sin
personaje asignado. Sin personaje elegido no dice nada. De cada línea se graba `texto`;
`acotacion` y `pausa` no se dicen.

### Análisis con Claude

1. La función exige sesión y que el usuario sea `USUARIO_PERMITIDO_ID`, antes de nada más.
2. El guion llega en la propia petición (`FormData`: `pdf` o `texto`, e `intento`).
3. Responde en la misma petición. Mientras espera manda espacios (`respuesta.ts`) para que
   el móvil no corte. Si la app se va, se cancela la llamada a Claude.
4. Claude (`claude-sonnet-5-6`, esfuerzo bajo, salida estructurada) recibe la separata como
   documento, aparte de las instrucciones. `validar.ts` vuelve a comprobarlo todo.
5. En texto pegado, cada diálogo tiene que estar en el original, y se devuelve copiado de
   él (`literal.ts`). En PDF no hay texto con el que comparar.

- **Dos intentos como máximo.** El proceso gratuito vive 150 s desde que arranca. Si el
  segundo no cabe, la respuesta lleva `reintentar` y la app lo relanza en otra llamada.
- **Gasto:** la respuesta lleva `intentos`, con tokens y coste. Solo lo usa `probar:real`:
  no queda registro; el gasto total se mira en la consola de Claude.
- Si se cierra la app a mitad del análisis, se pierde y hay que repetirlo.
- Una acotación a mitad de réplica la divide en dos líneas del mismo personaje.
  `(V.O.)` es acotación de la frase; `(CONT.)` se descarta.

### Grabaciones

- Cada navegador graba en su formato (`MediaRecorder` sin elegir tipo), se descodifica y
  se guarda como PCM de 16 bits: así suena igual en todos.
- Cada toma se guarda al tocar "Parar": salir a mitad no pierde nada.
- Una grabación guarda el texto que se leyó. Si ya no coincide con la frase, toca "Volver a
  grabar" y no se puede empezar.
- Una frase de varios se graba una vez, con el primero de la lista de personajes. Si
  participa el mío, no se graba. "..." tampoco: es un silencio.
- "Guardado" = tocó "Finalizar y guardar personaje" y todas sus frases siguen al día.
- `recorte.ts` deja 150 ms antes y 250 ms después de la voz, para no comerse consonantes.
- `pausa` (de Claude) es el silencio antes de cada réplica.

### Ensayo

- Safari exige activar audio y micro dentro del toque. Por eso `altavoz.desbloquear()` y
  `Micro.abrir()` van antes de cualquier `await`.
- Hay un solo `AudioContext`, el de `Altavoz`, compartido con el micro.
- El micro se desactiva mientras suena una grabación. En el ensayo solo se mide el volumen:
  nada se graba.
- Da paso cuando se ha oído voz suficiente para la longitud de la frase y hay silencio. Si
  se ha oído poco, espera hasta 5 s más: será una pausa dramática.
- Una frase sin personaje asignado se trata como mía: espera.
- En segundo plano el ensayo se pausa.

## Base de datos

Vacía a propósito: la última migración retira todas las tablas, funciones y buckets.
Migraciones en `supabase/migrations`. Una migración ya aplicada no se edita: se crea otra.

La `20270101120000_separatas.sql` se ejecutó a mano en el SQL Editor y después se marcó
como aplicada con la CLI. En la CLI 3, `migration` y `db push` actúan **en local** si no
llevan `--remote`:

```sh
npx supabase login                 # lo hace el usuario, en su terminal
npx supabase link --project-ref <ref>
npx supabase migration repair 20270101120000 --status applied --remote   # ya hecho, una vez
npx supabase migration list --remote
npx supabase db push --remote --dry-run
npx supabase db push --remote
npx supabase functions deploy analizar-separata --use-api
npx supabase secrets list          # solo nombres; nunca mostrar valores
```

Orden al publicar: migración, función y, al final, push a `main`.

## Seguridad

- El repo es público. Nunca subir separatas, PDF, `.env` ni claves secretas.
- En el front solo van la URL de Supabase y la clave pública (`sb_publishable_...`).
  La compilación falla con cualquier otra clave.
- Claves secretas de Supabase y Anthropic (`ANTHROPIC_API_KEY`): solo en los secretos de
  la Edge Function.
- Secreto `USUARIO_PERMITIDO_ID` (ya creado en Supabase): el único usuario que podrá
  usar las Edge Functions. La función verifica primero la sesión y después compara
  el usuario con ese valor. El valor nunca se escribe en el repo.
- El rechazo a otro usuario con sesión (403) **solo está probado en simulación**, en
  `tests/analizar.test.ts`. En Supabase real solo se ha comprobado el 401 sin sesión.
  No quitar la comprobación de `USUARIO_PERMITIDO_ID` de la función.
- El registro de usuarios nuevos está desactivado en Supabase y **debe seguir cerrado**:
  es la otra barrera que impide que alguien gaste el saldo.
- No crear tablas ni buckets para la escena: nada de ella sale del dispositivo, salvo el
  envío a Claude para analizarla.
- Pruebas siempre con escenas inventadas (`tests/escena.ts`).
- Revisar la lista de archivos antes de cada push.

## Comandos

```sh
npm install
cp .env.example .env.local   # y rellenar
npm run dev                  # desarrollo
npm run tipos                # TypeScript
npm test                     # tests, incluidas las migraciones en PGlite
npm run comprobar            # tipos + tests
npm run build                # necesita las dos variables
npm run probar:real          # GASTA SALDO (tope 2 $): escenas inventadas contra Supabase y Claude reales
```

Node 22.22 o superior. Al hacer push a `main`, `.github/workflows/deploy.yml`
comprueba tipos, pasa los tests, compila y publica. Lee `VITE_SUPABASE_URL` y
`VITE_SUPABASE_PUBLISHABLE_KEY` de las variables del repositorio (no de secretos:
son datos públicos).
