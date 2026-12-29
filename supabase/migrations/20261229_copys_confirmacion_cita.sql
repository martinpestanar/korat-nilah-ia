-- ============================================================================
-- Migración quirúrgica: Biblioteca de Copys para Confirmación de Cita
--   - confirmacion_cita          (5 variaciones en singular - 1 cita)
--   - confirmacion_cita_multiple (5 variaciones en plural   - 2+ citas)
-- Fecha: 2026-12-29
-- Alcance:
--   1. Seed idempotente en public.plantillas_automatizacion para negocios activos.
--   2. Actualiza public.encolar_confirmaciones_cita() para rotar aleatoriamente
--      desde plantillas_automatizacion (manteniendo el texto actual como fallback).
-- ============================================================================

-- 1. Seed idempotente para todos los negocios activos
WITH copys(flujo, tiempo, titulo, contenido) AS (
    VALUES
    -- SINGULAR (1 cita)
    ('confirmacion_cita', 'tiempo_0', 'Variación 1',
     E'¡Hola {nombre_cliente}! ✅ Tu cita para {fecha_cita} en *{nombre_negocio}* ha sido confirmada:\n\n{bloque_citas}\n\n{tolerancia}\n{ubicacion}\n\n¡Te esperamos! 💖'),
    ('confirmacion_cita', 'tiempo_0', 'Variación 2',
     E'¡Listo, {nombre_cliente}! 🌸 Ya quedó agendada y confirmada tu cita para {fecha_cita} en *{nombre_negocio}*:\n\n{bloque_citas}\n\n{tolerancia}\n{ubicacion}\n\n¡Será un gusto atenderte! ✨'),
    ('confirmacion_cita', 'tiempo_0', 'Variación 3',
     E'¡Qué alegría recibirte, {nombre_cliente}! ✨ Tu espacio para {fecha_cita} en *{nombre_negocio}* está confirmado:\n\n{bloque_citas}\n\n{tolerancia}\n{ubicacion}\n\n¡Nos vemos pronto! 💕'),
    ('confirmacion_cita', 'tiempo_0', 'Variación 4',
     E'Confirmación de cita ✅\n\nHola {nombre_cliente}, te confirmamos tu reserva para {fecha_cita} en *{nombre_negocio}*:\n\n{bloque_citas}\n\n{tolerancia}\n{ubicacion}\n\n¡Te esperamos para consentirte! 💅'),
    ('confirmacion_cita', 'tiempo_0', 'Variación 5',
     E'¡Todo listo, {nombre_cliente}! 🗓️💖 Tu cita para {fecha_cita} en *{nombre_negocio}* quedó reservada con éxito:\n\n{bloque_citas}\n\n{tolerancia}\n{ubicacion}\n\n¡Gracias por elegirnos! 🌸'),

    -- MULTIPLE (2+ citas agrupadas)
    ('confirmacion_cita_multiple', 'tiempo_0', 'Variación 1',
     E'¡Hola {nombre_cliente}! ✅ Tus citas para {fecha_cita} en *{nombre_negocio}* han sido confirmadas:\n\n{bloque_citas}\n\n{tolerancia}\n{ubicacion}\n\n¡Te esperamos! 💖'),
    ('confirmacion_cita_multiple', 'tiempo_0', 'Variación 2',
     E'¡Listo, {nombre_cliente}! 🌸 Ya quedaron agendadas y confirmadas tus citas para {fecha_cita} en *{nombre_negocio}*:\n\n{bloque_citas}\n\n{tolerancia}\n{ubicacion}\n\n¡Será un gusto atenderte! ✨'),
    ('confirmacion_cita_multiple', 'tiempo_0', 'Variación 3',
     E'¡Qué alegría recibirte, {nombre_cliente}! ✨ Tus espacios para {fecha_cita} en *{nombre_negocio}* están confirmados:\n\n{bloque_citas}\n\n{tolerancia}\n{ubicacion}\n\n¡Nos vemos pronto! 💕'),
    ('confirmacion_cita_multiple', 'tiempo_0', 'Variación 4',
     E'Confirmación de citas ✅\n\nHola {nombre_cliente}, te confirmamos tus reservas para {fecha_cita} en *{nombre_negocio}*:\n\n{bloque_citas}\n\n{tolerancia}\n{ubicacion}\n\n¡Te esperamos para consentirte! 💅'),
    ('confirmacion_cita_multiple', 'tiempo_0', 'Variación 5',
     E'¡Todo listo, {nombre_cliente}! 🗓️💖 Tus citas para {fecha_cita} en *{nombre_negocio}* quedaron reservadas con éxito:\n\n{bloque_citas}\n\n{tolerancia}\n{ubicacion}\n\n¡Gracias por elegirnos! 🌸')
)
INSERT INTO public.plantillas_automatizacion (
    business_id, flujo, tiempo, titulo, contenido, activo, es_default
)
SELECT
    n.id, c.flujo, c.tiempo, c.titulo, c.contenido, true, true
