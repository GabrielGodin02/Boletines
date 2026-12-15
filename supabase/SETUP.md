# Base de datos segura (Supabase) · puesta en marcha

Sin variables de Supabase la app funciona en **modo local** (datos en el dispositivo).
Con las variables, exige **inicio de sesión** y guarda todo en Supabase.

## Qué protege qué

| Pieza | Dónde vive | ¿Llega al navegador? |
|---|---|---|
| URL del proyecto + llave **anon/publishable** | Variables de Vercel (`REACT_APP_*`) | Sí, es pública por diseño. Sin sesión no lee nada |
| Sesión del usuario (JWT) | Navegador | Sí, identifica a cada docente |
| **service_role / secret key** | Solo secretos de la Edge Function (Supabase la inyecta) | **Nunca** |
| Contraseña de la base de datos | Panel de Supabase | **Nunca** |

La seguridad real está en las políticas RLS:
- RLS activo en todas las tablas; `anon` sin ningún permiso.
- Cada fila lleva `school_id`; llaves foráneas compuestas impiden mezclar colegios.
- `owner`/`admin` administran el colegio; `teacher` solo ve y edita los grupos asignados (`group_teachers`).
- Nadie se agrega a sí mismo a un colegio ni cambia su rol: `create_school()` y la Edge Function `invite-member`.
- Logos y fotos en bucket **privado** `school-assets` (`{school_id}/logo.webp`, `{school_id}/students/{id}.jpg`).

## Pasos

1. Proyecto de Supabase (plan gratis permite 2 activos).
2. Aplicar en orden `migrations/0001_init.sql` y `migrations/0002_team_and_photos.sql`
   (SQL Editor, o `supabase db push`).
3. Authentication → Providers → Email: activado, **Confirm email** activado.
   Authentication → URL Configuration: *Site URL* = la URL de Vercel y agrega la misma en *Redirect URLs*.
4. Edge Function:
   ```bash
   supabase functions deploy invite-member
   supabase secrets set ALLOWED_ORIGIN=https://tu-app.vercel.app
   ```
   (con verificación de JWT activada, que es el valor por defecto).
5. Vercel → Environment Variables (solo estas dos, Production y Preview):
   `REACT_APP_SUPABASE_URL` y `REACT_APP_SUPABASE_ANON_KEY` (la anon o la `sb_publishable_...`).
6. Supabase → Advisors: sin alertas de seguridad.
7. Para correos a muchos docentes, configura un SMTP propio (el de Supabase tiene un tope muy bajo por hora).

## Cómo funciona la sincronización

La app mantiene el estado en memoria y, a los ~0,7 s de cada cambio, envía solo las diferencias a la base.
Al abrir o al volver a la app (si pasó más de un minuto) descarga lo más reciente.
Si dos personas editan lo mismo a la vez, gana el último en guardar. Los cambios sin guardar viven solo en la
pestaña: la app avisa si intentas cerrarla con cambios pendientes.

Un docente que intente un cambio no permitido recibe un aviso y la app restaura los datos del servidor.

## Migración 0003 (diseño del boletín)
Aplica también `supabase/migrations/0003_bulletin_design.sql` (agrega `schools.design` para guardar tipo de letra, color y tamaño de hoja).
