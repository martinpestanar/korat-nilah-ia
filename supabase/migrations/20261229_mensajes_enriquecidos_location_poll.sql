-- ============================================================================
-- Migración quirúrgica: Mensajes enriquecidos en Evolution API
--   1. public.despachar_cola_mensajes(integer) -> soporta media_type='location'
--      y media_type='poll' (con validación estricta y fallback seguro a sendText).
--   2. public.encolar_confirmaciones_cita()    -> sendLocation solo a clientas
--      nuevas (opt-in por salón vía bot_config.confirmacion_cita).
--   3. public.encolar_recordatorios()          -> sendPoll en recordatorio_24h
--      (opt-in por salón vía bot_config.recordatorios.usar_encuesta_24h).
--      recordatorio_3h permanece 100% solo texto corto.
-- Fecha: 2026-12-29
-- Sin sendContact, sin sendButtons/sendList, cero tablas/columnas nuevas.
-- ============================================================================

-- ────────────────────────────────────────────────────────────────────────────
-- 1. public.despachar_cola_mensajes(p_lote integer DEFAULT 5)
-- ────────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.despachar_cola_mensajes(p_lote integer DEFAULT 5)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET statement_timeout TO '45s'
AS $function$
DECLARE
    v_msg                record;
    v_http_res           extensions.http_response;
    v_enviados           integer := 0;
    v_fallidos           integer := 0;
    v_reintentados       integer := 0;
    v_http_status        integer;
    v_backoff_mins       integer;
    v_error_detalle      text;
    v_consecutive_errors integer := 0;
    v_circuit_broken     boolean := false;
    v_tel_auto           text;
    v_loc_lat_raw        text;
    v_loc_lng_raw        text;
    v_poll_vals          jsonb;
    v_poll_count         integer;
    v_mirror_texto       text;
    v_mirror_tipo        text;
