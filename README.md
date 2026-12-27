# 💜 Nilah IA — SaaS de Automatización Comercial y Retención para Salones de Belleza

![Nilah IA Banner](./assets/docs/nilah_banner.png)

[![Status](https://img.shields.io/badge/Status-Active%20Development-brightgreen)]()
[![Stack](https://img.shields.io/badge/Stack-React%2019%20%7C%20TypeScript%20%7C%20Supabase%20%7C%20n8n-blue)]()
[![AI](https://img.shields.io/badge/AI-OpenAI%20GPT--4o%20%7C%20WhatsApp%20API-purple)]()

**Nilah IA** es una plataforma SaaS vertical diseñada para ayudar a salones de belleza y centros estéticos a recuperar ingresos perdidos en su base de contactos de WhatsApp, reduciendo ausencias (*no-shows*) y automatizando la reactivación de clientes.

---

## 🎯 Problema de Negocio

Los negocios de estética dependen de la recurrencia y sufren fugas operativas constantes:
- **No-shows (citas fantasma):** espacios bloqueados sin confirmación ni adelanto.
- **Clientes inactivos:** personas que ya compraron pero no vuelven por falta de seguimiento.
- **Agenda desbalanceada:** baja ocupación en días valle (martes y miércoles).
- **Latencia de respuesta:** consultas por WhatsApp que se enfrían cuando nadie responde rápido.

---

## 🚀 Módulos y Capacidades Clave

- **Rescate Automático de Clientes:** detección de inactividad por ventanas de días (35 / 60 / 90 días) para activar seguimiento personalizado por WhatsApp.
- **Protocolo de Depósitos:** flujo orientado a confirmar reservas mediante pago anticipado antes de bloquear agenda.
- **Cotizador Visual Asistido por IA:** análisis de imágenes enviadas por el cliente para orientar estimaciones previas de servicios (coloración, mechas, etc.).
- **Loyalty Engine:** programa de fidelización vinculado al número telefónico del cliente, sin necesidad de instalar apps adicionales.
- **Dashboard Analítico:** seguimiento visual de ingresos, comportamiento de clientes y métricas de recurrencia.

---

## 🏗️ Arquitectura Técnica

```text
WhatsApp (Evolution API) ──▶ n8n (Orquestación & Webhooks) ──▶ OpenAI (Análisis & Profiling)
                                        │
                                        ▼
                            Supabase (PostgreSQL + RLS + Edge Functions)
                                        │
                                        ▼
                         Frontend Web (React 19 + TypeScript + Vite)
```

### Frontend
- **React 19 + TypeScript + Vite** para una interfaz rápida y tipada.
- **Tailwind CSS 4 + Framer Motion** para diseño responsivo y micro-interacciones.
- **Recharts** para visualización de métricas de negocio y LTV.

### Backend & Datos
- **Supabase (PostgreSQL)** con políticas de seguridad a nivel de fila (**RLS**) y **Edge Functions** para lógica del lado del servidor.

### Orquestación & IA
- **n8n** como motor central de automatización conectando mensajería, base de datos y modelos LLM.
- **Evolution API** para integración con WhatsApp.
- **OpenAI (GPT-4o)** para resumen de conversaciones, extracción de preferencias y segmentación.

---

## 🔄 Flujo Destacado: Sincronización Inteligente de Chats

1. **Ingesta:** n8n procesa el historial reciente de conversaciones de WhatsApp.
2. **Enriquecimiento IA:** GPT-4o detecta servicios recurrentes, preferencias de horario y señales de intención.
3. **Profiling 360°:** los atributos estructurados se almacenan en Supabase para habilitar campañas segmentadas de reactivación.

---

## 📦 Ejecución Local

1. **Clonar el repositorio:**
   ```bash
   git clone https://github.com/martinpestanar/korat-nilah-ia.git
   cd korat-nilah-ia
   ```

2. **Instalar dependencias:**
   ```bash
   npm install
   ```

3. **Configurar variables de entorno (`.env`):**
   ```env
   VITE_SUPABASE_URL=tu_supabase_url
   VITE_SUPABASE_ANON_KEY=tu_supabase_anon_key
   VITE_API_URL=tu_webhook_n8n
   ```

4. **Iniciar entorno de desarrollo:**
   ```bash
   npm run dev
   ```

---

## 👤 Autor

**Martín Pestana** — *CRM, MarTech & AI Automation Specialist*  
[LinkedIn](https://www.linkedin.com/in/martinpestanar) · [GitHub](https://github.com/martinpestanar) · [Email](mailto:martinenrique.pe@gmail.com)
