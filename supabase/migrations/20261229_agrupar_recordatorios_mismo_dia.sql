-- ============================================================================
-- Migración quirúrgica: Agrupación de recordatorios 24h y 3h por visita/día
-- Fecha: 2026-12-29
-- Motivo: Evitar mensajes aislados o duplicados cuando una clienta tiene
--         2 o más citas el mismo día (ej: 12:30pm + 2pm registradas con poco
--         margen, o combos de varios servicios consecutivos/simultáneos).
-- Alcance: ÚNICA función modificada -> public.encolar_recordatorios()
--          Cero cambios en tablas, triggers, despachar_cola_mensajes() ni UI.
-- Compatibilidad: Misma firma, mismos atributos, mismo JSON de retorno.
--                 Para citas individuales (1 cita), comportamiento 100% idéntico.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.encolar_recordatorios()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET statement_timeout TO '30s'
AS $function$
/*
  RESPONSABILIDAD ÚNICA: Detectar qué citas necesitan recordatorio y encolarlas en
  cola_mensajes_salientes. NO hace llamadas HTTP. Ejecución < 50ms.

  El despacho real (llamada a Evolution API) lo hace despachar_cola_mensajes(),
  llamada por un nodo separado en n8n con manejo propio de rate-limiting y reintentos.

  MEJORAS 2026-12-29 (quirúrgicas):
  1. Agrupa citas futuras de la misma clienta en el mismo día (24h: todo el día;
     3h: misma visita, ventana ±4h) en un solo mensaje claro ordenado por hora.
  2. Impide enviar un recordatorio aislado de una 2.ª cita si ya existe un
     recordatorio activo/enviado (o flag legacy en Citas) para esa misma visita/día.
  3. Procesa candidatas con ORDER BY c.fecha ASC, c.id ASC.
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

        -- Respetar ventana de silencio nocturno (8:00 AM – 9:30 PM local)
        IF v_hora_actual < '08:00:00'::time OR v_hora_actual > '21:30:00'::time THEN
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
              -- AND (cl.bot_pausado IS NULL OR true) -- Desacoplado: recordatorios son transaccionales
              AND cl.telefono IS NOT NULL
            ORDER BY c.fecha ASC, c.id ASC
            LIMIT 15
        LOOP
            BEGIN
                -- Limpiar teléfono
                v_tel_limpio := REGEXP_REPLACE(COALESCE(v_cita.cliente_tel_raw,''), '[^0-9]','','g');
                IF LENGTH(v_tel_limpio) = 9 THEN v_tel_limpio := '51' || v_tel_limpio; END IF;
                IF LENGTH(v_tel_limpio) < 9 THEN CONTINUE; END IF;

                -- Evitar duplicados en la cola (idempotencia por cita)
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

                -- Protección: no duplicar recordatorio 24h si ya existe uno para esta
                -- misma clienta en el mismo día local (activo/enviado en cola o flag legacy)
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

                -- Detectar y agrupar TODAS las citas futuras activas del mismo día local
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
                    -- Comportamiento 100% original para citas individuales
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

                -- Encolar (sin hacer HTTP)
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
              -- AND (cl.bot_pausado IS NULL OR true) -- Desacoplado: recordatorios son transaccionales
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

                -- Protección: no enviar recordatorio 3h aislado si ya existe uno para
                -- esta misma visita (mismo día local, dentro de ±4h, en cola o flag legacy)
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

                -- Detectar y agrupar TODAS las citas futuras activas de la misma visita (±4h mismo día)
                -- Incluye citas más tempranas aún futuras (ej: 12:30pm cuando 2pm dispara el cron de 11:30am)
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
                    -- Comportamiento 100% original para citas individuales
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