BEGIN
    FOR v_msg IN
        SELECT *
        FROM public.cola_mensajes_salientes
        WHERE estado = 'pendiente'
          AND proximo_intento_at <= now()
        ORDER BY proximo_intento_at ASC
        LIMIT p_lote
        FOR UPDATE SKIP LOCKED
    LOOP
        -- Circuit Breaker
        IF v_consecutive_errors >= 2 THEN
            v_circuit_broken := true;
            EXIT;
        END IF;

        -- Auto-sanitizar y auto-resolver teléfono si es inválido o LID
        SELECT public.fn_sanitizar_y_resolver_telefono_cliente(
            v_msg.business_id,
            v_msg.cliente_id,
            v_msg.telefono,
            (SELECT cl_sub.nombre FROM public."Clientes" cl_sub WHERE cl_sub.id = v_msg.cliente_id),
            (SELECT neg_sub.pais FROM public.negocios neg_sub WHERE neg_sub.id = v_msg.business_id)
        ) INTO v_tel_auto;

        IF v_tel_auto IS NOT NULL THEN
            IF v_tel_auto <> v_msg.telefono THEN
                v_msg.telefono := v_tel_auto;
                UPDATE public.cola_mensajes_salientes
                SET telefono = v_tel_auto, updated_at = now()
                WHERE id = v_msg.id;
            END IF;
        ELSE
            UPDATE public.cola_mensajes_salientes
            SET estado = 'omitido',
                error_mensaje = 'Omitido automáticamente: Identificador LID sin número telefónico real vinculado',
                updated_at = now()
            WHERE id = v_msg.id;
            CONTINUE;
        END IF;

        -- CANDADO CRÍTICO DE IDEMPOTENCIA / ANTI-DUPLICIDAD INTELIGENTE (15 min)
        IF EXISTS (
            SELECT 1 FROM public.mensajes m_recent
            WHERE m_recent.business_id = v_msg.business_id
              AND m_recent.cliente_id = v_msg.cliente_id
              AND m_recent.direccion = 'saliente'
              AND m_recent.created_at >= (now() - interval '15 minutes')
              AND NOT (
                  v_msg.flujo IN ('fidelizacion_recompensa', 'fidelizacion_sellos_recompensa', 'club_glow_sellos')
                  AND m_recent.campana_origen IN ('recompensa_fidelizacion', 'fidelizacion_recompensa')
                  AND ABS(EXTRACT(EPOCH FROM (m_recent.created_at - v_msg.created_at))) < 15
              )
              AND (
                  m_recent.campana_origen = v_msg.flujo
                  OR LEFT(m_recent.contenido, 40) = LEFT(v_msg.mensaje, 40)
              )
        ) OR EXISTS (
            SELECT 1 FROM public.cola_mensajes_salientes cms_recent
            WHERE cms_recent.id <> v_msg.id
              AND cms_recent.business_id = v_msg.business_id
              AND cms_recent.cliente_id = v_msg.cliente_id
              AND cms_recent.estado = 'enviado'
              AND cms_recent.enviado_at >= (now() - interval '15 minutes')
              AND (
                  cms_recent.flujo = v_msg.flujo
                  OR LEFT(cms_recent.mensaje, 40) = LEFT(v_msg.mensaje, 40)
              )
        ) THEN
            UPDATE public.cola_mensajes_salientes
            SET estado = 'omitido',
                error_mensaje = 'Omitido automáticamente: Mensaje similar ya entregado en los últimos 15 min (anti-duplicado)',
                updated_at = now()
            WHERE id = v_msg.id;
            CONTINUE;
        END IF;

        -- Validación previa para media_type='location' (evita HTTP 400 o circuit breaker)
        IF v_msg.media_type = 'location' THEN
            v_loc_lat_raw := TRIM(COALESCE(v_msg.metadata->'location'->>'latitude', ''));
            v_loc_lng_raw := TRIM(COALESCE(v_msg.metadata->'location'->>'longitude', ''));
            IF NOT (v_loc_lat_raw ~ '^-?[0-9]+(\.[0-9]+)?$' AND v_loc_lng_raw ~ '^-?[0-9]+(\.[0-9]+)?$') THEN
                UPDATE public.cola_mensajes_salientes
                SET estado = 'omitido',
                    error_mensaje = 'Omitido automáticamente: Coordenadas de ubicación inválidas o ausentes',
                    updated_at = now()
                WHERE id = v_msg.id;
                CONTINUE;
            END IF;
        END IF;

        -- Pausa aleatoria para naturalidad
        IF v_enviados > 0 THEN
            PERFORM pg_sleep(3.0 + (random() * 4.0));
        END IF;

        UPDATE public.cola_mensajes_salientes
        SET estado = 'procesando', intentos = intentos + 1, updated_at = now()
        WHERE id = v_msg.id;

        v_mirror_texto := v_msg.mensaje;
        v_mirror_tipo  := 'texto';

        BEGIN
            IF v_msg.media_type = 'location' THEN
                SELECT * INTO v_http_res FROM extensions.http((
                    'POST',
                    'https://evo.koratflow.agency/message/sendLocation/' || v_msg.instance_name,
                    ARRAY[
                        extensions.http_header('apikey',       v_msg.api_key),
                        extensions.http_header('Content-Type', 'application/json')
                    ],
                    'application/json',
                    jsonb_build_object(
                        'number',    v_msg.telefono,
                        'name',      COALESCE(NULLIF(TRIM(v_msg.metadata->'location'->>'name'), ''), COALESCE(v_msg.metadata->>'negocio', 'Ubicación')),
                        'address',   COALESCE(TRIM(v_msg.metadata->'location'->>'address'), ''),
                        'latitude',  v_loc_lat_raw::numeric,
                        'longitude', v_loc_lng_raw::numeric
                    )::text
                )::extensions.http_request);

            ELSIF v_msg.media_type = 'poll'
                  AND jsonb_typeof(v_msg.metadata->'poll'->'values') = 'array'
                  AND jsonb_array_length(v_msg.metadata->'poll'->'values') >= 2 THEN
                v_poll_vals  := v_msg.metadata->'poll'->'values';
                v_poll_count := CASE
                    WHEN TRIM(COALESCE(v_msg.metadata->'poll'->>'selectableCount', '')) ~ '^[0-9]+$'
                    THEN GREATEST(1, (TRIM(v_msg.metadata->'poll'->>'selectableCount'))::integer)
                    ELSE 1
                END;

                SELECT * INTO v_http_res FROM extensions.http((
                    'POST',
                    'https://evo.koratflow.agency/message/sendPoll/' || v_msg.instance_name,
                    ARRAY[
                        extensions.http_header('apikey',       v_msg.api_key),
                        extensions.http_header('Content-Type', 'application/json')
                    ],
                    'application/json',
                    jsonb_build_object(
                        'number',          v_msg.telefono,
                        'name',            v_msg.mensaje,
                        'selectableCount', v_poll_count,
                        'values',          v_poll_vals
                    )::text
                )::extensions.http_request);

            ELSIF v_msg.media_url IS NOT NULL AND v_msg.media_url <> '' THEN
                v_mirror_tipo := 'media';
                SELECT * INTO v_http_res FROM extensions.http((
                    'POST',
                    'https://evo.koratflow.agency/message/sendMedia/' || v_msg.instance_name,
                    ARRAY[
                        extensions.http_header('apikey',       v_msg.api_key),
                        extensions.http_header('Content-Type', 'application/json')
                    ],
                    'application/json',
                    jsonb_build_object(
                        'number',    v_msg.telefono,
                        'mediatype', COALESCE(v_msg.media_type, 'image'),
                        'mimetype',  'image/jpeg',
                        'caption',   v_msg.mensaje,
                        'media',     v_msg.media_url
                    )::text
                )::extensions.http_request);
            ELSE
                -- Fallback automático si media_type='poll' tuviera metadata incompleta
                SELECT * INTO v_http_res FROM extensions.http((
                    'POST',
                    'https://evo.koratflow.agency/message/sendText/' || v_msg.instance_name,
                    ARRAY[
                        extensions.http_header('apikey',       v_msg.api_key),
                        extensions.http_header('Content-Type', 'application/json')
                    ],
                    'application/json',
                    jsonb_build_object(
                        'number',      v_msg.telefono,
                        'text',        v_msg.mensaje,
                        'linkPreview', false,
                        'options',     jsonb_build_object(
                            'delay',       v_msg.delay_ms,
                            'presence',    'composing',
                            'linkPreview', false
                        )
                    )::text
                )::extensions.http_request);
            END IF;

            v_http_status := v_http_res.status;

            IF v_http_status BETWEEN 200 AND 299 THEN
                UPDATE public.cola_mensajes_salientes
                SET estado = 'enviado',
                    enviado_at = now(),
                    error_mensaje = NULL,
                    updated_at = now()
                WHERE id = v_msg.id;

                -- Insertar en mensajes solo si no existe ya como espejo
                IF NOT EXISTS (
                    SELECT 1 FROM public.mensajes m_dup
                    WHERE m_dup.cliente_id = v_msg.cliente_id
                      AND m_dup.business_id = v_msg.business_id
                      AND m_dup.direccion = 'saliente'
                      AND ABS(EXTRACT(EPOCH FROM (m_dup.created_at - v_msg.created_at))) < 15
                      AND LEFT(m_dup.contenido, 40) = LEFT(v_mirror_texto, 40)
                ) THEN
                    INSERT INTO public.mensajes (
                        business_id, cliente_id, contenido, tipo, direccion,
                        estado, campana_origen, created_at, updated_at
                    ) VALUES (
                        v_msg.business_id,
                        v_msg.cliente_id,
                        v_mirror_texto,
                        v_mirror_tipo,
                        'saliente',
                        'enviado',
                        v_msg.flujo,
                        now(),
                        now()
                    );
                END IF;

                -- El pin de mapa complementa la confirmación; no inflar contador semanal
                IF v_msg.flujo <> 'confirmacion_ubicacion' THEN
                    UPDATE public."Clientes"
                    SET ultimo_mensaje_enviado = now(),
                        tipo_ultimo_mensaje = v_msg.flujo,
                        mensajes_semana = COALESCE(mensajes_semana, 0) + 1
                    WHERE id = v_msg.cliente_id;
                END IF;

                IF v_msg.flujo IN (
                    'campana_masiva', 'rescate_45d', 'rescate_75d',
                    'rescate_120d', 'fidelizacion_encuesta'
                ) THEN
                    UPDATE public."Clientes"
                    SET ultimo_mensaje_marketing = now()
                    WHERE id = v_msg.cliente_id;
                END IF;

                v_enviados := v_enviados + 1;

            ELSIF v_http_status BETWEEN 400 AND 499 THEN
                IF v_http_status IN (401, 403, 404) THEN
                    v_consecutive_errors := v_consecutive_errors + 1;
                END IF;

                UPDATE public.cola_mensajes_salientes
                SET estado = 'fallido',
                    error_mensaje = 'HTTP ' || v_http_status || ' (cliente): ' || COALESCE(LEFT(v_http_res.content, 200), 'sin detalle'),
                    updated_at = now()
                WHERE id = v_msg.id;
                v_fallidos := v_fallidos + 1;

            ELSE
                v_consecutive_errors := v_consecutive_errors + 1;
                v_backoff_mins := LEAST(60, (2 ^ (v_msg.intentos - 1))::integer);

                IF (v_msg.intentos + 1) > v_msg.max_intentos THEN
                    UPDATE public.cola_mensajes_salientes
                    SET estado = 'fallido',
                        error_mensaje = 'Agotados ' || v_msg.max_intentos || ' intentos. Ultimo HTTP: ' || v_http_status,
                        updated_at = now()
                    WHERE id = v_msg.id;
                    v_fallidos := v_fallidos + 1;
                ELSE
                    UPDATE public.cola_mensajes_salientes
                    SET estado = 'pendiente',
                        proximo_intento_at = now() + (v_backoff_mins || ' minutes')::interval,
                        error_mensaje = 'HTTP ' || v_http_status || ' - reintento en ' || v_backoff_mins || 'min',
                        updated_at = now()
                    WHERE id = v_msg.id;
                    v_reintentados := v_reintentados + 1;
                END IF;
            END IF;

        EXCEPTION WHEN OTHERS THEN
            v_consecutive_errors := v_consecutive_errors + 1;
            v_error_detalle := LEFT(SQLERRM, 300);
            v_backoff_mins  := LEAST(60, (2 ^ (v_msg.intentos - 1))::integer);

            IF (v_msg.intentos + 1) > v_msg.max_intentos THEN
                UPDATE public.cola_mensajes_salientes
                SET estado = 'fallido',
                    error_mensaje = 'Exception: ' || v_error_detalle,
                    updated_at = now()
                WHERE id = v_msg.id;
                v_fallidos := v_fallidos + 1;
            ELSE
                UPDATE public.cola_mensajes_salientes
                SET estado = 'pendiente',
                    proximo_intento_at = now() + (v_backoff_mins || ' minutes')::interval,
                    error_mensaje = 'Exception: ' || v_error_detalle,
                    updated_at = now()
                WHERE id = v_msg.id;
                v_reintentados := v_reintentados + 1;
            END IF;
        END;
    END LOOP;

    IF v_circuit_broken THEN
        INSERT INTO public.errores_bot (
            workflow_name, nodo_fallido, mensaje_error, mensaje_usuario
        ) VALUES (
            'despachar_cola_mensajes',
            'Circuit Breaker Activado',
            'Se detuvo el despacho del lote preventivamente tras fallos consecutivos de Evolution API.',
            'Lote pausado para proteger números e instancias.'
        );
    END IF;

    RETURN jsonb_build_object(
        'success',        true,
        'enviados',       v_enviados,
        'fallidos',       v_fallidos,
        'reintentados',   v_reintentados,
        'circuit_broken', v_circuit_broken,
        'timestamp',      now()
    );
