-- ============================================================================
-- Migración quirúrgica: Corregir 3 citas pasadas con hora_fin desfasada y
-- blindar public.actualizar_estado_cita_y_puntos() para que nunca vuelva a pasar.
-- Fecha: 2026-12-30
-- Alcance:
--   1. UPDATE quirúrgico solo de hora_fin en citas 1856, 1857, 1974.
--      No toca estado, precio, sellos ni colas de mensajería.
--   2. Blindaje de 3 líneas en actualizar_estado_cita_y_puntos() cuando
--      hora_fin excede fecha + duracion_min + 120 min.
-- ============================================================================

-- 1. Corregir las 3 citas pasadas detectadas por verify_agenda_health.cjs
UPDATE public."Citas"
SET hora_fin = fecha + (COALESCE(duracion_min, 60) || ' minutes')::interval
WHERE id IN (1856, 1857, 1974)
  AND LOWER(estado) = 'completada'
  AND fecha IS NOT NULL;

-- 2. Blindar actualizar_estado_cita_y_puntos() contra cierres tardíos / CURRENT_TIMESTAMP
CREATE OR REPLACE FUNCTION public.actualizar_estado_cita_y_puntos(
    p_cita_id bigint,
    p_estado text,
    p_business_id uuid,
    p_hora_fin timestamp with time zone DEFAULT NULL::timestamp with time zone
)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
AS $function$
DECLARE
    v_cita RECORD;
    v_cliente RECORD;
    v_config RECORD;
    v_puntos_base INT := 10;
    v_estado_anterior TEXT;
    v_score_actual INT;
    v_nuevo_score INT;
    v_puntos_actuales INT;
    v_nuevos_puntos INT;
    v_monto_gasto NUMERIC := 0;
    v_hora_fin_real TIMESTAMPTZ;
    v_horas_anticipacion NUMERIC;
    v_pts_cambio_fiabilidad INT := 0;
    v_modo_fidelizacion text;
    v_sello_res json;