FROM public.negocios n
CROSS JOIN copys c
WHERE n.activo = true
  AND NOT EXISTS (
      SELECT 1
      FROM public.plantillas_automatizacion p
      WHERE p.business_id = n.id
        AND p.flujo       = c.flujo
        AND p.titulo      = c.titulo
  );

-- 2. Actualizar encolar_confirmaciones_cita() para leer copys rotativos
CREATE OR REPLACE FUNCTION public.encolar_confirmaciones_cita()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET statement_timeout TO '30s'
AS $function$
DECLARE
    v_negocio         record;
    v_cita            record;
    v_encolados       integer := 0;
    v_ya_en_cola      integer := 0;
    v_tz              text;
    v_hora_actual     time;
    v_dia_local       date;
    v_nombre_limpio   text;
    v_tel_limpio      text;
    v_cfg             jsonb;
    v_minutos_tol     integer;
    v_mostrar_esp     boolean;
    v_link_maps       text;
    v_tol_raw         text;
    v_tol_linea       text;
    v_ubi_linea       text;
    v_flujo_tpl       text;
    v_raw_contenido   text;
    v_ya_existe       boolean;
    v_ya_existe_vis   boolean;
    v_cant_citas      integer;
    v_cita_anchor_id  bigint;
    v_fecha_primera   timestamptz;
    v_bloque_citas    text;
    v_citas_ids       jsonb;
    v_fecha_humana    text;
    v_hora_primera    text;
    v_titulo          text;
    v_mensaje_texto   text;
    v_delay_ms        integer;
    v_servicio_meta   text;
    v_metadata        jsonb;