END;
$function$;


-- ────────────────────────────────────────────────────────────────────────────
-- 2. public.encolar_confirmaciones_cita()
--    Añade sendLocation SOLO para clientas nuevas (1.ª visita) cuando
--    bot_config.confirmacion_cita.enviar_ubicacion_nativa = true y lat/lng válidos.
-- ────────────────────────────────────────────────────────────────────────────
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
    v_enviar_loc      boolean;
    v_lat_raw         text;
    v_lng_raw         text;
    v_dir_mapa        text;
    v_loc_valida      boolean;
    v_es_nueva        boolean;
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
            n.ubicacion,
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
        v_enviar_loc  := COALESCE((v_cfg->>'enviar_ubicacion_nativa')::boolean, false);
        v_lat_raw     := TRIM(COALESCE(v_cfg->>'latitud', ''));
        v_lng_raw     := TRIM(COALESCE(v_cfg->>'longitud', ''));
        v_dir_mapa    := COALESCE(NULLIF(TRIM(COALESCE(v_cfg->>'direccion_mapa', '')), ''), COALESCE(TRIM(v_negocio.ubicacion), ''));
        v_loc_valida  := v_enviar_loc
                         AND (v_lat_raw ~ '^-?[0-9]+(\.[0-9]+)?$')
                         AND (v_lng_raw ~ '^-?[0-9]+(\.[0-9]+)?$');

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

                -- Pin de ubicación nativo SOLO para clientas nuevas (1.ª visita)
                IF v_loc_valida THEN
                    BEGIN
                        SELECT NOT EXISTS (
                            SELECT 1
                            FROM public."Citas" c_prev
                            WHERE c_prev.business_id = v_negocio.id
                              AND c_prev.cliente_id  = v_cita.cliente_id
                              AND LOWER(c_prev.estado) NOT IN ('cancelada', 'cancelado', 'no_show', 'no asistio', 'no asistió')
                              AND (
                                  LOWER(c_prev.estado) = 'completada'
                                  OR (c_prev.fecha AT TIME ZONE v_tz)::date < v_dia_local
                              )
                        ) INTO v_es_nueva;

                        IF v_es_nueva AND NOT EXISTS (
                            SELECT 1 FROM public.cola_mensajes_salientes q_loc
                            WHERE q_loc.business_id = v_negocio.id
                              AND q_loc.cliente_id  = v_cita.cliente_id
                              AND q_loc.flujo       = 'confirmacion_ubicacion'
                              AND q_loc.estado IN ('pendiente','procesando','enviado')
                        ) THEN
                            INSERT INTO public.cola_mensajes_salientes (
                                business_id, cliente_id, cita_id, telefono,
                                flujo, mensaje, media_type, delay_ms,
                                instance_name, api_key,
                                estado, proximo_intento_at,
                                metadata
                            ) VALUES (
                                v_negocio.id, v_cita.cliente_id, v_cita_anchor_id, v_tel_limpio,
                                'confirmacion_ubicacion',
                                '📍 Pin de ubicación: ' || v_negocio.nombre || CASE WHEN v_dir_mapa <> '' THEN ' — ' || v_dir_mapa ELSE '' END,
                                'location', 0,
                                v_negocio.instance_name, v_negocio.api_key,
                                'pendiente', now() + interval '5 seconds',
                                jsonb_build_object(
                                    'negocio', v_negocio.nombre,
                                    'location', jsonb_build_object(
                                        'name',      v_negocio.nombre,
                                        'address',   v_dir_mapa,
                                        'latitude',  v_lat_raw::numeric,
                                        'longitude', v_lng_raw::numeric
                                    )
                                )
                            );
                        END IF;
                    EXCEPTION WHEN OTHERS THEN
                        RAISE WARNING 'encolar_confirmaciones_cita location - cita %: %', v_cita.cita_id, SQLERRM;
                    END;
                END IF;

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
-- 3. public.encolar_recordatorios()
--    Añade sendPoll opcional en recordatorio_24h (opt-in vía
--    bot_config.recordatorios.usar_encuesta_24h = true).
--    recordatorio_3h permanece 100% solo texto corto.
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
    v_usar_poll_24h   boolean;
    v_media_type_24h  text;
    v_resumen_corto   text;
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
        SELECT n.id, n.nombre, ie.instance_name, ie.api_key, n.timezone, n.recursos_saas, n.bot_config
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
        v_usar_poll_24h := COALESCE((v_negocio.bot_config->'recordatorios'->>'usar_encuesta_24h')::boolean, false);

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
                    STRING_AGG(
                        public.formatear_hora_humana(sub.fecha, v_tz) || ' ' || sub.servicio_limpio,
                        ', ' ORDER BY sub.fecha ASC, sub.id ASC
                    ),
                    COALESCE(jsonb_agg(sub.id ORDER BY sub.fecha ASC, sub.id ASC), '[]'::jsonb)
                INTO
                    v_cant_citas,
                    v_cita_anchor_id,
                    v_fecha_primera,
                    v_fecha_ultima,
                    v_bloque_citas,
                    v_resumen_corto,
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

                v_nombre_limpio  := public.extraer_primer_nombre(v_cita.cliente_nombre_raw);
                v_media_type_24h := NULL;

                IF v_cant_citas > 1 THEN
                    v_fecha_humana := public.formatear_fecha_humana(v_fecha_primera, v_tz);
                    v_hora_primera := public.formatear_hora_humana(v_fecha_primera, v_tz);
                    v_preposicion_hr := CASE
                        WHEN v_fecha_primera = v_fecha_ultima THEN
                            CASE WHEN v_hora_primera ~ '^1([^0-9]|$)' THEN 'a la ' ELSE 'a las ' END
                        ELSE
                            CASE WHEN v_hora_primera ~ '^1([^0-9]|$)' THEN 'desde la ' ELSE 'desde las ' END
                    END;

                    IF v_usar_poll_24h THEN
                        v_media_type_24h := 'poll';
                        v_mensaje_texto := LEFT(
                            'Hola ' || v_nombre_limpio || ' 💖 ¿Confirmas tus citas de ' || v_fecha_humana
                            || ' en ' || v_negocio.nombre || '? (' || v_resumen_corto || ')',
                            240
                        );
                    ELSE
                        v_mensaje_texto := '¡Hola ' || v_nombre_limpio || '! 💖 Te recordamos tus citas para '
                            || v_fecha_humana || ' en *' || v_negocio.nombre || '*:'
                            || E'\n\n' || v_bloque_citas || E'\n\n'
                            || '¿Nos confirmas tu asistencia ' || v_preposicion_hr || v_hora_primera || '? 🗓️✨';
                    END IF;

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

                    IF v_usar_poll_24h THEN
                        v_media_type_24h := 'poll';
                        v_mensaje_texto := LEFT(
                            'Hola ' || v_nombre_limpio || ' 💖 ¿Confirmas tu cita de ' || v_fecha_humana
                            || ' a las ' || v_hora_humana || ' para ' || COALESCE(NULLIF(TRIM(v_cita.servicio), ''), 'tu servicio')
                            || ' en ' || v_negocio.nombre || '?',
                            240
                        );
                    ELSE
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
                    END IF;

                    v_metadata := jsonb_build_object(
                        'servicio',     v_cita.servicio,
                        'fecha',        v_cita.fecha,
                        'fecha_humana', v_fecha_humana,
                        'hora_humana',  v_hora_humana,
                        'negocio',      v_negocio.nombre
                    );
                END IF;

                IF v_media_type_24h = 'poll' THEN
                    v_metadata := v_metadata || jsonb_build_object(
                        'poll', jsonb_build_object(
                            'selectableCount', 1,
                            'values', jsonb_build_array(
                                '✅ Sí, confirmo mi asistencia',
                                '📅 Necesito reagendar'
                            )
                        )
                    );
                END IF;

                v_delay_ms := (public.calcular_delay_escritura_humana(v_mensaje_texto) * 1000)::integer;

                INSERT INTO public.cola_mensajes_salientes (
                    business_id, cliente_id, cita_id, telefono,
                    flujo, mensaje, media_type, delay_ms,
                    instance_name, api_key,
                    estado, proximo_intento_at,
                    metadata
                ) VALUES (
                    v_negocio.id, v_cita.cliente_id, v_cita_anchor_id, v_tel_limpio,
                    v_flujo_key, v_mensaje_texto, v_media_type_24h, v_delay_ms,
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
        -- 2. RECORDATORIOS 3H ANTES (SIEMPRE SOLO TEXTO)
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
