-- ============================================================================
-- Migración quirúrgica: Incluir día y mes en formatear_fecha_humana()
-- Fecha: 2026-12-29
-- Motivo: Evitar confusión en confirmaciones y recordatorios que decían solo
--         "este jueves" o "el martes" sin la fecha exacta del calendario.
-- Ejemplos:
--   diff = 0  -> 'hoy'
--   diff = 1  -> 'mañana miércoles 30 de diciembre'
--   diff = 2  -> 'este jueves 31 de diciembre'
--   diff >= 3 -> 'el sábado 2 de enero'
-- ============================================================================

CREATE OR REPLACE FUNCTION public.formatear_fecha_humana(p_fecha timestamp with time zone, p_timezone text DEFAULT 'America/Lima'::text)
 RETURNS text
 LANGUAGE plpgsql
 IMMUTABLE
AS $function$
DECLARE
    v_tz          text := COALESCE(NULLIF(TRIM(p_timezone), ''), 'America/Lima');
    v_fecha_local timestamp;
    v_hoy_local   date;
    v_dia_cita    date;
    v_diff        integer;
    v_dow         integer;
    v_dia_num     integer;
    v_mes_num     integer;
    v_dia_nombre  text;
    v_mes_nombre  text;
    v_fecha_corta text;
BEGIN
    IF p_fecha IS NULL THEN
        RETURN '';
    END IF;

    v_fecha_local := p_fecha AT TIME ZONE v_tz;
    v_hoy_local   := (NOW() AT TIME ZONE v_tz)::date;
    v_dia_cita    := v_fecha_local::date;
    v_diff        := v_dia_cita - v_hoy_local;
    v_dow         := EXTRACT(DOW FROM v_fecha_local)::integer;
    v_dia_num     := EXTRACT(DAY FROM v_fecha_local)::integer;
    v_mes_num     := EXTRACT(MONTH FROM v_fecha_local)::integer;

    v_dia_nombre := CASE v_dow
        WHEN 0 THEN 'domingo'
        WHEN 1 THEN 'lunes'
        WHEN 2 THEN 'martes'
        WHEN 3 THEN 'miércoles'
        WHEN 4 THEN 'jueves'
        WHEN 5 THEN 'viernes'
        WHEN 6 THEN 'sábado'
    END;

    v_mes_nombre := CASE v_mes_num
        WHEN 1  THEN 'enero'
        WHEN 2  THEN 'febrero'
        WHEN 3  THEN 'marzo'
        WHEN 4  THEN 'abril'
        WHEN 5  THEN 'mayo'
        WHEN 6  THEN 'junio'
        WHEN 7  THEN 'julio'
        WHEN 8  THEN 'agosto'
        WHEN 9  THEN 'septiembre'
        WHEN 10 THEN 'octubre'
        WHEN 11 THEN 'noviembre'
        WHEN 12 THEN 'diciembre'
    END;

    v_fecha_corta := v_dia_num::text || ' de ' || v_mes_nombre;

    IF v_diff = 0 THEN
        RETURN 'hoy';
    ELSIF v_diff = 1 THEN
        RETURN 'mañana ' || v_dia_nombre || ' ' || v_fecha_corta;
    ELSIF v_diff = 2 THEN
        RETURN 'este ' || v_dia_nombre || ' ' || v_fecha_corta;
    ELSE
        RETURN 'el ' || v_dia_nombre || ' ' || v_fecha_corta;
    END IF;
END;
$function$;