BEGIN
    FOR v_negocio IN
        SELECT
            n.id,
            n.nombre,
            n.timezone,
            n.bot_config,
            ie.instance_name,
            ie.api_key
        FROM public.negocios n
        JOIN public.instancias_evolution ie
            ON ie.business_id = n.id AND ie.status = 'conectado'
        WHERE n.activo = true
          AND ie.instance_name IS NOT NULL
          AND ie.api_key IS NOT NULL
          AND COALESCE((n.bot_config->'confirmacion_cita'->>'activa')::boolean, false) = true
    LOOP
        v_tz := COALESCE(NULLIF(TRIM(v_negocio.timezone), ''), 'America/Lima');
        v_hora_actual := (NOW() AT TIME ZONE v_tz)::time;

        -- Ventana operativa alineada con pg_cron: 7:00 AM – 9:59 PM local
        IF v_hora_actual < '07:00:00'::time OR v_hora_actual > '21:59:59'::time THEN
            CONTINUE;
        END IF;

        v_cfg := COALESCE(v_negocio.bot_config->'confirmacion_cita', '{}'::jsonb);
        v_tol_raw := TRIM(COALESCE(v_cfg->>'minutos_tolerancia', ''));
        IF v_tol_raw ~ '^[0-9]+$' THEN
            v_minutos_tol := NULLIF(v_tol_raw::integer, 0);
        ELSE
            v_minutos_tol := NULL;
        END IF;
        v_mostrar_esp := COALESCE((v_cfg->>'mostrar_especialista')::boolean, false);
        v_link_maps   := NULLIF(TRIM(COALESCE(v_cfg->>'link_ubicacion', '')), '');

        v_tol_linea := CASE
            WHEN v_minutos_tol IS NOT NULL AND v_minutos_tol > 0
            THEN '⏳ Tolerancia máxima de espera: ' || v_minutos_tol || ' minutos.'
            ELSE ''
        END;
        v_ubi_linea := CASE
            WHEN v_link_maps IS NOT NULL
            THEN '📍 Ubicación: ' || v_link_maps
            ELSE ''
        END;

        FOR v_cita IN
            SELECT
                c.id AS cita_id,
                c.cliente_id,
                cl.nombre   AS cliente_nombre_raw,
                cl.telefono AS cliente_tel_raw,
                c.servicio,
                c.fecha,
                c.created_at
            FROM public."Citas" c
            JOIN public."Clientes" cl ON cl.id = c.cliente_id
            WHERE c.business_id = v_negocio.id
              AND LOWER(c.estado) IN ('pendiente','confirmada','agendada','reagendada')
              AND c.created_at <= (NOW() - INTERVAL '4 minutes')
              AND c.created_at >= (NOW() - INTERVAL '60 minutes')
              AND c.fecha > (NOW() + INTERVAL '15 minutes')
              AND cl.telefono IS NOT NULL
            ORDER BY c.fecha ASC, c.id ASC
            LIMIT 15
        LOOP
            BEGIN
                v_tel_limpio := REGEXP_REPLACE(COALESCE(v_cita.cliente_tel_raw, ''), '[^0-9]', '', 'g');
                IF LENGTH(v_tel_limpio) = 9 THEN v_tel_limpio := '51' || v_tel_limpio; END IF;
                IF LENGTH(v_tel_limpio) < 9 THEN CONTINUE; END IF;

                SELECT EXISTS(
                    SELECT 1 FROM public.cola_mensajes_salientes
                    WHERE cita_id = v_cita.cita_id
                      AND flujo = 'confirmacion_cita'
                      AND estado IN ('pendiente','procesando','enviado')
                ) INTO v_ya_existe;

                IF v_ya_existe THEN
                    v_ya_en_cola := v_ya_en_cola + 1;
                    CONTINUE;
                END IF;

                v_dia_local := (v_cita.fecha AT TIME ZONE v_tz)::date;

                SELECT EXISTS(
                    SELECT 1
                    FROM public."Citas" c2
                    JOIN public.cola_mensajes_salientes q
                        ON q.business_id = v_negocio.id
                       AND q.cliente_id  = v_cita.cliente_id
                       AND q.flujo       = 'confirmacion_cita'
                       AND q.estado IN ('pendiente','procesando','enviado')
                       AND (
                           q.cita_id = c2.id
                           OR COALESCE(q.metadata->'citas_agrupadas', '[]'::jsonb) @> jsonb_build_array(c2.id)
                       )
                    WHERE c2.business_id = v_negocio.id
                      AND c2.cliente_id  = v_cita.cliente_id
                      AND LOWER(c2.estado) IN ('pendiente','confirmada','agendada','reagendada')
                      AND (c2.fecha AT TIME ZONE v_tz)::date = v_dia_local
                      AND ABS(EXTRACT(EPOCH FROM (c2.fecha - v_cita.fecha))) <= 14400
                ) INTO v_ya_existe_vis;

                IF v_ya_existe_vis THEN
                    v_ya_en_cola := v_ya_en_cola + 1;
                    CONTINUE;
                END IF;

                SELECT
                    COUNT(*)::integer,
                    (ARRAY_AGG(sub.id ORDER BY sub.fecha ASC, sub.id ASC))[1],
                    MIN(sub.fecha),
                    STRING_AGG(
                        '• *' || public.formatear_hora_humana(sub.fecha, v_tz) || '* — ' || sub.servicio_limpio
                        || CASE
                            WHEN v_mostrar_esp AND sub.esp_limpio IS NOT NULL
                            THEN ' (' || sub.esp_limpio || ')'
                            ELSE ''
                           END,
                        E'\n' ORDER BY sub.fecha ASC, sub.id ASC
                    ),
                    COALESCE(jsonb_agg(sub.id ORDER BY sub.fecha ASC, sub.id ASC), '[]'::jsonb)
                INTO
                    v_cant_citas,
                    v_cita_anchor_id,
                    v_fecha_primera,
                    v_bloque_citas,
                    v_citas_ids
                FROM (
                    SELECT
                        c2.id,
                        c2.fecha,
                        COALESCE(NULLIF(TRIM(c2.servicio), ''), 'tu servicio') AS servicio_limpio,
                        NULLIF(TRIM(COALESCE(s2.nombre, '')), '') AS esp_limpio
                    FROM public."Citas" c2
                    LEFT JOIN public.staff s2 ON s2.id = c2.staff_id
                    WHERE c2.business_id = v_negocio.id
                      AND c2.cliente_id  = v_cita.cliente_id
                      AND LOWER(c2.estado) IN ('pendiente','confirmada','agendada','reagendada')
                      AND (c2.fecha AT TIME ZONE v_tz)::date = v_dia_local
                      AND c2.fecha > (NOW() + INTERVAL '15 minutes')
                      AND ABS(EXTRACT(EPOCH FROM (c2.fecha - v_cita.fecha))) <= 14400
                ) sub;

                IF COALESCE(v_cant_citas, 0) = 0 THEN
                    CONTINUE;
                END IF;

                v_nombre_limpio := public.extraer_primer_nombre(v_cita.cliente_nombre_raw);
                v_fecha_humana  := public.formatear_fecha_humana(v_fecha_primera, v_tz);
                v_hora_primera  := public.formatear_hora_humana(v_fecha_primera, v_tz);

                IF v_cant_citas > 1 THEN
                    v_flujo_tpl     := 'confirmacion_cita_multiple';
                    v_servicio_meta := v_cant_citas || ' servicios agrupados';
                ELSE
                    v_flujo_tpl     := 'confirmacion_cita';
                    v_servicio_meta := COALESCE(NULLIF(TRIM(v_cita.servicio), ''), 'tu servicio');
                END IF;

                -- Buscar variación aleatoria en la biblioteca de copys
                SELECT p.contenido INTO v_raw_contenido
                FROM public.plantillas_automatizacion p
                WHERE p.business_id = v_negocio.id
                  AND p.flujo       = v_flujo_tpl
                  AND p.activo      = true
                ORDER BY RANDOM()
                LIMIT 1;

                IF v_raw_contenido IS NOT NULL THEN
                    v_mensaje_texto := v_raw_contenido;
                    v_mensaje_texto := REPLACE(v_mensaje_texto, '{nombre_cliente}', COALESCE(v_nombre_limpio, ''));
                    v_mensaje_texto := REPLACE(v_mensaje_texto, '{nombre_negocio}', COALESCE(v_negocio.nombre, ''));
                    v_mensaje_texto := REPLACE(v_mensaje_texto, '{fecha_cita}',     COALESCE(v_fecha_humana, ''));
                    v_mensaje_texto := REPLACE(v_mensaje_texto, '{bloque_citas}',   COALESCE(v_bloque_citas, ''));
                    v_mensaje_texto := REPLACE(v_mensaje_texto, '{tolerancia}',     v_tol_linea);
                    v_mensaje_texto := REPLACE(v_mensaje_texto, '{ubicacion}',      v_ubi_linea);
                    -- Limpiar saltos de línea sobrantes cuando tolerancia/ubicación están vacíos
                    v_mensaje_texto := REGEXP_REPLACE(v_mensaje_texto, E'\\n{3,}', E'\n\n', 'g');
                    v_mensaje_texto := TRIM(v_mensaje_texto);
                ELSE
                    IF v_cant_citas > 1 THEN
                        v_titulo := '¡Hola ' || v_nombre_limpio || '! ✅ Tus citas para '
                            || v_fecha_humana || ' en *' || v_negocio.nombre || '* han sido confirmadas:';
                    ELSE
                        v_titulo := '¡Hola ' || v_nombre_limpio || '! ✅ Tu cita para '
                            || v_fecha_humana || ' en *' || v_negocio.nombre || '* ha sido confirmada:';
                    END IF;

                    v_mensaje_texto := v_titulo || E'\n\n' || v_bloque_citas;
                    IF v_tol_linea <> '' THEN
                        v_mensaje_texto := v_mensaje_texto || E'\n\n' || v_tol_linea;
                    END IF;
                    IF v_ubi_linea <> '' THEN
                        v_mensaje_texto := v_mensaje_texto || CASE WHEN v_tol_linea <> '' THEN E'\n' ELSE E'\n\n' END || v_ubi_linea;
                    END IF;
                    v_mensaje_texto := v_mensaje_texto || E'\n\n¡Te esperamos! 💖';
                END IF;

                v_metadata := jsonb_build_object(
                    'servicio',            v_servicio_meta,
                    'fecha',               v_fecha_primera,
                    'fecha_humana',        v_fecha_humana,
                    'hora_humana',         v_hora_primera,
                    'negocio',             v_negocio.nombre,
                    'agrupado',            (v_cant_citas > 1),
                    'cantidad_citas',      v_cant_citas,
                    'citas_agrupadas',     v_citas_ids,
                    'cita_id_disparadora', v_cita.cita_id,
                    'flujo_plantilla',     v_flujo_tpl
                );

                v_delay_ms := (public.calcular_delay_escritura_humana(v_mensaje_texto) * 1000)::integer;

                INSERT INTO public.cola_mensajes_salientes (
                    business_id, cliente_id, cita_id, telefono,
                    flujo, mensaje, delay_ms,
                    instance_name, api_key,
                    estado, proximo_intento_at,
                    metadata
                ) VALUES (
                    v_negocio.id, v_cita.cliente_id, v_cita_anchor_id, v_tel_limpio,
                    'confirmacion_cita', v_mensaje_texto, v_delay_ms,
                    v_negocio.instance_name, v_negocio.api_key,
                    'pendiente', now(),
                    v_metadata
                );
                v_encolados := v_encolados + 1;

            EXCEPTION WHEN OTHERS THEN
                RAISE WARNING 'encolar_confirmaciones_cita - cita %: %', v_cita.cita_id, SQLERRM;
            END;
        END LOOP;
    END LOOP;

    RETURN jsonb_build_object(
        'success',    true,
        'encolados',  v_encolados,
        'ya_en_cola', v_ya_en_cola,
        'timestamp',  now()
    );
END;
$function$;