BEGIN
    SELECT * INTO v_cita
    FROM "Citas"
    WHERE id = p_cita_id AND business_id = p_business_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RETURN json_build_object('success', false, 'error', 'NOT_FOUND', 'message', 'Cita no encontrada.');
    END IF;

    v_estado_anterior := v_cita.estado;
    v_monto_gasto := COALESCE(v_cita.precio, 0);

    IF p_estado = 'Completada' THEN
        v_hora_fin_real := COALESCE(
            p_hora_fin,
            v_cita.hora_fin,
            CASE
                WHEN v_cita.fecha IS NOT NULL THEN v_cita.fecha + (COALESCE(v_cita.duracion_min, 60) || ' minutes')::interval
                ELSE CURRENT_TIMESTAMP
            END
        );
        -- Blindaje anti-desfase: evita guardar hora_fin inflada al cerrar citas pasadas tarde
        IF v_cita.fecha IS NOT NULL
           AND v_hora_fin_real > (v_cita.fecha + ((COALESCE(v_cita.duracion_min, 60) + 120) || ' minutes')::interval) THEN
            v_hora_fin_real := v_cita.fecha + (COALESCE(v_cita.duracion_min, 60) || ' minutes')::interval;
        END IF;
    ELSE
        v_hora_fin_real := v_cita.hora_fin;
    END IF;

    IF v_estado_anterior = p_estado AND p_hora_fin IS NULL THEN
        RETURN json_build_object('success', true, 'id', p_cita_id, 'estado', p_estado, 'message', 'El estado ya es el actual.');
    END IF;

    SELECT
        pts_ganados_completada,
        pts_perdidos_noshow,
        pts_perdidos_cancelada_24h,
        pts_perdidos_cancelada_2h,
        pts_perdidos_cancelada_critica,
        COALESCE(modo_fidelizacion::text, 'puntos') as modo_fid
    INTO v_config
    FROM public.negocios
    WHERE id = p_business_id;

    v_modo_fidelizacion := COALESCE(v_config.modo_fid, 'puntos');

    IF v_config.pts_ganados_completada IS NULL THEN
        v_config.pts_ganados_completada  := 10;
        v_config.pts_perdidos_noshow     := -55;
        v_config.pts_perdidos_cancelada_24h  := -3;
        v_config.pts_perdidos_cancelada_2h   := -10;
        v_config.pts_perdidos_cancelada_critica := -20;
    END IF;

    IF v_cita.cliente_id IS NOT NULL THEN
        SELECT * INTO v_cliente
        FROM "Clientes"
        WHERE id = v_cita.cliente_id AND business_id = p_business_id
        FOR UPDATE;

        IF FOUND THEN
            v_score_actual    := COALESCE(v_cliente.fiabilidad_score, 100);
            v_nuevo_score     := v_score_actual;
            v_puntos_actuales := COALESCE(v_cliente.puntos_acumulados, 0);
            v_nuevos_puntos   := v_puntos_actuales;

            IF p_estado = 'No-Show' THEN
                v_pts_cambio_fiabilidad := v_config.pts_perdidos_noshow;
                IF v_pts_cambio_fiabilidad > 0 THEN v_pts_cambio_fiabilidad := -v_pts_cambio_fiabilidad; END IF;
                v_nuevo_score := GREATEST(0, LEAST(100, v_score_actual + v_pts_cambio_fiabilidad));

            ELSIF p_estado = 'Cancelada' THEN
                IF v_cita.fecha IS NOT NULL THEN
                    v_horas_anticipacion := EXTRACT(EPOCH FROM (v_cita.fecha - CURRENT_TIMESTAMP)) / 3600.0;
                ELSE
                    v_horas_anticipacion := 0;
                END IF;

                IF v_horas_anticipacion > 24 THEN
                    v_pts_cambio_fiabilidad := v_config.pts_perdidos_cancelada_24h;
                ELSIF v_horas_anticipacion > 2 THEN
                    v_pts_cambio_fiabilidad := v_config.pts_perdidos_cancelada_2h;
                ELSE
                    v_pts_cambio_fiabilidad := v_config.pts_perdidos_cancelada_critica;
                END IF;

                IF v_pts_cambio_fiabilidad > 0 THEN v_pts_cambio_fiabilidad := -v_pts_cambio_fiabilidad; END IF;
                v_nuevo_score := GREATEST(0, LEAST(100, v_score_actual + v_pts_cambio_fiabilidad));

            ELSIF p_estado = 'Completada' THEN
                v_pts_cambio_fiabilidad := v_config.pts_ganados_completada;
                IF v_pts_cambio_fiabilidad < 0 THEN v_pts_cambio_fiabilidad := ABS(v_pts_cambio_fiabilidad); END IF;
                v_nuevo_score   := LEAST(100, v_score_actual + v_pts_cambio_fiabilidad);
                IF v_modo_fidelizacion IN ('puntos', 'ambos') THEN
                    v_nuevos_puntos := v_puntos_actuales + v_puntos_base;
                END IF;

            ELSIF p_estado IN ('Pendiente', 'Confirmada') THEN
                SELECT -COALESCE(puntos_cambio, 0) INTO v_pts_cambio_fiabilidad
                FROM historial_fiabilidad
                WHERE cita_id = p_cita_id
                ORDER BY id DESC
                LIMIT 1;

                IF v_pts_cambio_fiabilidad IS NULL THEN
                    v_pts_cambio_fiabilidad := CASE v_estado_anterior
                        WHEN 'No-Show'   THEN 55
                        WHEN 'Cancelada' THEN 10
                        WHEN 'Completada' THEN -10
                        ELSE 0
                    END;
                END IF;

                v_nuevo_score := GREATEST(0, LEAST(100, v_score_actual + v_pts_cambio_fiabilidad));
                IF v_estado_anterior = 'Completada' AND v_modo_fidelizacion IN ('puntos', 'ambos') THEN
                    v_nuevos_puntos := GREATEST(0, v_puntos_actuales - v_puntos_base);
                END IF;
            END IF;

            UPDATE "Clientes"
            SET
                fiabilidad_score  = v_nuevo_score,
                puntos_acumulados = v_nuevos_puntos,
                total_visitas = CASE
                    WHEN p_estado = 'Completada' AND v_estado_anterior != 'Completada' THEN COALESCE(total_visitas, 0) + 1
                    WHEN v_estado_anterior = 'Completada' AND p_estado != 'Completada' THEN GREATEST(0, COALESCE(total_visitas, 1) - 1)
                    ELSE total_visitas
                END,
                ultima_visita = CASE
                    WHEN p_estado = 'Completada' THEN COALESCE(v_hora_fin_real, CURRENT_TIMESTAMP)
                    ELSE ultima_visita
                END
            WHERE id = v_cita.cliente_id AND business_id = p_business_id;

            IF v_pts_cambio_fiabilidad != 0 OR v_score_actual != v_nuevo_score THEN
                INSERT INTO historial_fiabilidad (
                    cliente_id, cita_id, evento,
                    puntos_cambio, puntos_antes, puntos_despues, created_at
                )
                VALUES (
                    v_cita.cliente_id, p_cita_id, p_estado,
                    v_pts_cambio_fiabilidad, v_score_actual, v_nuevo_score, CURRENT_TIMESTAMP
                );
            END IF;
        END IF;
    END IF;

    UPDATE "Citas"
    SET
        estado = p_estado,
        hora_fin = CASE
            WHEN p_estado = 'Completada' THEN v_hora_fin_real
            WHEN p_estado IN ('Pendiente', 'Confirmada') AND v_estado_anterior = 'Completada' THEN NULL
            ELSE hora_fin
        END,
        updated_at = CURRENT_TIMESTAMP
    WHERE id = p_cita_id AND business_id = p_business_id;

    IF p_estado = 'Completada' AND v_estado_anterior != 'Completada' AND v_modo_fidelizacion IN ('sellos', 'ambos') THEN
        BEGIN
            v_sello_res := public.fn_registrar_sello_visita(p_cita_id, p_business_id);
        EXCEPTION WHEN OTHERS THEN
            RAISE NOTICE 'Aviso en fn_registrar_sello_visita: %', SQLERRM;
        END;
    ELSIF v_estado_anterior = 'Completada' AND p_estado != 'Completada' AND v_modo_fidelizacion IN ('sellos', 'ambos') THEN
        BEGIN
            PERFORM public.fn_deshacer_sello_visita(p_cita_id, p_business_id);
        EXCEPTION WHEN OTHERS THEN
            RAISE NOTICE 'Aviso en fn_deshacer_sello_visita: %', SQLERRM;
        END;
    END IF;

    RETURN json_build_object(
        'success', true,
        'id', p_cita_id,
        'estado_anterior', v_estado_anterior,
        'nuevo_estado', p_estado,
        'hora_fin', v_hora_fin_real,
        'fiabilidad_score', v_nuevo_score,
        'puntos_acumulados', v_nuevos_puntos,
        'puntos_cambio', v_pts_cambio_fiabilidad,
        'sellos_resultado', v_sello_res,
        'message', 'Estado, fiabilidad y sellos actualizados exitosamente.'
    );
EXCEPTION WHEN OTHERS THEN
    RETURN json_build_object('success', false, 'error', SQLSTATE, 'message', 'Error: ' || SQLERRM);
END;
$function$;
