-- ============================================================================
-- Migración quirúrgica Fase 2:
--   1. public.encolar_confirmaciones_cita()  (opt-in por salón en bot_config)
--   2. public.encolar_recordatorios()        (ventana 07:00-21:45 + cooldown cruzado)
-- Fecha: 2026-12-29
-- Alcance: Solo funciones de encolado (NO hace HTTP, NO modifica Citas ni
--          despachar_cola_mensajes(), NO toca los 4 puntos de entrada de UI).
-- ============================================================================

-- ────────────────────────────────────────────────────────────────────────────
-- 1. NUEVA FUNCIÓN: public.encolar_confirmaciones_cita()
-- ────────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.encolar_confirmaciones_cita()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET statement_timeout TO '30s'
AS $function$
/*
  RESPONSABILIDAD ÚNICA: Detectar citas recién registradas en salones con
  bot_config.confirmacion_cita.activa = true y encolar 1 confirmación limpia
  (con debounce de 4 min y agrupación por visita ±4h) en cola_mensajes_salientes.
  NO hace llamadas HTTP. El envío lo hace despachar_cola_mensajes().
*/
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
              -- Debounce 4 min (da margen a correcciones / segundo servicio)
              -- Tope 60 min (nunca dispara citas históricas al activar el flujo)
              AND c.created_at <= (NOW() - INTERVAL '4 minutes')
              AND c.created_at >= (NOW() - INTERVAL '60 minutes')
              -- Filtrar walk-ins o citas retroactivas
              AND c.fecha > (NOW() + INTERVAL '15 minutes')
              AND cl.telefono IS NOT NULL
            ORDER BY c.fecha ASC, c.id ASC
            LIMIT 15
        LOOP
            BEGIN
                v_tel_limpio := REGEXP_REPLACE(COALESCE(v_cita.cliente_tel_raw, ''), '[^0-9]', '', 'g');
                IF LENGTH(v_tel_limpio) = 9 THEN v_tel_limpio := '51' || v_tel_limpio; END IF;
                IF LENGTH(v_tel_limpio) < 9 THEN CONTINUE; END IF;

                -- Idempotencia exacta por cita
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

                -- Idempotencia por visita (mismo cliente, mismo día local, ventana ±4h)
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

                -- Agrupar TODAS las citas futuras activas de la misma visita (±4h, mismo día)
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
                    v_titulo := '¡Hola ' || v_nombre_limpio || '! ✅ Tus citas para '
                        || v_fecha_humana || ' en *' || v_negocio.nombre || '* han sido confirmadas:';
                    v_servicio_meta := v_cant_citas || ' servicios agrupados';
                ELSE
                    v_titulo := '¡Hola ' || v_nombre_limpio || '! ✅ Tu cita para '
                        || v_fecha_humana || ' en *' || v_negocio.nombre || '* ha sido confirmada:';
                    v_servicio_meta := COALESCE(NULLIF(TRIM(v_cita.servicio), ''), 'tu servicio');
                END IF;

                v_mensaje_texto := v_titulo || E'\n\n' || v_bloque_citas;

                IF v_minutos_tol IS NOT NULL AND v_minutos_tol > 0 THEN
                    v_mensaje_texto := v_mensaje_texto
                        || E'\n\n⏳ Tolerancia máxima de espera: ' || v_minutos_tol || ' minutos.';
                END IF;

                IF v_link_maps IS NOT NULL THEN
                    IF v_minutos_tol IS NOT NULL AND v_minutos_tol > 0 THEN
                        v_mensaje_texto := v_mensaje_texto || E'\n📍 Ubicación: ' || v_link_maps;
                    ELSE
                        v_mensaje_texto := v_mensaje_texto || E'\n\n📍 Ubicación: ' || v_link_maps;
                    END IF;
                END IF;

                v_mensaje_texto := v_mensaje_texto || E'\n\n¡Te esperamos! 💖';

                v_metadata := jsonb_build_object(
                    'servicio',            v_servicio_meta,
                    'fecha',               v_fecha_primera,
                    'fecha_humana',        v_fecha_humana,
                    'hora_humana',         v_hora_primera,
                    'negocio',             v_negocio.nombre,
                    'agrupado',            (v_cant_citas > 1),
                    'cantidad_citas',      v_cant_citas,
                    'citas_agrupadas',     v_citas_ids,
                    'cita_id_disparadora', v_cita.cita_id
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


-- ────────────────────────────────────────────────────────────────────────────
-- 2. ACTUALIZACIÓN QUIRÚRGICA: public.encolar_recordatorios()
--    - Ventana local alineada con crons: 07:00 – 21:45 (permite recordar 9:00 AM)
--    - Cooldown cruzado contra confirmacion_cita:
--        * recordatorio_24h: omite si confirmacion_cita salió hace < 18h
--        * recordatorio_3h:  omite si confirmacion_cita salió hace < 3h
--    - Mantiene intacta la agrupación por día/visita y las citas individuales.
-- ────────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.encolar_recordatorios()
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
    v_raw_contenido   text;
    v_mensaje_texto   text;
    v_flujo_key       text;
    v_fecha_humana    text;
    v_hora_humana     text;
    v_hora_primera    text;
    v_preposicion_hr  text;
    v_especialista    text;
    v_tel_limpio      text;
    v_delay_ms        integer;
    v_ya_existe       boolean;
    v_ya_existe_dia   boolean;
    v_conf_reciente   boolean;
    v_cant_citas      integer;
    v_cita_anchor_id  bigint;
    v_fecha_primera   timestamptz;
    v_fecha_ultima    timestamptz;
    v_bloque_citas    text;
    v_citas_ids       jsonb;
    v_metadata        jsonb;
    v_servicio_meta   text;
BEGIN
    FOR v_negocio IN
        SELECT n.id, n.nombre, ie.instance_name, ie.api_key, n.timezone, n.recursos_saas
        FROM public.negocios n
        JOIN public.instancias_evolution ie
            ON ie.business_id = n.id AND ie.status = 'conectado'
        WHERE n.activo = true
          AND ie.instance_name IS NOT NULL
          AND ie.api_key IS NOT NULL
          AND COALESCE(
                (n.bot_config->'flujos_activos'->>'recordatorios')::boolean,
                (n.recursos_saas->'automatizaciones'->>'recordatorios_activos')::boolean,
                true
              ) = true
    LOOP
        v_tz := COALESCE(v_negocio.timezone, 'America/Lima');
        v_hora_actual := (NOW() AT TIME ZONE v_tz)::time;

        -- Ventana operativa alineada con pg_cron (7:00 AM – 9:45 PM local)
        IF v_hora_actual < '07:00:00'::time OR v_hora_actual > '21:45:00'::time THEN
            CONTINUE;
        END IF;

        -- ─────────────────────────────────────────────
        -- 1. RECORDATORIOS 24H ANTES
        -- ─────────────────────────────────────────────
        FOR v_cita IN
            SELECT
                c.id AS cita_id,
                c.cliente_id,
                cl.nombre  AS cliente_nombre_raw,
                cl.telefono AS cliente_tel_raw,
                c.servicio,
                c.fecha,
                s.nombre   AS especialista_nombre,
                cl.bot_pausado
            FROM public."Citas" c
            JOIN public."Clientes" cl ON cl.id = c.cliente_id
            LEFT JOIN public.staff s ON s.id = c.staff_id
            WHERE c.business_id = v_negocio.id
              AND LOWER(c.estado) IN ('pendiente','confirmada','agendada','reagendada')
              AND (c.recordatorio_24h_enviado IS NULL OR c.recordatorio_24h_enviado = false)
              AND c.fecha >= (NOW() + INTERVAL '18 hours')
              AND c.fecha <= (NOW() + INTERVAL '28 hours')
              AND cl.telefono IS NOT NULL
            ORDER BY c.fecha ASC, c.id ASC
            LIMIT 15
        LOOP
            BEGIN
                v_tel_limpio := REGEXP_REPLACE(COALESCE(v_cita.cliente_tel_raw,''), '[^0-9]','','g');
                IF LENGTH(v_tel_limpio) = 9 THEN v_tel_limpio := '51' || v_tel_limpio; END IF;
                IF LENGTH(v_tel_limpio) < 9 THEN CONTINUE; END IF;

                SELECT EXISTS(
                    SELECT 1 FROM public.cola_mensajes_salientes
                    WHERE cita_id = v_cita.cita_id
                      AND flujo = 'recordatorio_24h'
                      AND estado IN ('pendiente','procesando','enviado')
                ) INTO v_ya_existe;

                IF v_ya_existe THEN
                    v_ya_en_cola := v_ya_en_cola + 1;
                    CONTINUE;
                END IF;

                v_flujo_key := 'recordatorio_24h';
                v_dia_local := (v_cita.fecha AT TIME ZONE v_tz)::date;

                -- Cooldown cruzado: si ya recibió confirmacion_cita hace < 18h para este día, omitir 24h
                SELECT EXISTS(
                    SELECT 1
                    FROM public."Citas" c2
                    JOIN public.cola_mensajes_salientes q
                        ON q.business_id = v_negocio.id
                       AND q.cliente_id  = v_cita.cliente_id
                       AND q.flujo       = 'confirmacion_cita'
                       AND q.estado IN ('pendiente','procesando','enviado')
                       AND q.created_at >= (NOW() - INTERVAL '18 hours')
                       AND (
                           q.cita_id = c2.id
                           OR COALESCE(q.metadata->'citas_agrupadas', '[]'::jsonb) @> jsonb_build_array(c2.id)
                       )
                    WHERE c2.business_id = v_negocio.id
                      AND c2.cliente_id  = v_cita.cliente_id
                      AND (c2.fecha AT TIME ZONE v_tz)::date = v_dia_local
                      AND LOWER(c2.estado) IN ('pendiente','confirmada','agendada','reagendada')
                ) INTO v_conf_reciente;

                IF v_conf_reciente THEN
                    v_ya_en_cola := v_ya_en_cola + 1;
                    CONTINUE;
                END IF;

                -- No duplicar recordatorio 24h si ya existe uno para esta clienta en el mismo día
                SELECT EXISTS(
                    SELECT 1
                    FROM public."Citas" c2
                    WHERE c2.business_id = v_negocio.id
                      AND c2.cliente_id  = v_cita.cliente_id
                      AND (c2.fecha AT TIME ZONE v_tz)::date = v_dia_local
                      AND LOWER(c2.estado) IN ('pendiente','confirmada','agendada','reagendada')
                      AND (
                          c2.recordatorio_24h_enviado = true
                          OR EXISTS (
                              SELECT 1 FROM public.cola_mensajes_salientes q
                              WHERE q.cita_id = c2.id
                                AND q.flujo   = 'recordatorio_24h'
                                AND q.estado IN ('pendiente','procesando','enviado')
                          )
                      )
                ) INTO v_ya_existe_dia;

                IF v_ya_existe_dia THEN
                    v_ya_en_cola := v_ya_en_cola + 1;
                    CONTINUE;
                END IF;

                SELECT
                    COUNT(*)::integer,
                    (ARRAY_AGG(sub.id ORDER BY sub.fecha ASC, sub.id ASC))[1],
                    MIN(sub.fecha),
                    MAX(sub.fecha),
                    STRING_AGG(
                        '• *' || public.formatear_hora_humana(sub.fecha, v_tz) || '* — ' || sub.servicio_limpio,
                        E'\n' ORDER BY sub.fecha ASC, sub.id ASC
                    ),
                    COALESCE(jsonb_agg(sub.id ORDER BY sub.fecha ASC, sub.id ASC), '[]'::jsonb)
                INTO
                    v_cant_citas,
                    v_cita_anchor_id,
                    v_fecha_primera,
                    v_fecha_ultima,
                    v_bloque_citas,
                    v_citas_ids
                FROM (
                    SELECT
                        c2.id,
                        c2.fecha,
                        COALESCE(NULLIF(TRIM(c2.servicio), ''), 'tu servicio') AS servicio_limpio
                    FROM public."Citas" c2
                    WHERE c2.business_id = v_negocio.id
                      AND c2.cliente_id  = v_cita.cliente_id
                      AND LOWER(c2.estado) IN ('pendiente','confirmada','agendada','reagendada')
                      AND (c2.fecha AT TIME ZONE v_tz)::date = v_dia_local
                      AND c2.fecha >= NOW()
                ) sub;

                v_nombre_limpio := public.extraer_primer_nombre(v_cita.cliente_nombre_raw);

                IF v_cant_citas > 1 THEN
                    v_fecha_humana := public.formatear_fecha_humana(v_fecha_primera, v_tz);
                    v_hora_primera := public.formatear_hora_humana(v_fecha_primera, v_tz);
                    v_preposicion_hr := CASE
                        WHEN v_fecha_primera = v_fecha_ultima THEN
                            CASE WHEN v_hora_primera ~ '^1([^0-9]|$)' THEN 'a la ' ELSE 'a las ' END
                        ELSE
                            CASE WHEN v_hora_primera ~ '^1([^0-9]|$)' THEN 'desde la ' ELSE 'desde las ' END
                    END;

                    v_mensaje_texto := '¡Hola ' || v_nombre_limpio || '! 💖 Te recordamos tus citas para '
                        || v_fecha_humana || ' en *' || v_negocio.nombre || '*:'
                        || E'\n\n' || v_bloque_citas || E'\n\n'
                        || '¿Nos confirmas tu asistencia ' || v_preposicion_hr || v_hora_primera || '? 🗓️✨';

                    v_servicio_meta := v_cant_citas || ' servicios agrupados';
                    v_metadata := jsonb_build_object(
                        'servicio',            v_servicio_meta,
                        'fecha',               v_fecha_primera,
                        'fecha_humana',        v_fecha_humana,
                        'hora_humana',         v_hora_primera,
                        'negocio',             v_negocio.nombre,
                        'agrupado',            true,
                        'cantidad_citas',      v_cant_citas,
                        'citas_agrupadas',     v_citas_ids,
                        'cita_id_disparadora', v_cita.cita_id
                    );
                ELSE
                    v_cita_anchor_id := v_cita.cita_id;
                    v_fecha_humana   := public.formatear_fecha_humana(v_cita.fecha, v_tz);
                    v_hora_humana    := public.formatear_hora_humana(v_cita.fecha, v_tz);
                    v_especialista   := COALESCE(v_cita.especialista_nombre, 'nuestro equipo');

                    SELECT p.contenido INTO v_raw_contenido
                    FROM public.plantillas_automatizacion p
                    WHERE p.business_id = v_negocio.id
                      AND p.flujo = v_flujo_key
                      AND p.activo = true
                    ORDER BY RANDOM() LIMIT 1;

                    IF v_raw_contenido IS NOT NULL THEN
                        v_mensaje_texto := public.construir_mensaje_recordatorio_humano(
                            v_raw_contenido, v_nombre_limpio, v_cita.servicio,
                            v_fecha_humana, v_hora_humana, v_especialista, v_negocio.nombre
                        );
                    ELSE
                        v_mensaje_texto := '¡Hola ' || v_nombre_limpio || '! 🌸✨ Te recordamos tu cita para '
                            || v_fecha_humana || ' a las ' || v_hora_humana
                            || ' en *' || v_negocio.nombre || '* para tu *'
                            || COALESCE(v_cita.servicio,'cita') || '*. ¿Nos confirmas tu asistencia? 💕';
                        v_mensaje_texto := public.reemplazar_servicio_gramatical(
                            v_mensaje_texto, COALESCE(v_cita.servicio,'tu servicio')
                        );
                    END IF;

                    v_metadata := jsonb_build_object(
                        'servicio',     v_cita.servicio,
                        'fecha',        v_cita.fecha,
                        'fecha_humana', v_fecha_humana,
                        'hora_humana',  v_hora_humana,
                        'negocio',      v_negocio.nombre
                    );
                END IF;

                v_delay_ms := (public.calcular_delay_escritura_humana(v_mensaje_texto) * 1000)::integer;

                INSERT INTO public.cola_mensajes_salientes (
                    business_id, cliente_id, cita_id, telefono,
                    flujo, mensaje, delay_ms,
                    instance_name, api_key,
                    estado, proximo_intento_at,
                    metadata
                ) VALUES (
                    v_negocio.id, v_cita.cliente_id, v_cita_anchor_id, v_tel_limpio,
                    v_flujo_key, v_mensaje_texto, v_delay_ms,
                    v_negocio.instance_name, v_negocio.api_key,
                    'pendiente', now(),
                    v_metadata
                );
                v_encolados := v_encolados + 1;

            EXCEPTION WHEN OTHERS THEN
                RAISE WARNING 'encolar_recordatorios 24h - cita %: %', v_cita.cita_id, SQLERRM;
            END;
        END LOOP;

        -- ─────────────────────────────────────────────
        -- 2. RECORDATORIOS 3H ANTES
        -- ─────────────────────────────────────────────
        FOR v_cita IN
            SELECT
                c.id AS cita_id,
                c.cliente_id,
                cl.nombre  AS cliente_nombre_raw,
                cl.telefono AS cliente_tel_raw,
                c.servicio,
                c.fecha,
                s.nombre   AS especialista_nombre,
                cl.bot_pausado
            FROM public."Citas" c
            JOIN public."Clientes" cl ON cl.id = c.cliente_id
            LEFT JOIN public.staff s ON s.id = c.staff_id
            WHERE c.business_id = v_negocio.id
              AND LOWER(c.estado) IN ('pendiente','confirmada','agendada','reagendada')
              AND (c.recordatorio_3h_enviado IS NULL OR c.recordatorio_3h_enviado = false)
              AND c.fecha >= (NOW() + INTERVAL '1 hour 30 minutes')
              AND c.fecha <= (NOW() + INTERVAL '3 hours 45 minutes')
              AND cl.telefono IS NOT NULL
            ORDER BY c.fecha ASC, c.id ASC
            LIMIT 15
        LOOP
            BEGIN
                v_tel_limpio := REGEXP_REPLACE(COALESCE(v_cita.cliente_tel_raw,''), '[^0-9]','','g');
                IF LENGTH(v_tel_limpio) = 9 THEN v_tel_limpio := '51' || v_tel_limpio; END IF;
                IF LENGTH(v_tel_limpio) < 9 THEN CONTINUE; END IF;

                SELECT EXISTS(
                    SELECT 1 FROM public.cola_mensajes_salientes
                    WHERE cita_id = v_cita.cita_id
                      AND flujo = 'recordatorio_3h'
                      AND estado IN ('pendiente','procesando','enviado')
                ) INTO v_ya_existe;

                IF v_ya_existe THEN
                    v_ya_en_cola := v_ya_en_cola + 1;
                    CONTINUE;
                END IF;

                v_flujo_key := 'recordatorio_3h';
                v_dia_local := (v_cita.fecha AT TIME ZONE v_tz)::date;

                -- Cooldown cruzado: si ya recibió confirmacion_cita hace < 3h para esta visita, omitir 3h
                SELECT EXISTS(
                    SELECT 1
                    FROM public."Citas" c2
                    JOIN public.cola_mensajes_salientes q
                        ON q.business_id = v_negocio.id
                       AND q.cliente_id  = v_cita.cliente_id
                       AND q.flujo       = 'confirmacion_cita'
                       AND q.estado IN ('pendiente','procesando','enviado')
                       AND q.created_at >= (NOW() - INTERVAL '3 hours')
                       AND (
                           q.cita_id = c2.id
                           OR COALESCE(q.metadata->'citas_agrupadas', '[]'::jsonb) @> jsonb_build_array(c2.id)
                       )
                    WHERE c2.business_id = v_negocio.id
                      AND c2.cliente_id  = v_cita.cliente_id
                      AND (c2.fecha AT TIME ZONE v_tz)::date = v_dia_local
                      AND LOWER(c2.estado) IN ('pendiente','confirmada','agendada','reagendada')
                      AND ABS(EXTRACT(EPOCH FROM (c2.fecha - v_cita.fecha))) <= 14400
                ) INTO v_conf_reciente;

                IF v_conf_reciente THEN
                    v_ya_en_cola := v_ya_en_cola + 1;
                    CONTINUE;
                END IF;

                -- No duplicar recordatorio 3h para la misma visita (±4h, mismo día)
                SELECT EXISTS(
                    SELECT 1
                    FROM public."Citas" c2
                    WHERE c2.business_id = v_negocio.id
                      AND c2.cliente_id  = v_cita.cliente_id
                      AND (c2.fecha AT TIME ZONE v_tz)::date = v_dia_local
                      AND LOWER(c2.estado) IN ('pendiente','confirmada','agendada','reagendada')
                      AND ABS(EXTRACT(EPOCH FROM (c2.fecha - v_cita.fecha))) <= 14400
                      AND (
                          c2.recordatorio_3h_enviado = true
                          OR EXISTS (
                              SELECT 1 FROM public.cola_mensajes_salientes q
                              WHERE q.cita_id = c2.id
                                AND q.flujo   = 'recordatorio_3h'
                                AND q.estado IN ('pendiente','procesando','enviado')
                          )
                      )
                ) INTO v_ya_existe_dia;

                IF v_ya_existe_dia THEN
                    v_ya_en_cola := v_ya_en_cola + 1;
                    CONTINUE;
                END IF;

                SELECT
                    COUNT(*)::integer,
                    (ARRAY_AGG(sub.id ORDER BY sub.fecha ASC, sub.id ASC))[1],
                    MIN(sub.fecha),
                    MAX(sub.fecha),
                    STRING_AGG(
                        '• *' || public.formatear_hora_humana(sub.fecha, v_tz) || '* — ' || sub.servicio_limpio,
                        E'\n' ORDER BY sub.fecha ASC, sub.id ASC
                    ),
                    COALESCE(jsonb_agg(sub.id ORDER BY sub.fecha ASC, sub.id ASC), '[]'::jsonb)
                INTO
                    v_cant_citas,
                    v_cita_anchor_id,
                    v_fecha_primera,
                    v_fecha_ultima,
                    v_bloque_citas,
                    v_citas_ids
                FROM (
                    SELECT
                        c2.id,
                        c2.fecha,
                        COALESCE(NULLIF(TRIM(c2.servicio), ''), 'tu servicio') AS servicio_limpio
                    FROM public."Citas" c2
                    WHERE c2.business_id = v_negocio.id
                      AND c2.cliente_id  = v_cita.cliente_id
                      AND LOWER(c2.estado) IN ('pendiente','confirmada','agendada','reagendada')
                      AND (c2.fecha AT TIME ZONE v_tz)::date = v_dia_local
                      AND c2.fecha >= NOW()
                      AND ABS(EXTRACT(EPOCH FROM (c2.fecha - v_cita.fecha))) <= 14400
                ) sub;

                v_nombre_limpio := public.extraer_primer_nombre(v_cita.cliente_nombre_raw);

                IF v_cant_citas > 1 THEN
                    v_fecha_humana := public.formatear_fecha_humana(v_fecha_primera, v_tz);
                    v_hora_primera := public.formatear_hora_humana(v_fecha_primera, v_tz);
                    v_preposicion_hr := CASE
                        WHEN v_fecha_primera = v_fecha_ultima THEN
                            CASE WHEN v_hora_primera ~ '^1([^0-9]|$)' THEN 'a la ' ELSE 'a las ' END
                        ELSE
                            CASE WHEN v_hora_primera ~ '^1([^0-9]|$)' THEN 'desde la ' ELSE 'desde las ' END
                    END;

                    v_mensaje_texto := '¡Hola ' || v_nombre_limpio || '! 💖 Ya casi es hora de consentirte en *'
                        || v_negocio.nombre || '*. Te recordamos tus citas para ' || v_fecha_humana || ':'
                        || E'\n\n' || v_bloque_citas || E'\n\n'
                        || '¡Te esperamos ' || v_preposicion_hr || v_hora_primera || '! 🌸✨';

                    v_servicio_meta := v_cant_citas || ' servicios agrupados';
                    v_metadata := jsonb_build_object(
                        'servicio',            v_servicio_meta,
                        'fecha',               v_fecha_primera,
                        'fecha_humana',        v_fecha_humana,
                        'hora_humana',         v_hora_primera,
                        'negocio',             v_negocio.nombre,
                        'agrupado',            true,
                        'cantidad_citas',      v_cant_citas,
                        'citas_agrupadas',     v_citas_ids,
                        'cita_id_disparadora', v_cita.cita_id
                    );
                ELSE
                    v_cita_anchor_id := v_cita.cita_id;
                    v_fecha_humana   := public.formatear_fecha_humana(v_cita.fecha, v_tz);
                    v_hora_humana    := public.formatear_hora_humana(v_cita.fecha, v_tz);
                    v_especialista   := COALESCE(v_cita.especialista_nombre, 'nuestro equipo');

                    SELECT p.contenido INTO v_raw_contenido
                    FROM public.plantillas_automatizacion p
                    WHERE p.business_id = v_negocio.id
                      AND p.flujo = v_flujo_key
                      AND p.activo = true
                    ORDER BY RANDOM() LIMIT 1;

                    IF v_raw_contenido IS NOT NULL THEN
                        v_mensaje_texto := public.construir_mensaje_recordatorio_humano(
                            v_raw_contenido, v_nombre_limpio, v_cita.servicio,
                            v_fecha_humana, v_hora_humana, v_especialista, v_negocio.nombre
                        );
                    ELSE
                        v_mensaje_texto := '¡Hola ' || v_nombre_limpio || '! 💖 Te esperamos hoy a las '
                            || v_hora_humana || ' para tu *' || COALESCE(v_cita.servicio,'cita')
                            || '* en *' || v_negocio.nombre || '*. ¡Ya casi es tu turno! 🌸';
                        v_mensaje_texto := public.reemplazar_servicio_gramatical(
                            v_mensaje_texto, COALESCE(v_cita.servicio,'tu servicio')
                        );
                    END IF;

                    v_metadata := jsonb_build_object(
                        'servicio',     v_cita.servicio,
                        'fecha',        v_cita.fecha,
                        'fecha_humana', v_fecha_humana,
                        'hora_humana',  v_hora_humana,
                        'negocio',      v_negocio.nombre
                    );
                END IF;

                v_delay_ms := (public.calcular_delay_escritura_humana(v_mensaje_texto) * 1000)::integer;

                INSERT INTO public.cola_mensajes_salientes (
                    business_id, cliente_id, cita_id, telefono,
                    flujo, mensaje, delay_ms,
                    instance_name, api_key,
                    estado, proximo_intento_at,
                    metadata
                ) VALUES (
                    v_negocio.id, v_cita.cliente_id, v_cita_anchor_id, v_tel_limpio,
                    v_flujo_key, v_mensaje_texto, v_delay_ms,
                    v_negocio.instance_name, v_negocio.api_key,
                    'pendiente', now(),
                    v_metadata
                );
                v_encolados := v_encolados + 1;

            EXCEPTION WHEN OTHERS THEN
                RAISE WARNING 'encolar_recordatorios 3h - cita %: %', v_cita.cita_id, SQLERRM;
            END;
        END LOOP;

    END LOOP;

    RETURN jsonb_build_object(
        'success',      true,
        'encolados',    v_encolados,
        'ya_en_cola',   v_ya_en_cola,
        'timestamp',    now()
    );
END;
$function$;
