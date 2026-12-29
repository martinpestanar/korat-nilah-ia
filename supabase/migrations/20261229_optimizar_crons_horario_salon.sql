-- ============================================================================
-- Migración quirúrgica Fase 3:
--   Optimización de horarios pg_cron (7:00 AM – 9:59 PM Lima / 12-23,0-2 UTC)
--   + registro de encolar_confirmaciones_cita cada 3 min en esa misma ventana.
-- Fecha: 2026-12-29
-- Nota: reset-weekly-msg-counters, nilah-smart-signals-daily y
--       cron_cumpleanos_diario permanecen sin cambios.
-- ============================================================================

-- 1. Ajustar los 4 crons 24/7 existentes a 7:00 AM – 9:59 PM Lima (UTC-5)
SELECT cron.alter_job(
    job_id   := jobid,
    schedule := '* 12-23,0-2 * * *'
)
FROM cron.job
WHERE jobname IN ('despachar-campanas-programadas', 'despachar-cola-outbox');

SELECT cron.alter_job(
    job_id   := jobid,
    schedule := '*/15 12-23,0-2 * * *'
)
FROM cron.job
WHERE jobname IN ('encolar_calificacion_post_cita', 'procesar_encuestas_omitidas');

-- 2. Registrar nuevo cron de confirmaciones (idempotente: solo si no existe)
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM cron.job WHERE jobname = 'encolar_confirmaciones_cita'
    ) THEN
        PERFORM cron.schedule(
            'encolar_confirmaciones_cita',
            '*/3 12-23,0-2 * * *',
            'SELECT public.encolar_confirmaciones_cita();'
        );
    ELSE
        PERFORM cron.alter_job(
            job_id   := (SELECT jobid FROM cron.job WHERE jobname = 'encolar_confirmaciones_cita' LIMIT 1),
            schedule := '*/3 12-23,0-2 * * *',
            command  := 'SELECT public.encolar_confirmaciones_cita();',
            active   := true
        );
    END IF;
END;
$$;
