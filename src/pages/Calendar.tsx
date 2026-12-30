
import React, { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useSearchParams } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { Plus, Search, Filter, X, Calendar as CalendarIcon, DollarSign, CheckCircle, Ban, AlertCircle, AlertTriangle, Shield, ShieldAlert, ShieldCheck, ChevronRight, Eye, Clock, History, ListFilter, ThumbsUp, Bot, Loader2, RefreshCw, Phone, MessageCircle, CalendarClock, FileText, Pencil, Save, Grid3X3, List, User, Sparkles, Maximize, Minimize, Lock, Trash2, UserPlus, Crown, Flame, Users, Link2, Gift } from 'lucide-react';
import { supabase } from '../services/supabase';
import { useData } from '../context/DataContext';
import { useAuth } from '../context/AuthContext';
import { useDashboardData } from '../context/DashboardDataContext';
import { STATUS_COLORS, STATUS_LABELS } from '../constants';
import { Appointment, StaffEspecialidad, CategoriaCalendario } from '../types';
import { calculateReliabilityScore } from '../utils/metrics';
import { dashboard, crm, appointments as appointmentsApi, negocioInfo, diasCerrados, equipo, categoriasCalendario } from '../services/api';
import { getTimeInLima, formatDateTimeLima, getSalonPhoneCode } from '../utils/timezone';
// DayCarousel removed — replaced by compact DailyMetricsBar strip
import { StaffFilterTabs, MonthlyCalendarView, DailyMetricsBar, UnclosedAppointmentsBanner } from '../components/Calendar';
import StaffColumnsView from '../components/Calendar/StaffColumnsView';
import { BottomSheet } from '../components/UI/BottomSheet';
import { ProUpgradeModal, TriggerContext } from '../components/UI/ProUpgradeModal';
import { useToast } from '../components/UI/Toast';
import { useTranslation } from 'react-i18next';
import { getCurrentLocale } from '../utils/localeHelper';

type ViewMode = 'upcoming' | 'history';
type CalendarViewType = 'list' | 'monthly' | 'columns';

const CalendarPage: React.FC = () => {
  const { t } = useTranslation();
  const toast = useToast();
  const { user, hasSaaSFeature, isAdmin, isStaff, isPro } = useAuth();
  const businessId = user?.business_id || localStorage.getItem("korat_business_id");
  const [quickClientModal, setQuickClientModal] = useState<{
    isOpen: boolean;
    mode: 'primary' | 'duo';
    name: string;
    phone: string;
    isSubmitting: boolean;
  } | null>(null);
  const [isUpgradeModalOpen, setIsUpgradeModalOpen] = useState(false);
  const [upgradeModalContext, setUpgradeModalContext] = useState<TriggerContext>('recordatorios_whatsapp');
  const [isCalBannerDismissed, setIsCalBannerDismissed] = useState<boolean>(() => {
    return sessionStorage.getItem('nilah_cal_banner_dismissed') === 'true';
  });

  useEffect(() => {
    if (isCalBannerDismissed || isPro) return;
    // Auto-cierre suave después de 14 segundos para no estorbar
    const timer = setTimeout(() => {
      setIsCalBannerDismissed(true);
    }, 14000);
    return () => clearTimeout(timer);
  }, [isCalBannerDismissed, isPro]);

  const handleDismissCalBanner = () => {
    setIsCalBannerDismissed(true);
    sessionStorage.setItem('nilah_cal_banner_dismissed', 'true');
  };
  const { appointments: mockAppointments, clients: mockClients, services: mockServices, addAppointment } = useData();

  // Dashboard data via context (destructured below)

  // State for API data
  // NOTE: appointments come from DashboardDataContext (single source of truth).
  // optimisticOverlay holds temporary updates (create/edit/status) until the context refreshes.
  const [optimisticOverlay, setOptimisticOverlay] = useState<Record<number, Partial<Appointment>>>({});
  const [pendingNewAppointments, setPendingNewAppointments] = useState<Appointment[]>([]);
  const [loadedAppointments, setLoadedAppointments] = useState<Appointment[]>([]);
  const [loadedServices, setLoadedServices] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isFullScreen, setIsFullScreen] = useState(false);

  // UI State
  const [searchParams, setSearchParams] = useSearchParams();
  const viewMode = (searchParams.get('view') as ViewMode) || 'upcoming';

  const setViewMode = (mode: ViewMode) => {
    setSearchParams(prev => {
      prev.set('view', mode);
      return prev;
    });
  };
  const [isNewApptModalOpen, setIsNewApptModalOpen] = useState(false);
  const [selectedAppointment, setSelectedAppointment] = useState<Appointment | null>(null);

  // Calendar View State (list vs monthly)
  const [calendarViewType, setCalendarViewType] = useState<CalendarViewType>(() => {
    return (localStorage.getItem('korat_calendar_view') as CalendarViewType) || 'list';
  });

  // Staff Filter State
  const [staffFilter, setStaffFilter] = useState<StaffEspecialidad | 'todos'>('todos');

  // Filter States
  const [searchTerm, setSearchTerm] = useState('');
  const [filterStatus, setFilterStatus] = useState<string>('Todos');
  const [filterService, setFilterService] = useState<string>('Todos');

  // New Appointment Form State
  const [newDate, setNewDate] = useState('');
  const [newTime, setNewTime] = useState('');
  const [formClient, setFormClient] = useState('');
  const [clientPendingPrize, setClientPendingPrize] = useState<{ nombre: string; hito_sello: number } | null>(null);
  const [loadingPendingPrize, setLoadingPendingPrize] = useState(false);
  // Searchable client combobox
  const [clientSearch, setClientSearch] = useState('');
  const [isClientDropdownOpen, setIsClientDropdownOpen] = useState(false);
  const [isNewClientExpressOpen, setIsNewClientExpressOpen] = useState(false);
  const [newClientExpressName, setNewClientExpressName] = useState('');
  const [newClientExpressPhone, setNewClientExpressPhone] = useState('');
  const [serviceSearch, setServiceSearch] = useState('');
  const [isServiceDropdownOpen, setIsServiceDropdownOpen] = useState(false);
  const [isServiceModalOpen, setIsServiceModalOpen] = useState(false);
  const [serviceModalSearch, setServiceModalSearch] = useState('');
  const [serviceModalCategory, setServiceModalCategory] = useState('todos');
  const clientDropdownRef = useRef<HTMLDivElement>(null);
  const duoClientDropdownRef = useRef<HTMLDivElement>(null);
  const serviceDropdownRef = useRef<HTMLDivElement>(null);

  // Modo Dúo / Cita en Paralelo
  const [isDuoBooking, setIsDuoBooking] = useState(false);
  const [duoClient, setDuoClient] = useState('');
  const [duoClientSearch, setDuoClientSearch] = useState('');
  const [isDuoClientDropdownOpen, setIsDuoClientDropdownOpen] = useState(false);
  const [duoSelectedServices, setDuoSelectedServices] = useState<{
    servicio: string; duracion_min: number; precio: number;
    categoria: string; staff_id: number | null; _staffName?: string;
  }[]>([]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (clientDropdownRef.current && !clientDropdownRef.current.contains(event.target as Node)) {
        setIsClientDropdownOpen(false);
      }
      if (duoClientDropdownRef.current && !duoClientDropdownRef.current.contains(event.target as Node)) {
        setIsDuoClientDropdownOpen(false);
      }
      if (serviceDropdownRef.current && !serviceDropdownRef.current.contains(event.target as Node)) {
        setIsServiceDropdownOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);
  // Consultar sutilmente si la clienta seleccionada tiene premios del Club Glow pendientes
  useEffect(() => {
    if (!formClient || !businessId) {
      setClientPendingPrize(null);
      return;
    }
    const checkPrize = async () => {
      try {
        setLoadingPendingPrize(true);
        const { data, error } = await supabase
          .from('sellos_premios_ganados')
          .select('roadmap_id, sellos_roadmap(nombre, hito_sello)')
          .eq('business_id', businessId)
          .eq('cliente_id', formClient)
          .eq('estado', 'pendiente')
          .gte('expira_en', new Date().toISOString())
          .order('ganado_en', { ascending: false })
          .limit(1)
          .maybeSingle();

        if (!error && data && data.sellos_roadmap) {
          const rm: any = data.sellos_roadmap;
          setClientPendingPrize({
            nombre: rm?.nombre || 'Regalo Club Glow',
            hito_sello: rm?.hito_sello || 4
          });
        } else {
          setClientPendingPrize(null);
        }
      } catch (err) {
        setClientPendingPrize(null);
      } finally {
        setLoadingPendingPrize(false);
      }
    };
    checkPrize();
  }, [formClient, businessId]);

  // Multi-servicio: array de servicios seleccionados para esta sesión
  const [selectedServices, setSelectedServices] = useState<{
    servicio: string; duracion_min: number; precio: number;
    categoria: string; staff_id: number | null; _staffName?: string;
  }[]>([]);
  // Opción para atender múltiples servicios al mismo tiempo (en simultáneo)
  const [isSimultaneousServices, setIsSimultaneousServices] = useState(false);
  // Estado para el precio personalizado cuando es_variable = true
  const [variablePriceInput, setVariablePriceInput] = useState<string>('');
  const [variablePricePendingSvc, setVariablePricePendingSvc] = useState<any>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [errorModalMsg, setErrorModalMsg] = useState<string | null>(null);
  const [scheduleWarning, setScheduleWarning] = useState<{
    title: string;
    message: string;
    onConfirm: () => void;
  } | null>(null);
  const [formSuccess, setFormSuccess] = useState<string | null>(null);
  const [isUpdatingStatus, setIsUpdatingStatus] = useState(false);
  const [formNotes, setFormNotes] = useState('');
  const [formStaffId, setFormStaffId] = useState<string>('');
  const [formCategoria, setFormCategoria] = useState<string>('');
  const [formOrigenCita, setFormOrigenCita] = useState<string>('organico');
  const [formAdelanto, setFormAdelanto] = useState<string>('');
  const [showAdelantoField, setShowAdelantoField] = useState(false);
  const [showNotesField, setShowNotesField] = useState(false);
  const [showOrigenField, setShowOrigenField] = useState(false);
  const [allowSingleOverbook, setAllowSingleOverbook] = useState(false);
  const [isAlreadyAttended, setIsAlreadyAttended] = useState(false);

  // Resetear sobrecupo puntual si cambia horario, especialista o se cierra/abre el modal
  useEffect(() => {
    setAllowSingleOverbook(false);
  }, [newDate, newTime, formStaffId, isNewApptModalOpen]);
  const [pastResolutionStatus, setPastResolutionStatus] = useState<'Completada' | 'No-Show' | 'Cancelada' | 'Pendiente'>('Completada');

  // Quick Finish Confirmation State (Smart Completion Modal)
  const [completionConfirmAppt, setCompletionConfirmAppt] = useState<Appointment | null>(null);
  const [completionSelectedOption, setCompletionSelectedOption] = useState<'estimated' | 'now' | 'custom'>('estimated');
  const [completionCustomTime, setCompletionCustomTime] = useState('');

  // Reschedule State
  const [isRescheduling, setIsRescheduling] = useState(false);
  const [rescheduleDate, setRescheduleDate] = useState('');
  const [rescheduleTime, setRescheduleTime] = useState('');
  const [isReschedulingSubmitting, setIsReschedulingSubmitting] = useState(false);

  // Edit Appointment State
  const [isEditingAppointment, setIsEditingAppointment] = useState(false);
  const [editService, setEditService] = useState('');
  const [editDate, setEditDate] = useState('');
  const [editTime, setEditTime] = useState('');
  const [isEditSubmitting, setIsEditSubmitting] = useState(false);
  const [editPrice, setEditPrice] = useState<number | string>(0);
  const [editAdelanto, setEditAdelanto] = useState<number | string>(0);

  // Quick Price Edit State
  const [isEditingQuickPrice, setIsEditingQuickPrice] = useState(false);
  const [quickPriceValue, setQuickPriceValue] = useState<number | string>(0);
  const [isQuickPriceSubmitting, setIsQuickPriceSubmitting] = useState(false);

  // Delete Appointment State
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [isDeleteSubmitting, setIsDeleteSubmitting] = useState(false);

  // Quick Booking State
  const [quickBookDate, setQuickBookDate] = useState(() => {
    const d = new Date();
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  });
  const [quickBookTime, setQuickBookTime] = useState('');
  const [isQuickBookOpen, setIsQuickBookOpen] = useState(false);
  const [showQuickView, setShowQuickView] = useState(true);

  // Config para disponibilidad (hora de almuerzo y días cerrados)
  const [lunchHours, setLunchHours] = useState('CERRADO');
  const [closedDays, setClosedDays] = useState<Array<{ fecha: string; es_dia_completo: boolean; hora_inicio?: string; hora_fin?: string }>>([]);
  // Defaults reales del negocio: L-V abierto, Sáb abierto hasta 14h, Dom cerrado
  const DEFAULT_BH_WEEKDAYS = { start: 9, end: 20, startMin: 540, endMin: 1200, closed: false, raw: '9am - 8pm' };
  const DEFAULT_BH_SATURDAY = { start: 9, end: 14, startMin: 540, endMin: 840, closed: false, raw: '9am - 2pm' };
  const DEFAULT_BH_SUNDAY   = { start: 0, end: 0, startMin: 0, endMin: 0, closed: true, raw: 'CERRADO' };

  const [businessHours, setBusinessHours] = useState({
    weekdays: DEFAULT_BH_WEEKDAYS,
    saturday: DEFAULT_BH_SATURDAY,
    sunday:   DEFAULT_BH_SUNDAY
  });

  // Helper para procesar horarios desde negocio_info
  const parseScheduleHours = (scheduleStr?: string, openStrLegacy?: string, closeStrLegacy?: string) => {
    if (scheduleStr) {
      const clean = scheduleStr.trim();
      if (clean.toUpperCase() === 'CERRADO') {
        return { start: 0, end: 0, startMin: 0, endMin: 0, closed: true, raw: 'CERRADO' };
      }
      try {
        const parts = clean.toLowerCase().split('-');
        if (parts.length === 2) {
          const parseTimeStrToMin = (s: string) => {
            const trimmed = s.trim();
            const isPm = trimmed.includes('pm');
            const isAm = trimmed.includes('am');
            const cleanDigits = trimmed.replace(/[apm]/g, '').trim();
            const [hPart, mPart] = cleanDigits.split(':');
            let h = parseInt(hPart) || 0;
            const m = parseInt(mPart) || 0;
            if (isPm && h < 12) h += 12;
            if (isAm && h === 12) h = 0;
            return { hour: h, totalMin: h * 60 + m };
          };
          const startRes = parseTimeStrToMin(parts[0]);
          const endRes = parseTimeStrToMin(parts[1]);
          return {
            start: startRes.hour,
            end: endRes.hour,
            startMin: startRes.totalMin,
            endMin: endRes.totalMin,
            closed: false,
            raw: clean
          };
        }
      } catch (e) {
        console.error('Error parseando horario:', e);
      }
    }

    // Intentar parsear claves legacy (hora_apertura / hora_cierre en formato HH:mm)
    if (openStrLegacy && openStrLegacy !== 'CERRADO' && closeStrLegacy && closeStrLegacy !== 'CERRADO') {
      const startH = parseInt(openStrLegacy.split(':')[0]) || 0;
      const startM = parseInt(openStrLegacy.split(':')[1]) || 0;
      const endH = parseInt(closeStrLegacy.split(':')[0]) || 0;
      const endM = parseInt(closeStrLegacy.split(':')[1]) || 0;
      return {
        start: startH,
        end: endH,
        startMin: startH * 60 + startM,
        endMin: endH * 60 + endM,
        closed: false,
        raw: `${openStrLegacy} - ${closeStrLegacy}`
      };
    }

    // ⚠️ Sin datos en BD — retornar null para que el caller use sus propios defaults
    return null;
  };

  // Función reutilizable para refrescar horarios y días cerrados en tiempo real
  const refreshOperatingHours = useCallback(async () => {
    // Defaults seguros — igual que Settings.tsx
    const SAFE_WEEKDAYS = { start: 9, end: 20, startMin: 540, endMin: 1200, closed: false, raw: '9am - 8pm' };
    const SAFE_SATURDAY = { start: 9, end: 14, startMin: 540, endMin: 840,  closed: false, raw: '9am - 2pm' };
    const SAFE_SUNDAY   = { start: 0, end: 0,  startMin: 0,   endMin: 0,    closed: true,  raw: 'CERRADO' };

    try {
      const [configData, closedDaysData] = await Promise.all([
        negocioInfo.getAll().catch(() => []),
        diasCerrados.getAll().catch(() => [])
      ]);

      if (Array.isArray(configData) && configData.length > 0) {
        const lunchConfig = configData.find((c: any) => c.clave === 'hora_almuerzo');
        if (lunchConfig && lunchConfig.valor_texto) {
          setLunchHours(lunchConfig.valor_texto);
        } else {
          setLunchHours('CERRADO');
        }

        const getSchedule = (
          scheduleKey: string,
          openLegacy: string,
          closeLegacy: string,
          fallback: typeof SAFE_WEEKDAYS
        ) => {
          const scheduleStr = configData.find((i: any) => i.clave === scheduleKey)?.valor_texto;
          const openLegacyStr = configData.find((i: any) => i.clave === openLegacy)?.valor_texto;
          const closeLegacyStr = configData.find((i: any) => i.clave === closeLegacy)?.valor_texto;
          const parsed = parseScheduleHours(scheduleStr, openLegacyStr, closeLegacyStr);
          // Si parseScheduleHours retornó null (sin datos), usar el fallback
          return parsed ?? fallback;
        };

        setBusinessHours({
          weekdays: getSchedule('horario_semana', 'hora_apertura', 'hora_cierre', SAFE_WEEKDAYS),
          saturday: getSchedule('horario_sabado', 'hora_apertura_sabado', 'hora_cierre_sabado', SAFE_SATURDAY),
          sunday:   getSchedule('horario_domingo', 'hora_apertura_domingo', 'hora_cierre_domingo', SAFE_SUNDAY)
        });
      } else {
        // Sin datos en BD — usar defaults
        setBusinessHours({ weekdays: SAFE_WEEKDAYS, saturday: SAFE_SATURDAY, sunday: SAFE_SUNDAY });
      }

      if (Array.isArray(closedDaysData)) {
        setClosedDays(closedDaysData);
      }
    } catch (e) {
      console.warn('Error refrescando horarios de atención:', e);
    }
  }, []);

  // Staff para vista de columnas
  const [staffList, setStaffList] = useState<Array<{ id: number; nombre: string; especialidad?: string; cat_staff?: string; color?: string; activo?: boolean; max_concurrent_appointments?: number }>>([]);
  const [categoriasList, setCategoriasList] = useState<CategoriaCalendario[]>([]);

  // Ref para evitar múltiples inicializaciones por mismo businessId
  const isInitialized = useRef(false);
  const initializedBusinessId = useRef<string | null>(null);

  // ===========================================
  // PWA Shortcuts Listener
  // ===========================================
  useEffect(() => {
    const hash = window.location.hash;
    if (hash.includes('action=new_appointment')) {
      setTimeout(() => {
        const d = new Date();
        setNewDate(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`);
        setIsNewApptModalOpen(true);
        try {
          window.history.replaceState(null, '', window.location.pathname + hash.split('?')[0]);
        } catch (e) {}
      }, 600);
    }
  }, []);

  // ===========================================
  // Cache Configuration for Appointments
  // ===========================================
  const CITAS_CACHE_KEY = 'korat_citas_cache';
  const CITAS_CACHE_EXPIRY_MS = 10 * 60 * 1000; // 10 minutos para mejor rendimiento


  const saveCitasToCache = (data: Appointment[]) => {
    try {
      localStorage.setItem(CITAS_CACHE_KEY, JSON.stringify({
        timestamp: Date.now(),
        citas: data
      }));
    } catch (e) {
      console.warn('Error saving citas to cache:', e);
    }
  };

  const loadCitasFromCache = (): Appointment[] | null => {
    try {
      const cached = localStorage.getItem(CITAS_CACHE_KEY);
      if (!cached) return null;

      const parsed = JSON.parse(cached);

      // Validar estructura del caché
      if (!parsed || !Array.isArray(parsed.citas)) {
        console.warn('Caché de citas corrupto, limpiando...');
        localStorage.removeItem(CITAS_CACHE_KEY);
        return null;
      }

      return parsed.citas;
    } catch (e) {
      console.warn('Error reading citas cache, clearing:', e);
      localStorage.removeItem(CITAS_CACHE_KEY);
      return null;
    }
  };

  const isCitasCacheFresh = (): boolean => {
    try {
      const cached = localStorage.getItem(CITAS_CACHE_KEY);
      if (!cached) return false;

      const parsed = JSON.parse(cached);
      if (!parsed || typeof parsed.timestamp !== 'number') return false;

      return Date.now() - parsed.timestamp < CITAS_CACHE_EXPIRY_MS;
    } catch {
      return false;
    }
  };

  // ===========================================
  // Load Appointments from n8n with Cache
  // ===========================================
  // ===========================================
  // Data from Context
  // ===========================================
  const {
    appointments: rawAppointments,
    clients,
    services: contextServices,
    staff: contextStaff,
    // rewards ignored to avoid collision with state

    refresh: refreshDashboard
  } = useDashboardData();

  const normalizedContextServices = useMemo(() => {
    if (!Array.isArray(contextServices) || contextServices.length === 0) return [];
    return contextServices.map((s: any, index: number) => ({
      id: s.id || s.Id || (index + 1),
      name: s.name || s.nombre || s.Name || s.Nombre || 'Servicio',
      price: typeof s.price === 'string' ? parseFloat(s.price) : (s.price ?? s.precio ?? s.Price ?? 0),
      durationMin: s.durationMin || s.duracion_min || s.duration || s.duracion || 60,
      categoria: s.categoria || s.Categoria || s.category || '',
      es_variable: s.es_variable === true || s.es_variable === 'true',
    }));
  }, [contextServices]);

  const services = loadedServices.length > 0 ? loadedServices : normalizedContextServices;

  // Normalize Appointments from Context
  const processedAppointments = useMemo(() => {
    if (!rawAppointments) return [];

    return rawAppointments.map((c: any) => {
      const precioRaw = c.extendedProps?.precio || c.precio || 0;
      const precioNum = typeof precioRaw === 'string' ? parseFloat(precioRaw) : precioRaw;

      let servicioName = c.extendedProps?.servicio || c.servicio || '';
      if (!servicioName && c.title && typeof c.title === 'string' && c.title.includes('-')) {
        const parts = c.title.split('-');
        servicioName = parts.slice(0, -1).join('-').trim();
        servicioName = servicioName.charAt(0).toUpperCase() + servicioName.slice(1).toLowerCase();
      }
      if (!servicioName) servicioName = 'Servicio';

      let duracionRaw = c.extendedProps?.duracion_min || c.duracion_min || c.duration_min || c.duration;
      let duracion = typeof duracionRaw === 'number' ? duracionRaw : parseInt(duracionRaw || '0');

      if ((!duracion || duracion <= 0 || duracion === 60) && servicioName) {
        const svc = loadedServices.find((s: any) => s.name === servicioName);
        if (svc) {
          const svcDur = svc.durationMin || svc.duration || svc.duracion;
          if (svcDur && svcDur > 0) duracion = svcDur;
        }
        if (duracion <= 0) duracion = 60;
      }

      const clienteId = c.extendedProps?.cliente_id || c.cliente_id || c.client_id || 0;
      const clienteIdNum = typeof clienteId === 'string' ? parseInt(clienteId) : clienteId;

      const clienteEncontrado = clients.find(cl => cl.id === clienteIdNum || cl.id === clienteId);

      const isValidValue = (val: any): boolean => {
        if (val === null || val === undefined) return false;
        if (typeof val === 'string') {
          const trimmed = val.trim().toLowerCase();
          return trimmed !== '' && trimmed !== 'null' && trimmed !== 'undefined' && trimmed !== 'cliente' && trimmed !== 'sin nombre';
        }
        return true;
      };

      let telefonoValue = '';
      if (isValidValue(c.extendedProps?.telefono)) telefonoValue = c.extendedProps.telefono;
      else if (isValidValue(c.telefono)) telefonoValue = c.telefono;
      else if (clienteEncontrado && isValidValue(clienteEncontrado.telefono)) telefonoValue = clienteEncontrado.telefono;

      let nombreCliente = '';
      if (isValidValue(c.extendedProps?.nombre_cliente)) nombreCliente = c.extendedProps.nombre_cliente;
      else if (isValidValue(c.nombre_cliente)) nombreCliente = c.nombre_cliente;
      else if (isValidValue(c.nombre)) nombreCliente = c.nombre; // Raw format
      else if (clienteEncontrado && isValidValue(clienteEncontrado.nombre)) nombreCliente = clienteEncontrado.nombre;

      if (!nombreCliente && c.title && c.title.includes('-')) {
        const parts = c.title.split('-');
        nombreCliente = parts[parts.length - 1].trim();
      }
      if (!nombreCliente) nombreCliente = 'Cliente';

      return {
        id: c.id || Date.now(),
        fecha: c.start || c.fecha || new Date().toISOString(),
        cliente_id: clienteIdNum,
        nombre_cliente: nombreCliente,
        servicio: servicioName,
        categoria: c.extendedProps?.categoria || c.categoria || '',
        precio: isNaN(precioNum) ? 0 : precioNum,
        duracion_min: duracion,
        estado: c.extendedProps?.estado || c.estado || 'Pendiente',
        staff_id: c.extendedProps?.staff_id || c.staff_id || null,
        calificacion: c.extendedProps?.calificacion || c.calificacion || 0,
        feedback_cliente: c.extendedProps?.feedback_cliente || c.feedback_cliente || '',
        isAiGenerated: c.extendedProps?.isAiGenerated || c.isAiGenerated || false,
        _extendedProps: c.extendedProps || {},
        _backgroundColor: c.backgroundColor || null,
        _telefono: telefonoValue,
        _nombreReal: nombreCliente
      };
    });
  }, [rawAppointments, clients, loadedServices]);

  const refresh = async () => {
    setIsLoading(true);
    await refreshDashboard(true);
    await loadServices();
    setIsLoading(false);
  };

  // ============================================
  // Load Services from n8n (clientes vienen del contexto)
  // ===========================================
  const loadServices = useCallback(async () => {
    try {
      // Solo cargar servicios - los clientes vienen del DashboardDataContext
      const servicesData = await crm.getServices();

      // Normalizar servicios
      let servicesArray: any[] = [];
      if (Array.isArray(servicesData)) {
        servicesArray = servicesData;
      } else if (servicesData && typeof servicesData === 'object') {
        const dataObj = servicesData as any;
        servicesArray = dataObj.services || dataObj.data || [dataObj];
      }

      // Mapear servicios al formato esperado
      const normalizedServices = servicesArray.map((s: any, index: number) => ({
        id: s.id || s.Id || (index + 1),
        name: s.name || s.nombre || s.Name || s.Nombre || 'Servicio',
        price: typeof s.price === 'string' ? parseFloat(s.price) : (s.price || s.precio || s.Price || 0),
        durationMin: s.durationMin || s.duration || s.duracion || 60,
        categoria: s.categoria || s.Categoria || s.category || '',
        es_variable: s.es_variable === true || s.es_variable === 'true',
      }));


      setLoadedServices(normalizedServices);
      return normalizedServices;

    } catch (error) {
      console.warn('Error loading services from API, using mock data:', error);
      // Fallback silencioso a mock data
      return [];
    }
  }, []);

  // Cargar servicios, horarios, días cerrados, equipo y categorías en paralelo
  const initializeCatalogAndSchedule = useCallback(async () => {
    try {
      // 1. Mostrar datos del caché INMEDIATAMENTE para UX rápida
      const cachedCitas = loadCitasFromCache();
      if (cachedCitas && cachedCitas.length > 0) {
        setLoadedAppointments(cachedCitas);
        setIsLoading(false);
      }

      // 2. Cargar servicios, config, días cerrados, equipo y categorías 100% EN PARALELO
      const [servicesRetrieved, configData, closedDaysData, staffData, categoriasData] = await Promise.all([
        loadServices().catch(() => []),
        negocioInfo.getAll().catch(() => []),
        diasCerrados.getAll().catch(() => []),
        equipo.getAll().catch(() => []),
        categoriasCalendario.getAll().catch(() => [])
      ]);

      // 3. Procesar config de horario (Lunch + Schedule) y días cerrados
      const SAFE_WEEKDAYS_I = { start: 9, end: 20, startMin: 540, endMin: 1200, closed: false, raw: '9am - 8pm' };
      const SAFE_SATURDAY_I = { start: 9, end: 14, startMin: 540, endMin: 840,  closed: false, raw: '9am - 2pm' };
      const SAFE_SUNDAY_I   = { start: 0, end: 0,  startMin: 0,   endMin: 0,    closed: true,  raw: 'CERRADO' };

      if (Array.isArray(configData) && configData.length > 0) {
        const lunchConfig = configData.find((c: any) => c.clave === 'hora_almuerzo');
        if (lunchConfig && lunchConfig.valor_texto) {
          setLunchHours(lunchConfig.valor_texto);
        } else {
          setLunchHours('CERRADO');
        }

        const getSchedule = (
          scheduleKey: string,
          openLegacy: string,
          closeLegacy: string,
          fallback: typeof SAFE_WEEKDAYS_I
        ) => {
          const scheduleStr = configData.find((i: any) => i.clave === scheduleKey)?.valor_texto;
          const openLegacyStr = configData.find((i: any) => i.clave === openLegacy)?.valor_texto;
          const closeLegacyStr = configData.find((i: any) => i.clave === closeLegacy)?.valor_texto;
          const parsed = parseScheduleHours(scheduleStr, openLegacyStr, closeLegacyStr);
          return parsed ?? fallback;
        };

        setBusinessHours({
          weekdays: getSchedule('horario_semana', 'hora_apertura', 'hora_cierre', SAFE_WEEKDAYS_I),
          saturday: getSchedule('horario_sabado', 'hora_apertura_sabado', 'hora_cierre_sabado', SAFE_SATURDAY_I),
          sunday:   getSchedule('horario_domingo', 'hora_apertura_domingo', 'hora_cierre_domingo', SAFE_SUNDAY_I)
        });
      } else {
        // Sin datos en BD — aplicar defaults
        setBusinessHours({ weekdays: SAFE_WEEKDAYS_I, saturday: SAFE_SATURDAY_I, sunday: SAFE_SUNDAY_I });
      }

      // 4. Procesar días cerrados
      if (Array.isArray(closedDaysData)) {
        setClosedDays(closedDaysData);
      }

      // 5. Procesar equipo para vista de columnas
      const effectiveStaff = (Array.isArray(staffData) && staffData.length > 0)
        ? staffData
        : (Array.isArray(contextStaff) ? contextStaff : []);

      if (effectiveStaff.length > 0) {
        const activeStaff = effectiveStaff.filter((s: any) => s.activo !== false);
        setStaffList(activeStaff);
      }

      // 6. Procesar categorías (con fallback inteligente desde servicios y staff)
      const effectiveServices = (Array.isArray(servicesRetrieved) && servicesRetrieved.length > 0)
        ? servicesRetrieved
        : normalizedContextServices;

      if (Array.isArray(categoriasData) && categoriasData.length > 0) {
        // Fusionar categorías de BD con categorías presentes en servicios que no estén en categoriasData
        const seenNorms = new Set(
          categoriasData.map((c: any) => (c.nombre || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''))
        );
        const extraServiceCats: CategoriaCalendario[] = [];
        effectiveServices.forEach((s: any, idx: number) => {
          const rawCat = (s.categoria || '').trim();
          if (!rawCat) return;
          const norm = rawCat.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
          if (norm && !seenNorms.has(norm)) {
            seenNorms.add(norm);
            extraServiceCats.push({
              id: -(idx + 1000),
              nombre: rawCat.charAt(0).toUpperCase() + rawCat.slice(1),
              activo: true,
            });
          }
        });
        setCategoriasList([...categoriasData, ...extraServiceCats]);
      } else {
        // Fallback: derivar categorías únicas desde servicios + staff (cat_staff o especialidad)
        const activeStaffForCats = effectiveStaff.filter((s: any) => s.activo !== false);
        const staffCats = activeStaffForCats
          .flatMap((s: any) => (s.cat_staff || s.especialidad || '').split(',').map((c: string) => c.trim()))
          .filter((cat: string) => cat && cat.toLowerCase() !== 'multi');

        const serviceCats = effectiveServices
          .map((s: any) => (s.categoria || '').trim())
          .filter(Boolean);

        const seenNorms = new Set<string>();
        const uniqueCats: string[] = [];
        [...serviceCats, ...staffCats].forEach((cat: string) => {
          const norm = cat.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
          if (norm && !seenNorms.has(norm)) {
            seenNorms.add(norm);
            uniqueCats.push(cat);
          }
        });

        const derivedCats: CategoriaCalendario[] = uniqueCats.map((cat: string, idx: number) => ({
          id: -(idx + 1), // IDs negativos para indicar que son derivados
          nombre: cat.charAt(0).toUpperCase() + cat.slice(1),
          activo: true,
        }));
        if (derivedCats.length > 0) {
          setCategoriasList(derivedCats);
        }
      }

    } catch (error) {
      console.error('Error en inicialización:', error);
    } finally {
      setIsLoading(false);
    }
  }, [loadServices, contextStaff, normalizedContextServices]);

  useEffect(() => {
    const currentBizId = businessId || localStorage.getItem('korat_business_id');
    if (isInitialized.current && initializedBusinessId.current === currentBizId) return;
    isInitialized.current = true;
    initializedBusinessId.current = currentBizId;

    initializeCatalogAndSchedule();
  }, [businessId, initializeCatalogAndSchedule]);

  // Refrescar horarios y asegurar catálogo cargado cada vez que se abre el modal de agendar cita
  useEffect(() => {
    if (isNewApptModalOpen) {
      refreshOperatingHours();
      if (categoriasList.length === 0 || loadedServices.length === 0 || staffList.length === 0) {
        initializeCatalogAndSchedule();
      }
    }
  }, [isNewApptModalOpen, refreshOperatingHours, categoriasList.length, loadedServices.length, staffList.length, initializeCatalogAndSchedule]);

  useEffect(() => {
    const onFocus = () => {
      refreshOperatingHours();
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [refreshOperatingHours]);


  // Single source of truth: processedAppointments from context,
  // gracefully falling back to loadedAppointments (cache) if context is empty/loading,
  // merged with optimistic overlay (edits/status changes) and pendingNewAppointments (newly created).
  const appointments = useMemo(() => {
    // Usa el contexto si tiene datos, sino usa el caché (loadedAppointments)
    const sourceData = processedAppointments.length > 0 ? processedAppointments : loadedAppointments;
    
    // Start with context appointments (or cache), applying any optimistic patches
    const base = sourceData.map(apt => {
      const patch = optimisticOverlay[apt.id];
      return patch ? { ...apt, ...patch } : apt;
    });
    // Prepend any newly created appointments not yet in context
    const contextIds = new Set(base.map(a => a.id));
    const newOnes = pendingNewAppointments.filter(a => !contextIds.has(a.id));
    return [...newOnes, ...base];
  }, [processedAppointments, loadedAppointments, optimisticOverlay, pendingNewAppointments]);


  // --- FILTER & SORT LOGIC ---
  const filteredAppointments = useMemo(() => {
    // Definir el umbral de "Hoy" basado en la fecha actual
    const today = new Date();
    const todayStart = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 0, 0, 0);

    return appointments.filter(apt => {
      // Validar que la fecha exista
      if (!apt.fecha) return false;

      // Parsear la fecha a la zona horaria correcta (Multitenant)
      let aptDateLocal: Date;
      try {
        const parsed = new Date(apt.fecha);
        if (isNaN(parsed.getTime())) return false;
        
        // Determinar la zona horaria del negocio o usar la del navegador por defecto
        let tz = localStorage.getItem('korat_business_timezone');
        if (!tz || tz === 'null' || tz === 'undefined') {
          tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Lima';
        }
        
        // Obtener la fecha local en formato "YYYY-MM-DD" respetando la zona horaria
        const localDateStr = new Intl.DateTimeFormat('en-CA', { 
          timeZone: tz,
          year: 'numeric',
          month: '2-digit',
          day: '2-digit'
        }).format(parsed);
        
        const [y, m, d] = localDateStr.split('-').map(Number);
        // Crear fecha local sin hora (medianoche) para la comparación
        aptDateLocal = new Date(y, m - 1, d, 0, 0, 0);
      } catch (e) {
        return false;
      }

      // Comparar fechas (ignorando horas)
      const isPast = aptDateLocal.getTime() < todayStart.getTime();
      const isToday = aptDateLocal.getTime() === todayStart.getTime();
      const estado = (apt.estado || '').toLowerCase();
      const isFinalState = estado === 'completada' || estado === 'cancelada' || estado === 'no-show' || estado === 'reagendada';

      // 1. Tab Filter — basado en ESTADO y fecha
      if (viewMode === 'upcoming') {
        // "Próximas" = citas pendientes Y citas completadas de HOY (para que la recepcionista vea la jornada completa)
        // Si hay búsqueda por texto, permitir encontrar la cita inmediatamente sin importar el estado
        if (!searchTerm.trim()) {
          if (estado === 'cancelada' || estado === 'no-show' || estado === 'reagendada') return false;
          // Citas completadas de días pasados van al Historial; las de HOY permanecen visibles en la agenda
          if (estado === 'completada' && !isToday) return false;
          // Citas pasadas que no sean pendientes van a Historial
          if (isPast) return false;
        }
      } else {
        // "Historial" = citas con estado final o pasadas
        if (!searchTerm.trim()) {
          const isCancelledOrNoShow = estado === 'cancelada' || estado === 'no-show';
          if (!isPast && !isFinalState) return false;
          if (estado === 'pendiente' && !isPast) return false;
          if (!isFinalState && !isCancelledOrNoShow) return false;
        }
      }

      // 2. Search & Dropdown Filters
      // Usar nombre_cliente directamente (ya normalizado) para la búsqueda
      const clientName = ((apt as any)._nombreReal || apt.nombre_cliente || '').toLowerCase();
      const matchesSearch = clientName.includes(searchTerm.toLowerCase());
      const matchesStatus = filterStatus === 'Todos' || apt.estado === filterStatus;
      const matchesService = filterService === 'Todos' || apt.servicio === filterService;

      return matchesSearch && matchesStatus && matchesService;
    }).sort((a, b) => {
      const dateA = new Date(a.fecha).getTime();
      const dateB = new Date(b.fecha).getTime();
      // Próximas: Ascendente (Lo más cercano primero)
      // Historial: Descendente (Lo más reciente primero)
      return viewMode === 'upcoming' ? dateA - dateB : dateB - dateA;
    });
  }, [appointments, searchTerm, filterStatus, filterService, viewMode]);



  // --- GROUPING LOGIC (BY DATE) ---
  const groupedAppointments = useMemo(() => {
    const groups: Record<string, Appointment[]> = {};

    filteredAppointments.forEach(apt => {
      // Manejar tanto formato ISO (2025-12-17T14:00:00) como espacio (YYYY-MM-DD HH:MM)
      const fechaStr = apt.fecha || '';

      // Saltar si no hay fecha
      if (!fechaStr) return;

      let dateKey: string;
      
      try {
        // La fecha viene de Supabase en UTC (ej: "2026-05-10T00:00:00+00:00")
        // O si viene sin timezone, new Date() usará la local.
        const parsed = new Date(fechaStr);
        if (isNaN(parsed.getTime())) return;
        
        // Determinar la zona horaria del negocio o usar la del navegador por defecto
        let tz = localStorage.getItem('korat_business_timezone');
        if (!tz || tz === 'null' || tz === 'undefined') {
          tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Lima';
        }

        // Forzar la conversión a la zona horaria correspondiente en formato YYYY-MM-DD
        dateKey = new Intl.DateTimeFormat('en-CA', { 
          timeZone: tz,
          year: 'numeric',
          month: '2-digit',
          day: '2-digit'
        }).format(parsed);
      } catch (e) {
        // Fallback robusto por si acaso el navegador no soporta Intl
        dateKey = fechaStr.split('T')[0].split(' ')[0];
      }

      // Validar que el dateKey tenga formato correcto YYYY-MM-DD
      if (!dateKey || !/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return;

      if (!groups[dateKey]) {
        groups[dateKey] = [];
      }
      groups[dateKey].push(apt);
    });

    return groups;
  }, [filteredAppointments]);

  // --- HELPER: DATE HEADER LABEL ---
  const getDateHeaderLabel = (dateStr: string) => {
    // IMPORTANTE: Crear una copia para no mutar el original
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    // Validar el formato de fecha
    if (!dateStr || !dateStr.includes('-')) return 'Fecha inválida';

    const parts = dateStr.split('-').map(Number);
    if (parts.length < 3 || parts.some(isNaN)) return 'Fecha inválida';

    const [y, m, d] = parts;
    const target = new Date(y, m - 1, d);

    // Verificar que la fecha sea válida
    if (isNaN(target.getTime())) return 'Fecha inválida';

    // Format strings for comparison
    const targetStr = target.toDateString();
    const todayStr = today.toDateString();

    const tomorrow = new Date(today);
    tomorrow.setDate(tomorrow.getDate() + 1);
    const tomorrowStr = tomorrow.toDateString();

    if (targetStr === todayStr) return "HOY";
    if (targetStr === tomorrowStr) return "MAÑANA";

    return target.toLocaleDateString('es-PE', { weekday: 'long', day: 'numeric', month: 'long' });
  };

  // --- HELPER: FORMATEAR FECHA ISO PARA MOSTRAR AL CLIENTE ---
  const formatDateForDisplay = (isoDate: string): string => {
    try {
      if (!isoDate) return 'Fecha no disponible';

      // Parsear la fecha manualmente para evitar problemas de zona horaria
      // El formato esperado es: "2025-12-23T13:00:00" o "2025-12-23 13:00"
      let year: number, month: number, day: number, hours: number, minutes: number;

      if (isoDate.includes('T')) {
        // Formato ISO: 2025-12-23T13:00:00
        const [datePart, timePart] = isoDate.split('T');
        const [y, m, d] = datePart.split('-').map(Number);
        const [h, min] = (timePart || '00:00').split(':').map(Number);
        year = y; month = m; day = d; hours = h || 0; minutes = min || 0;
      } else if (isoDate.includes(' ')) {
        // Formato con espacio: 2025-12-23 13:00
        const [datePart, timePart] = isoDate.split(' ');
        const [y, m, d] = datePart.split('-').map(Number);
        const [h, min] = (timePart || '00:00').split(':').map(Number);
        year = y; month = m; day = d; hours = h || 0; minutes = min || 0;
      } else {
        // Fallback: intentar parsear normalmente
        const date = new Date(isoDate);
        if (isNaN(date.getTime())) return isoDate;
        year = date.getFullYear();
        month = date.getMonth() + 1;
        day = date.getDate();
        hours = date.getHours();
        minutes = date.getMinutes();
      }

      // Validar valores
      if (isNaN(year) || isNaN(month) || isNaN(day)) return isoDate;

      // Crear fecha local (sin conversión de zona horaria)
      const localDate = new Date(year, month - 1, day, hours, minutes);
      if (isNaN(localDate.getTime())) return isoDate;

      // Formatear día de la semana
      const weekdays = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
      const months = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
        'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];

      const weekday = weekdays[localDate.getDay()];
      const monthName = months[localDate.getMonth()];

      // Formatear hora en 12h
      const h12 = hours % 12 || 12;
      const ampm = hours >= 12 ? 'PM' : 'AM';
      const minuteStr = minutes.toString().padStart(2, '0');

      return `${weekday}, ${day} de ${monthName} ${year} - ${h12}:${minuteStr} ${ampm}`;
    } catch {
      return isoDate;
    }
  };

  // --- HELPER: EXTRAER NOMBRE DEL CLIENTE DEL SUMMARY ---
  // El summary viene como "servicio-nombre" (ej: "pestañas-martin")
  const extractClientName = (summary: string | null | undefined): string => {
    if (!summary || summary === 'null' || summary === 'undefined') return '';

    // Si contiene guión, tomar la parte después del último guión
    if (summary.includes('-')) {
      const parts = summary.split('-');
      const name = parts[parts.length - 1].trim();
      if (!name) return '';
      // Capitalizar primera letra de cada palabra
      return name.split(' ')
        .map(word => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
        .join(' ');
    }

    // Si no tiene guión, capitalizar el nombre tal cual
    return summary.split(' ')
      .map(word => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
      .join(' ');
  };

  // --- HELPER: OBTENER NOMBRE A MOSTRAR DEL CLIENTE ---
  // Busca en múltiples fuentes: _nombreReal, extracción del summary, cliente cargado
  const getDisplayName = (apt: Appointment): string => {
    const aptAny = apt as any;

    // Helper local para validar nombres
    const isValidName = (name: any): boolean => {
      if (!name || typeof name !== 'string') return false;
      const trimmed = name.trim().toLowerCase();
      return trimmed !== '' &&
        trimmed !== 'null' &&
        trimmed !== 'undefined' &&
        trimmed !== 'cliente' &&
        trimmed !== 'sin nombre';
    };

    // Función para capitalizar nombre
    const capitalize = (name: string): string => {
      return name.split(' ')
        .filter((word: string) => word && word.trim() !== '')
        .map((word: string) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
        .join(' ');
    };

    // 1. Primero intentar _nombreReal (que ya fue normalizado)
    if (isValidName(aptAny._nombreReal)) {
      return capitalize(aptAny._nombreReal);
    }

    // 2. Nombre del cliente si está guardado y es válido (pero no contiene guión - eso sería formato "servicio-nombre")
    if (isValidName(apt.nombre_cliente) && !apt.nombre_cliente.includes('-')) {
      return capitalize(apt.nombre_cliente);
    }

    // 3. Buscar en la lista de clientes cargados por cliente_id
    if (apt.cliente_id && apt.cliente_id !== 0) {
      const client = clients.find(c => c.id === apt.cliente_id || c.id === Number(apt.cliente_id));
      if (client && isValidName(client.nombre)) {
        return capitalize(client.nombre);
      }
    }

    // 4. Extraer del nombre_cliente si tiene formato "servicio-nombre"
    if (apt.nombre_cliente && apt.nombre_cliente.includes('-')) {
      const extracted = extractClientName(apt.nombre_cliente);
      if (isValidName(extracted)) {
        return extracted; // Ya viene capitalizado de extractClientName
      }
    }

    // 5. Intentar extraer de extendedProps
    if (isValidName(aptAny._extendedProps?.nombre_cliente)) {
      return capitalize(aptAny._extendedProps.nombre_cliente);
    }

    // 6. Fallback
    return 'Cliente';
  };

  // --- HELPER: CLIENT SHIELD ---
  // Buscar cliente por ID o por nombre (extraído del summary)
  const getClientContext = (apt: Appointment) => {
    // 1. Buscar por cliente_id
    let client = clients.find(c => c.id === apt.cliente_id);
    if (client) return client;

    // 2. Si no se encuentra, buscar por nombre (extraído del summary)
    const extractedName = extractClientName(apt.nombre_cliente || '').toLowerCase();
    if (extractedName) {
      client = clients.find(c =>
        c.nombre?.toLowerCase() === extractedName ||
        c.nombre?.toLowerCase().includes(extractedName)
      );
    }

    return client || null;
  };

  // --- HELPER: OBTENER TELÉFONO DEL CLIENTE ---
  const getClientPhone = (apt: Appointment): string => {
    const aptAny = apt as any;

    // 1. Teléfono guardado en la cita
    if (aptAny._telefono && aptAny._telefono !== '' && aptAny._telefono !== 'null' && aptAny._telefono !== 'undefined') {
      return aptAny._telefono;
    }

    // 2. Teléfono en extendedProps
    if (aptAny._extendedProps?.telefono && aptAny._extendedProps.telefono !== 'null') {
      return aptAny._extendedProps.telefono;
    }
    if (aptAny._extendedProps?.phone && aptAny._extendedProps.phone !== 'null') {
      return aptAny._extendedProps.phone;
    }

    // 3. Buscar en la lista de clientes cargados por cliente_id
    if (apt.cliente_id) {
      const clientById = clients.find(c => c.id === apt.cliente_id || c.id === Number(apt.cliente_id));
      if (clientById?.telefono && clientById.telefono !== 'null') {
        return clientById.telefono;
      }
      if ((clientById as any)?.phone && (clientById as any).phone !== 'null') {
        return (clientById as any).phone;
      }
    }

    // 4. Buscar por contexto (nombre)
    const client = getClientContext(apt);
    if (client?.telefono && client.telefono !== 'null') {
      return client.telefono;
    }
    if ((client as any)?.phone && (client as any).phone !== 'null') {
      return (client as any).phone;
    }

    return 'No disponible';
  };

  const getClientShield = (apt: Appointment) => {
    const client = getClientContext(apt);
    if (!client) return { score: 0, level: 'Medium' as const };

    // Usar el fiabilidad_score real del backend si está disponible (fallback 100 como default)
    const score = client.fiabilidad_score ?? 100;

    // Lógica Semáforo: <50 (Riesgo/Depósito), 50-79 (Medio/Precaución), >=80 (Fiable)
    let level: 'High' | 'Medium' | 'Low' = 'High';
    if (score < 50) level = 'Low';
    else if (score < 80) level = 'Medium';

    return { score, level };
  };

  const renderShield = (shield: { score: number; level: 'High' | 'Medium' | 'Low' }, size = 16) => {
    // Escudo Rosa (Riesgo), Naranja (Neutro), Verde (Fiable)
    if (shield.level === 'Low') {
      return (
        <div className="flex items-center gap-1.5 rounded-full bg-red-100 px-2 py-0.5 text-xs font-bold text-red-700 dark:bg-red-900/30 dark:text-red-400" title="Riesgo Alto (<50) - Depósito Requerido">
          <ShieldAlert size={size} />
          <span className="hidden sm:inline">{shield.score} pts</span>
        </div>
      );
    }
    if (shield.level === 'Medium') {
      return (
        <div className="flex items-center gap-1.5 rounded-full bg-orange-100 px-2 py-0.5 text-xs font-bold text-orange-700 dark:bg-orange-900/30 dark:text-orange-400" title="Riesgo Medio (50-79) - Enviar recordatorio extra">
          <Shield size={size} />
          <span className="hidden sm:inline">{shield.score} pts</span>
        </div>
      );
    }
    // High (Trust)
    return (
      <div className="flex items-center gap-1.5 rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-bold text-emerald-600 dark:bg-emerald-900/30 dark:text-emerald-400" title="Cliente Confiable">
        <ShieldCheck size={size} />
        <span className="hidden sm:inline">{shield.score} pts</span>
      </div>
    );
  };

  // --- SMART MULTI-SERVICE SCHEDULE & OVERLAP ENGINE ---
  const effectiveServicesWithStaff = useMemo(() => {
    const defaultStaffId = formStaffId ? parseInt(formStaffId) : null;
    return selectedServices.map(ss => ({
      ...ss,
      effectiveStaffId: ss.staff_id || defaultStaffId || null,
    }));
  }, [selectedServices, formStaffId]);

  // Verifica si hay al menos 2 servicios con distintas especialistas (o sin asignar) que puedan ir en paralelo.
  // Si todos los servicios tienen asignada explícitamente a la MISMA especialista, es imposible atenderlos a la misma hora:
  // el sistema los encadena automáticamente uno tras otro para evitar errores de bloqueo (STAFF_CONFLICT).
  const canRunSimultaneously = useMemo(() => {
    if (effectiveServicesWithStaff.length <= 1) return false;
    const assignedIds = effectiveServicesWithStaff.map(s => s.effectiveStaffId).filter(Boolean);
    if (assignedIds.length === effectiveServicesWithStaff.length && new Set(assignedIds).size === 1) {
      return false;
    }
    return true;
  }, [effectiveServicesWithStaff]);

  const effectiveSimultaneous = isSimultaneousServices && canRunSimultaneously;

  // Calcula inicio, fin y offset por servicio respetando colas por especialista
  const computedServiceSchedule = useMemo(() => {
    const baseMs = newDate && newTime ? new Date(`${newDate}T${newTime}:00`).getTime() : null;
    let sequentialCursor = baseMs;
    const staffCursors: Record<number, number> = {};

    return effectiveServicesWithStaff.map((ss, idx) => {
      const durMin = ss.duracion_min || 60;
      const durMs = durMin * 60000;
      const sId = ss.effectiveStaffId;

      if (baseMs === null || isNaN(baseMs)) {
        return {
          ...ss,
          idx,
          startMs: null as number | null,
          endMs: null as number | null,
          offsetMin: 0,
          start: null as string | null,
          end: null as string | null,
          endHHMM: null as string | null,
        };
      }

      let thisStartMs: number;
      if (!effectiveSimultaneous) {
        thisStartMs = sequentialCursor!;
        sequentialCursor = thisStartMs + durMs;
      } else {
        // Modo simultáneo inteligente: distintas especialistas arrancan al inicio,
        // pero si una misma especialista tiene 2 servicios en el combo, el 2do inicia al terminar el 1ro
        if (sId) {
          thisStartMs = staffCursors[sId] !== undefined ? staffCursors[sId] : baseMs;
          staffCursors[sId] = thisStartMs + durMs;
        } else {
          thisStartMs = baseMs;
        }
      }

      const thisEndMs = thisStartMs + durMs;
      const offsetMin = Math.round((thisStartMs - baseMs) / 60000);
      const endDateObj = new Date(thisEndMs);
      const endHHMM = `${String(endDateObj.getHours()).padStart(2, '0')}:${String(endDateObj.getMinutes()).padStart(2, '0')}`;

      return {
        ...ss,
        idx,
        startMs: thisStartMs,
        endMs: thisEndMs,
        offsetMin,
        start: new Date(thisStartMs).toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit', hour12: true }),
        end: endDateObj.toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit', hour12: true }),
        endHHMM,
      };
    });
  }, [effectiveServicesWithStaff, newDate, newTime, effectiveSimultaneous]);

  // Detects if the selected staff already has active appointments in the selected date/time slot
  const overlappingAppointmentsForSelectedStaff = useMemo(() => {
    if (!newDate || !newTime || computedServiceSchedule.length === 0) return [];

    try {
      const overlaps: Appointment[] = [];

      computedServiceSchedule.forEach(slot => {
        const sId = slot.effectiveStaffId;
        if (!sId || slot.startMs === null || slot.endMs === null) return;

        const conflict = appointments.filter(a => {
          if (!a.fecha) return false;
          if (a.estado === 'Cancelada' || a.estado === 'No-Show') return false;
          if ((a as any).staff_id !== sId) return false;

          const aStart = new Date(a.fecha).getTime();
          const aDur = (a as any).duracion_min || 60;
          const aEnd = aStart + aDur * 60000;

          return (slot.startMs! < aEnd && slot.endMs! > aStart);
        });

        overlaps.push(...conflict);
      });

      return Array.from(new Map(overlaps.map(a => [a.id, a])).values());
    } catch {
      return [];
    }
  }, [newDate, newTime, computedServiceSchedule, appointments]);

  // Sugerencia de 1 toque: Hora exacta en la que se libera la especialista ocupada
  const nextFreeTimeForConflict = useMemo(() => {
    if (overlappingAppointmentsForSelectedStaff.length === 0 || !newDate) return null;
    try {
      let maxEndMs = 0;
      overlappingAppointmentsForSelectedStaff.forEach(a => {
        const aStart = new Date(a.fecha).getTime();
        const aDur = (a as any).duracion_min || 60;
        const aEnd = aStart + aDur * 60000;
        if (aEnd > maxEndMs) maxEndMs = aEnd;
      });
      if (!maxEndMs) return null;
      const d = new Date(maxEndMs);
      const hh = String(d.getHours()).padStart(2, '0');
      const mm = String(d.getMinutes()).padStart(2, '0');
      const hhmm = `${hh}:${mm}`;
      const period = d.getHours() >= 12 ? 'PM' : 'AM';
      const hour12 = d.getHours() % 12 || 12;
      const label = `${hour12}:${mm} ${period}`;
      return { hhmm, label };
    } catch {
      return null;
    }
  }, [overlappingAppointmentsForSelectedStaff, newDate]);

  // --- HANDLER: NUEVA CITA (Multi-Servicio) ---
  const handleNewApptSubmit = async (e?: React.FormEvent, bypassScheduleWarning = false) => {
    if (e) e.preventDefault();
    setFormError(null);
    setFormSuccess(null);

    if (!formClient || !newDate || !newTime) {
      const msg = 'Por favor completa la fecha, hora y cliente para continuar.';
      setFormError(msg);
      setErrorModalMsg(msg);
      return;
    }

    let finalServices = [...selectedServices];

    if (finalServices.length === 0) {
      const msg = 'Debes seleccionar al menos un servicio para agendar.';
      setFormError(msg);
      setErrorModalMsg(msg);
      return;
    }

    const client = clients.find(c => c.id.toString() === formClient);
    if (!client) {
      const msg = 'Cliente no válido o no seleccionado.';
      setFormError(msg);
      setErrorModalMsg(msg);
      return;
    }

    // Validación si se activó Cita Dúo
    let duoClientObj: any = null;
    if (isDuoBooking) {
      if (!duoClient) {
        const msg = 'Activaste "Cita Dúo / En paralelo". Por favor selecciona al 2do cliente o desactiva la opción.';
        setFormError(msg);
        setErrorModalMsg(msg);
        return;
      }
      duoClientObj = clients.find(c => c.id.toString() === duoClient);
      if (!duoClientObj) {
        const msg = 'El 2do cliente seleccionado no es válido.';
        setFormError(msg);
        setErrorModalMsg(msg);
        return;
      }
    }

    const localDate = new Date(`${newDate}T${newTime}:00`);
    const startTime = localDate.toISOString();

    // Validaciones frontend informativas (Modo Flexible con confirmación de excepción)
    if (!bypassScheduleWarning) {
      const closedDay = closedDays.find(cd => cd.fecha === newDate);
      if (closedDay && closedDay.es_dia_completo) {
        const msg = `El ${newDate} está registrado como día cerrado en el salón.`;
        setScheduleWarning({
          title: 'Día Cerrado',
          message: msg,
          onConfirm: () => {
            handleNewApptSubmit(undefined, true);
          }
        });
        return;
      }
      if (closedDay && closedDay.hora_inicio && closedDay.hora_fin) {
        if (newTime >= closedDay.hora_inicio && newTime < closedDay.hora_fin) {
          const msg = `El ${newDate} el local atiende con horario especial y figura cerrado de ${closedDay.hora_inicio} a ${closedDay.hora_fin}.`;
          setScheduleWarning({
            title: 'Horario Especial Cerrado',
            message: msg,
            onConfirm: () => {
              handleNewApptSubmit(undefined, true);
            }
          });
          return;
        }
      }

      // Parsear día de la semana sin sesgo UTC
      const [yNum, mNum, dNum] = newDate.split('-').map(Number);
      const dayOfWeek = new Date(yNum, mNum - 1, dNum).getDay();
      const dayHours = dayOfWeek === 0 ? businessHours.sunday : dayOfWeek === 6 ? businessHours.saturday : businessHours.weekdays;
      const dn = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

      if (dayHours.closed || (dayHours.start === 0 && dayHours.end === 0)) {
        const msg = `El salón está configurado como cerrado los días ${dn[dayOfWeek]}s según los horarios de atención.`;
        setScheduleWarning({
          title: 'Día Fuera de Atención',
          message: msg,
          onConfirm: () => {
            handleNewApptSubmit(undefined, true);
          }
        });
        return;
      }

      const [hNum, minNum] = newTime.split(':').map(Number);
      const timeInMin = hNum * 60 + minNum;
      const startWindowMin = dayHours.startMin || (dayHours.start * 60);
      const endWindowMin = dayHours.endMin || (dayHours.end * 60);

      if (timeInMin < startWindowMin || timeInMin >= endWindowMin) {
        const msg = `La hora elegida (${newTime}) está fuera del horario habitual de atención de los días ${dn[dayOfWeek]}s (${dayHours.raw || `${dayHours.start}:00 - ${dayHours.end}:00`}).`;
        setScheduleWarning({
          title: 'Fuera de Horario Habitual',
          message: msg,
          onConfirm: () => {
            handleNewApptSubmit(undefined, true);
          }
        });
        return;
      }

      // --- Validación de Hora de Almuerzo ---
      if (lunchHours && lunchHours.includes('-') && lunchHours.toLowerCase() !== 'cerrado') {
        try {
          const parseToMin = (s: string) => {
            const clean = s.toLowerCase().trim();
            const isPm = clean.includes('pm');
            const isAm = clean.includes('am');
            const [hStr, mStr] = clean.replace(/[apm]/g, '').split(':');
            let h = parseInt(hStr);
            let m = mStr ? parseInt(mStr) : 0;
            if (isPm && h < 12) h += 12;
            if (isAm && h === 12) h = 0;
            return h * 60 + m;
          };

          const [lStartStr, lEndStr] = lunchHours.split('-');
          const lStartMin = parseToMin(lStartStr);
          const lEndMin = parseToMin(lEndStr);

          const [h, min] = newTime.split(':').map(Number);
          const apptStartMin = h * 60 + min;
          const totalDur = effectiveSimultaneous
            ? Math.max(...computedServiceSchedule.map(s => (s.offsetMin || 0) + (s.duracion_min || 60)), 60)
            : finalServices.reduce((acc, s) => acc + (s.duracion_min || 60), 0);
          const apptEndMin = apptStartMin + totalDur;

          // Si hay solapamiento
          if (apptStartMin < lEndMin && apptEndMin > lStartMin) {
            const msg = `El horario seleccionado (${newTime}) coincide con el horario de almuerzo del equipo (${lunchHours}).`;
            setScheduleWarning({
              title: 'Horario de Almuerzo',
              message: msg,
              onConfirm: () => {
                handleNewApptSubmit(undefined, true);
              }
            });
            return;
          }
        } catch (e) {
          console.warn('Error validando hora de almuerzo:', e);
        }
      }
    }

    const assignedStaffId = formStaffId ? parseInt(formStaffId) : null;
    const finalServicesWithStaff = finalServices.map(s => ({
      ...s,
      staff_id: s.staff_id || assignedStaffId,
    }));

    setIsSubmitting(true);
    try {
      const hoyDateObj = new Date();
      const hoyCheckStr = `${hoyDateObj.getFullYear()}-${String(hoyDateObj.getMonth() + 1).padStart(2, '0')}-${String(hoyDateObj.getDate()).padStart(2, '0')}`;
      const isPastOrAttended = Boolean(
        isAlreadyAttended ||
        (newDate && newDate < hoyCheckStr) ||
        (newDate === hoyCheckStr && newTime && (() => {
          try {
            const [h, m] = newTime.split(':').map(Number);
            return (h * 60 + m) < (hoyDateObj.getHours() * 60 + hoyDateObj.getMinutes() - 5);
          } catch { return false; }
        })())
      );
      const finalEstado = isPastOrAttended ? pastResolutionStatus : 'Pendiente';

      // 1. Cita Principal (Cliente 1) — con soporte de olas por especialista para evitar auto-colisión
      let result: any = { ids: [], citas_creadas: 0, duracion_total_min: 0 };
      const hasStaggeredParallelWaves = effectiveSimultaneous && computedServiceSchedule.some(s => (s.offsetMin || 0) > 0);

      if (!hasStaggeredParallelWaves) {
        result = await (appointmentsApi as any).createMultiple({
          clienteId:   parseInt(formClient),
          nombre:      client.nombre,
          fechaInicio: startTime,
          origenCita:  formOrigenCita,
          servicios:   finalServicesWithStaff,
          adelantoTotal: Number(formAdelanto) || 0,
          estado:      finalEstado,
          esSimultaneo: effectiveSimultaneous,
          permitirSobrecupo: allowSingleOverbook,
        });
      } else {
        // Caso híbrido: hay servicios en paralelo entre distintas especialistas, pero una misma especialista tiene 2+ servicios encadenados
        const wavesMap = new Map<number, any[]>();
        computedServiceSchedule.forEach((slot, idx) => {
          const off = slot.offsetMin || 0;
          if (!wavesMap.has(off)) wavesMap.set(off, []);
          wavesMap.get(off)!.push(finalServicesWithStaff[idx]);
        });
        const sortedOffsets = Array.from(wavesMap.keys()).sort((a, b) => a - b);
        const baseStartMs = localDate.getTime();
        const combinedIds: any[] = [];
        let totalCitasCreated = 0;

        for (let wIdx = 0; wIdx < sortedOffsets.length; wIdx++) {
          const offMin = sortedOffsets[wIdx];
          const waveServices = wavesMap.get(offMin) || [];
          const waveStartIso = new Date(baseStartMs + offMin * 60000).toISOString();
          const waveRes = await (appointmentsApi as any).createMultiple({
            clienteId:   parseInt(formClient),
            nombre:      client.nombre,
            fechaInicio: waveStartIso,
            origenCita:  formOrigenCita,
            servicios:   waveServices,
            adelantoTotal: wIdx === 0 ? (Number(formAdelanto) || 0) : 0,
            estado:      finalEstado,
            esSimultaneo: waveServices.length > 1,
            permitirSobrecupo: allowSingleOverbook,
          });
          if (waveRes?.ids && Array.isArray(waveRes.ids)) {
            combinedIds.push(...waveRes.ids.map((item: any) => ({ ...item, _offsetMin: offMin })));
          }
          totalCitasCreated += (waveRes?.citas_creadas || waveServices.length);
        }
        const totalSpanMin = Math.max(...computedServiceSchedule.map(s => (s.offsetMin || 0) + (s.duracion_min || 60)), 60);
        result = {
          ids: combinedIds,
          citas_creadas: totalCitasCreated,
          duracion_total_min: totalSpanMin,
        };
      }

      let addedCitasCount = result.citas_creadas || 1;
      let duoResult: any = null;

      // 2. Si se activó Cita Dúo, agendar al Cliente 2 en simultáneo
      if (isDuoBooking && duoClientObj) {
        const rawDuoServices = duoSelectedServices.length > 0 ? duoSelectedServices : finalServices;
        const duoServicesToBook = rawDuoServices.map(s => ({
          ...s,
          staff_id: s.staff_id || assignedStaffId,
        }));
        try {
          duoResult = await (appointmentsApi as any).createMultiple({
            clienteId:   parseInt(duoClient),
            nombre:      duoClientObj.nombre,
            fechaInicio: startTime,
            origenCita:  formOrigenCita,
            servicios:   duoServicesToBook,
            adelantoTotal: 0,
            estado:      finalEstado,
            esSimultaneo: effectiveSimultaneous,
            permitirSobrecupo: allowSingleOverbook,
          });
          addedCitasCount += (duoResult.citas_creadas || 1);
        } catch (duoErr: any) {
          console.error('Error al agendar cita dúo en paralelo:', duoErr);
          throw duoErr;
        }
      }

      setFormSuccess(
        isDuoBooking && duoClientObj
          ? `👥 ¡Citas en paralelo agendadas exitosamente para ${client.nombre.split(' ')[0]} y ${duoClientObj.nombre.split(' ')[0]}!`
          : effectiveSimultaneous
            ? `⚡ ${result.citas_creadas} servicios agendados en simultáneo — ${result.duracion_total_min} min en total`
            : `✅ ${result.citas_creadas} cita(s) agendada(s) — ${result.duracion_total_min} min en total`
      );

      const allNewAppointments: Appointment[] = [];

      const isCompletada = finalEstado === 'Completada';

      // Mapear citas creadas del Cliente 1 para visualización instantánea
      if (result.ids && Array.isArray(result.ids)) {
        let currentStartTime = new Date(`${newDate}T${newTime}:00`).getTime();
        const initialStart = currentStartTime;
        result.ids.forEach((citaInfo: any, idx: number) => {
          const durMin = citaInfo.duracion_min || 60;
          const schedSlot = computedServiceSchedule[idx];
          const thisApptStartMs = schedSlot?.startMs
            ? schedSlot.startMs
            : (effectiveSimultaneous ? initialStart + (citaInfo._offsetMin || 0) * 60000 : currentStartTime);
          const appt: Appointment = {
            id: citaInfo.id,
            fecha: new Date(thisApptStartMs).toISOString(),
            cliente_id: parseInt(formClient),
            nombre_cliente: client.nombre,
            servicio: citaInfo.servicio,
            precio: citaInfo.precio,
            estado: finalEstado,
            calificacion: 0,
            feedback_cliente: '',
            isAiGenerated: false,
          };
          if (isCompletada) {
            (appt as any).hora_fin = new Date(thisApptStartMs + durMin * 60000).toISOString();
          }
          (appt as any)._telefono = client.telefono || '';
          (appt as any)._nombreReal = client.nombre;
          const sId = citaInfo.staff_id || assignedStaffId;
          if (sId) (appt as any).staff_id = sId;
          allNewAppointments.push(appt);
          if (!effectiveSimultaneous) {
            currentStartTime += durMin * 60000;
          }
        });
      }

      // Mapear citas creadas del Cliente 2 (Dúo / Simultáneo) para visualización instantánea
      if (duoResult && duoResult.ids && Array.isArray(duoResult.ids) && duoClientObj) {
        let currentStartTimeDuo = new Date(`${newDate}T${newTime}:00`).getTime();
        duoResult.ids.forEach((citaInfo: any) => {
          const durMin = citaInfo.duracion_min || 60;
          const apptDuo: Appointment = {
            id: citaInfo.id,
            fecha: new Date(currentStartTimeDuo).toISOString(),
            cliente_id: parseInt(duoClient),
            nombre_cliente: duoClientObj.nombre,
            servicio: citaInfo.servicio,
            precio: citaInfo.precio,
            estado: finalEstado,
            calificacion: 0,
            feedback_cliente: '',
            isAiGenerated: false,
          };
          if (isCompletada) {
            (apptDuo as any).hora_fin = new Date(currentStartTimeDuo + durMin * 60000).toISOString();
          }
          (apptDuo as any)._telefono = duoClientObj.telefono || '';
          (apptDuo as any)._nombreReal = duoClientObj.nombre;
          const sId = citaInfo.staff_id || assignedStaffId;
          if (sId) (apptDuo as any).staff_id = sId;
          allNewAppointments.push(apptDuo);
          currentStartTimeDuo += durMin * 60000;
        });
      }

      if (allNewAppointments.length > 0) {
        // Añadir a la lista pendiente para que se muestren inmediatamente en la lista de citas
        setPendingNewAppointments(prev => [...prev, ...allNewAppointments]);
        // Invalidar caché y forzar refresco del dashboard
        dashboard.invalidateCache();
        refreshDashboard(true);
      }

      setTimeout(() => {
        setIsNewApptModalOpen(false);
        setNewDate(''); setNewTime(''); setFormClient(''); setClientSearch('');
        setIsDuoBooking(false); setDuoClient(''); setDuoClientSearch(''); setDuoSelectedServices([]);
        setIsSimultaneousServices(false);
        setAllowSingleOverbook(false);
        setSelectedServices([]); setVariablePriceInput(''); setVariablePricePendingSvc(null);
        setFormNotes(''); setFormStaffId(''); setFormCategoria('');
        setFormOrigenCita('organico'); setFormAdelanto('');
        setShowAdelantoField(false); setShowNotesField(false); setShowOrigenField(false);
        setIsAlreadyAttended(false); setPastResolutionStatus('Completada'); setFormSuccess(null);
      }, 1800);

    } catch (error: any) {
      const msg: string = error.message || '';
      let displayError = 'Error al agendar. Intenta de nuevo.';
      
      if (msg.includes('CLOSED_DAY')) {
        displayError = 'El negocio está cerrado en esa fecha u horario.';
      } else if (msg.includes('INACTIVE_STAFF')) {
        displayError = 'La especialista seleccionada no está activa actualmente.';
      } else if (msg.includes('STAFF_UNAVAILABLE')) {
        displayError = 'La especialista tiene un permiso o ausencia registrada para ese horario. Por favor elige otro horario.';
      } else if (msg.includes('STAFF_CONFLICT') || msg.includes('ya tiene una cita') || msg.includes('capacidad máxima')) {
        displayError = 'La especialista ya tiene cita en este horario. Puedes elegir otro horario o tocar "Agendar igual (solo esta cita)" para atender en paralelo sin cambiar tu disponibilidad online.';
      } else if (msg.includes('EXCEEDS_CLOSING_TIME')) {
        displayError = 'El tiempo total de los servicios excede el horario de cierre del negocio. Por favor elige un horario más temprano.';
      } else if (msg.includes('OUTSIDE_BUSINESS_HOURS')) {
        displayError = 'La hora seleccionada está fuera del horario de atención del negocio.';
      } else if (msg.includes('STAFF_CATEGORY_MISMATCH')) {
        displayError = 'La especialista seleccionada no atiende esta categoría de servicios.';
      } else if (msg) {
        displayError = msg;
      }

      setFormError(`⚠️ ${displayError}`);
      
      // Mostrar modal premium
      setErrorModalMsg(displayError);
      
    } finally {
      setIsSubmitting(false);
    }
  };


  // ===========================================
  // Handle Quick Action Status Updates
  // ===========================================
  const handleUpdateStatus = async (citaId: number, nuevoEstado: string, horaFin?: string) => {
    if (isUpdatingStatus) return;

    setIsUpdatingStatus(true);

    try {
      // Llamar a la API para actualizar el estado
      await appointmentsApi.updateStatus(citaId, nuevoEstado, horaFin || null);

      // Optimistic overlay: immediately reflect status change in UI
      setOptimisticOverlay(prev => ({ 
        ...prev, 
        [citaId]: { 
          ...prev[citaId], 
          estado: nuevoEstado,
          ...(horaFin ? { hora_fin: horaFin } as any : {})
        } 
      }));

      // Actualizar la cita seleccionada para reflejar el cambio
      if (selectedAppointment && selectedAppointment.id === citaId) {
        setSelectedAppointment({ 
          ...selectedAppointment, 
          estado: nuevoEstado,
          ...(horaFin ? { hora_fin: horaFin } as any : {})
        });
      }

      // ✅ Refrescar dashboard (clears overlay via useEffect when context data arrives)
      dashboard.invalidateCache();
      await refreshDashboard(true);

    } catch (error: any) {
      console.error('❌ Error al actualizar estado:', error);
      toast.error(`Error al actualizar el estado: ${error.message || 'Intenta de nuevo'}`);
    } finally {
      setIsUpdatingStatus(false);
    }
  };

  // ===========================================
  // Handle Quick Staff Assignment (inline from list)
  // ===========================================
  const handleQuickStaffAssign = async (citaId: number, staffId: number | null) => {
    try {
      // Llamar a la API para actualizar el staff_id
      await appointmentsApi.update(citaId, { staff_id: staffId } as any);

      // Optimistic overlay
      setOptimisticOverlay(prev => ({ ...prev, [citaId]: { ...prev[citaId], staff_id: staffId } as any }));

      // Actualizar la cita seleccionada si está abierta
      if (selectedAppointment && selectedAppointment.id === citaId) {
        setSelectedAppointment({ ...selectedAppointment, staff_id: staffId } as any);
      }
    } catch (error: any) {
      console.error('❌ Error al asignar staff:', error);
    }
  };

  // ===========================================
  // Handle Reschedule
  // ===========================================
  const handleReschedule = async () => {
    if (!selectedAppointment || !rescheduleDate || !rescheduleTime) return;

    setIsReschedulingSubmitting(true);

    try {
      const newStartTime = `${rescheduleDate}T${rescheduleTime}:00`;

      // Llamar a API para actualizar (por ahora solo actualizamos localmente)
      // await appointmentsApi.reschedule(selectedAppointment.id, newStartTime);

      // Optimistic overlay: update date locally until context refreshes
      setOptimisticOverlay(prev => ({ ...prev, [selectedAppointment.id]: { ...prev[selectedAppointment.id], fecha: newStartTime } }));

      // Actualizar la cita seleccionada
      setSelectedAppointment({ ...selectedAppointment, fecha: newStartTime });

      // Cerrar formulario de reagendar
      setIsRescheduling(false);
      setRescheduleDate('');
      setRescheduleTime('');

    } catch (error: any) {
      console.error('❌ Error al reagendar:', error);
      toast.error(`Error al reagendar: ${error.message || 'Intenta de nuevo'}`);
    } finally {
      setIsReschedulingSubmitting(false);
    }
  };

  // Inicializar campos de edición cuando se abre el modo edición
  const handleStartEdit = () => {
    if (!selectedAppointment) return;

    // Parsear fecha y hora de la cita actual
    const fechaStr = selectedAppointment.fecha || '';
    let dateValue = '';
    let timeValue = '';

    if (fechaStr) {
      const date = new Date(fechaStr);
      dateValue = date.toISOString().split('T')[0];
      timeValue = date.toTimeString().slice(0, 5);
    }

    setEditDate(dateValue);
    setEditTime(timeValue);
    setEditService(selectedAppointment.servicio || '');
    setEditPrice(selectedAppointment.precio || 0);
    setEditAdelanto((selectedAppointment as any).monto_deposito ?? 0);
    setIsEditingAppointment(true);
  };

  // Guardar cambios de edición
  const handleSaveEdit = async () => {
    if (!selectedAppointment || !editDate || !editTime || !editService) return;

    setIsEditSubmitting(true);

    try {
      // FORZAR CONVERSIÓN LIMA -> UTC (Robusto)
      // "21:00 Lima" equivale a "02:00 UTC" del día siguiente.
      // UTC = Lima + 5 horas.
      const [y, m, d] = editDate.split('-').map(Number);
      const [h, min] = editTime.split(':').map(Number);

      // Creamos timestamp asumiendo que los números ingresados fueran UTC
      const baseTimestamp = Date.UTC(y, m - 1, d, h, min, 0);
      // Sumamos 5 horas para obtener el UTC real correspondiente a Lima
      const limaToUtcOffset = 5 * 60 * 60 * 1000;
      const utcDate = new Date(baseTimestamp + limaToUtcOffset);

      const newDateTime = utcDate.toISOString(); // Ejemplo: "...T02:00:00.000Z"

      const numPrice = Number(editPrice);
      const numAdelanto = Number(editAdelanto);

      // Llamar a API para actualizar
      const response = await appointmentsApi.update(selectedAppointment.id, {
        nueva_fecha: newDateTime,
        nuevo_servicio: editService,
        nuevo_precio: numPrice,
        nuevo_estado: selectedAppointment.estado,
        staff_id: selectedAppointment.staff_id,
        monto_deposito: numAdelanto,
      });

      // Actualizar localmente
      const updatedAppointment = {
        ...selectedAppointment,
        fecha: newDateTime,
        servicio: editService,
        precio: numPrice,
        monto_deposito: numAdelanto,
        requiere_deposito: numAdelanto > 0,
      };

      // Optimistic overlay until context refresh arrives
      setOptimisticOverlay(prev => ({
        ...prev,
        [selectedAppointment.id]: {
          ...prev[selectedAppointment.id],
          fecha: newDateTime,
          servicio: editService,
          precio: numPrice,
          monto_deposito: numAdelanto,
          requiere_deposito: numAdelanto > 0,
        } as any
      }));

      // Actualizar la cita seleccionada para que el modal refleje cambio inmediato
      setSelectedAppointment(updatedAppointment);

      // FORCE REFRESH: Invalidar caché GLOBAL del dashboard para que al recargar vengan datos nuevos
      dashboard.invalidateCache();
      // ✅ Refrescar dashboard en tiempo real
      await refreshDashboard(true);

      // Cerrar formulario de edición
      setIsEditingAppointment(false);
      setEditDate('');
      setEditTime('');
      setEditService('');
      setEditPrice(0);
      setEditAdelanto(0);

      // Mostrar éxito (toast o alert si no hay toast)
      // alert('Cita actualizada correctamente'); // Opcional, mejor usar UI no intrusiva

    } catch (error: any) {
      console.error('❌ Error al actualizar cita:', error);
      toast.error(`Error al actualizar: ${error.message || 'Intenta de nuevo'}`);
    } finally {
      setIsEditSubmitting(false);
    }
  };

  // Cancelar edición
  const handleCancelEdit = () => {
    setIsEditingAppointment(false);
    setEditDate('');
    setEditTime('');
    setEditService('');
    setEditPrice(0);
    setEditAdelanto(0);
  };

  // Guardar Quick Price
  const handleQuickPriceSave = async () => {
    if (!selectedAppointment) return;
    setIsQuickPriceSubmitting(true);
    try {
      const newPrice = Number(quickPriceValue);
      // Llamar a API para actualizar
      await appointmentsApi.update(selectedAppointment.id, {
        nuevo_precio: newPrice,
        nuevo_estado: selectedAppointment.estado,
        staff_id: selectedAppointment.staff_id,
        nueva_fecha: selectedAppointment.fecha,
        nuevo_servicio: selectedAppointment.servicio
      });

      // Optimistic overlay
      const updatedAppointment = { ...selectedAppointment, precio: newPrice };
      setOptimisticOverlay(prev => ({ ...prev, [selectedAppointment.id]: { ...prev[selectedAppointment.id], precio: newPrice } }));
      setSelectedAppointment(updatedAppointment);
      setIsEditingQuickPrice(false);

      dashboard.invalidateCache();
      await refreshDashboard(true);
    } catch (error: any) {
      console.error('❌ Error al actualizar precio:', error);
      toast.error(`Error al actualizar el precio: ${error.message || 'Intenta de nuevo'}`);
    } finally {
      setIsQuickPriceSubmitting(false);
    }
  };

  // ===========================================
  // Handle Delete Appointment
  // ===========================================
  const handleDeleteAppointment = async () => {
    if (!selectedAppointment) return;
    setIsDeleteSubmitting(true);
    try {
      await (appointmentsApi as any).delete(selectedAppointment.id);

      // Remove from pending and overlay; context will confirm on refresh
      const deletedId = selectedAppointment.id;
      setPendingNewAppointments(prev => prev.filter(a => a.id !== deletedId));
      setOptimisticOverlay(prev => { const n = { ...prev }; delete n[deletedId]; return n; });

      // Close modals
      setShowDeleteConfirm(false);
      setSelectedAppointment(null);
      setIsRescheduling(false);
      setRescheduleDate('');
      setRescheduleTime('');
      setIsEditingQuickPrice(false);
      setQuickPriceValue(0);

      // Refresh dashboard (will remove deleted item from context)
      dashboard.invalidateCache();
      await refreshDashboard(true);
    } catch (error: any) {
      console.error('❌ Error al eliminar cita:', error);
      toast.error(`Error al eliminar la cita: ${error.message || 'Intenta de nuevo'}`);
    } finally {
      setIsDeleteSubmitting(false);
    }
  };

  // ===========================================
  // Handle Quick Client Creation (replaces native prompt)
  // ===========================================
  const handleQuickClientSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickClientModal || quickClientModal.isSubmitting) return;
    const trimmedName = quickClientModal.name.trim();
    if (!trimmedName) {
      toast.error('Ingresa el nombre del cliente');
      return;
    }
    const trimmedPhone = quickClientModal.phone.trim();

    if (quickClientModal.mode === 'primary') {
      setQuickClientModal(prev => (prev ? { ...prev, isSubmitting: true } : null));
      let finalId = Date.now();
      try {
        const currentBizId = businessId || localStorage.getItem('korat_business_id');
        if (currentBizId) {
          const { data: inserted } = await supabase
            .from('Clientes')
            .insert([{
              business_id: currentBizId,
              nombre: trimmedName,
              telefono: trimmedPhone || null,
              total_visitas: 1,
              categoria: 'Nuevo',
              fiabilidad_score: 100
            }])
            .select('id')
            .single();
          if (inserted?.id) finalId = inserted.id;
        }
      } catch (err) {
        console.warn('Error guardando cliente rápido en BD:', err);
      }
      const newClientObj = {
        id: finalId,
        nombre: trimmedName,
        telefono: trimmedPhone || undefined,
        total_visitas: 1,
        categoria: 'Nuevo',
        fiabilidad_score: 100
      };
      (clients as any).push(newClientObj);
      setFormClient(finalId.toString());
      setIsClientDropdownOpen(false);
      setClientSearch('');
      setFormError(null);
      setQuickClientModal(null);
      toast.success(`Cliente "${trimmedName}" agregado`);
    } else {
      const tempId = Date.now();
      const newObj = {
        id: tempId,
        nombre: trimmedName,
        telefono: trimmedPhone || undefined,
        total_visitas: 1,
        categoria: 'Nuevo',
        fiabilidad_score: 100
      };
      (clients as any).push(newObj);
      setDuoClient(tempId.toString());
      setIsDuoClientDropdownOpen(false);
      setDuoClientSearch('');
      setQuickClientModal(null);
      toast.success(`Cliente 2 "${trimmedName}" agregado`);
    }
  };

  // ===========================================
  // Generate WhatsApp Reminder Message
  // ===========================================
  const generateWhatsAppMessage = (apt: Appointment) => {
    const clientName = getDisplayName(apt);
    const service = apt.servicio || 'servicio';
    const dateFormatted = formatDateTimeLima(apt.fecha);

    return `¡Hola ${clientName}! 👋\n\n` +
      `Te recordamos tu cita de *${service}* programada para:\n` +
      `📅 ${dateFormatted}\n\n` +
      `¡Te esperamos! 💅✨\n\n` +
      `Si necesitas cambiar tu cita, por favor contáctanos.`;
  };

  // ===========================================
  // Safety check para evitar renders con datos inválidos
  // ===========================================
  if (!Array.isArray(appointments)) {
    console.error('appointments no es un array válido:', appointments);
    return (
      <div className="flex items-center justify-center h-96 bg-white dark:bg-dark-card rounded-xl">
        <div className="text-center">
          <AlertCircle className="h-12 w-12 text-yellow-500 mx-auto mb-4" />
          <p className="text-gray-500 dark:text-gray-400">Error cargando datos. <button onClick={refresh} className="text-primary underline">Reintentar</button></p>
        </div>
      </div>
    );
  }

  // Timeslots para el panel multi-servicio del modal (conectado al motor inteligente por especialista)
  const serviceTimeslots = computedServiceSchedule;

  return (
    <div className={`overflow-x-hidden ${isFullScreen ? 'fixed inset-0 z-[100] bg-gray-50 dark:bg-dark-bg px-0 pt-2 pb-6 sm:p-6 flex flex-col gap-3 h-[100dvh]' : 'space-y-4 pb-24 sm:pb-4'}`}>
      {/* ─ HEADER ──────────────────────────── */}
      {calendarViewType === 'list' && (
        <div className="flex items-center justify-between gap-3 px-4 pt-4 sm:px-0 sm:pt-0">
          <div className="min-w-0">
            {/* Móvil: solo día + fecha corta. Desktop: full title */}
            <h1 className="text-xl sm:text-2xl font-extrabold text-gray-900 dark:text-white truncate">
              <span className="sm:hidden">Agenda — {new Date().toLocaleDateString(getCurrentLocale(), { day: 'numeric', month: 'short' })}</span>
              <span className="hidden sm:inline">Agenda — {new Date().toLocaleDateString(getCurrentLocale(), { weekday: 'long', day: 'numeric', month: 'long' })}</span>
            </h1>
            {loadError && (
              <p className="text-xs text-yellow-600 dark:text-yellow-400 flex items-center gap-1 mt-0.5">
                <AlertCircle size={12} />{loadError}
              </p>
            )}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {/* Botón Nueva Cita — visible en desktop */}
            <button
              onClick={() => {
                const d = new Date();
                setNewDate(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`);
                setIsNewApptModalOpen(true);
              }}
              className="hidden sm:flex items-center justify-center gap-1.5 rounded-2xl bg-gradient-to-r from-violet-600 via-purple-600 to-pink-500 px-4 py-2.5 text-sm font-bold text-white hover:opacity-95 active:scale-95 shadow-md shadow-violet-500/20 transition-all min-h-[44px] cursor-pointer"
            >
              <Plus size={20} />
              <span>{t('calendar.new_appointment', 'Nueva Cita')}</span>
            </button>
          </div>
        </div>
      )}

      {/* ── MÉTRICAS DEL DÍA — Strip compacto (sin DayCarousel/slots) ── */}
      {calendarViewType === 'list' && (
        <div className="mx-4 sm:mx-0 rounded-2xl border border-gray-100 bg-white px-4 py-3 shadow-sm dark:border-dark-border dark:bg-dark-card">
          <DailyMetricsBar
            appointments={appointments}
            allAppointments={appointments}
            selectedDate={new Date(quickBookDate + 'T00:00:00')}
            staff={staffList}
            businessHours={businessHours}
            closedDays={closedDays}
          />
        </div>
      )}

      {/* VIEW TOGGLE & TABS */}
      <div className="flex flex-col gap-2.5 px-4 sm:px-0">
        <div className="flex items-center gap-1.5 w-full">
          {/* ── View Type Toggle: Lista / Mensual (+ Staff solo si tiene acceso) ─ */}
          {(() => {
            const viewOptions = ([
              { view: 'list' as const,    label: t('calendar.view_list', 'Lista'),   icon: <List size={16} />,         featureKey: null },
              { view: 'monthly' as const, label: t('calendar.view_month', 'Mensual'), icon: <Grid3X3 size={16} />,      featureKey: null },
              { view: 'columns' as const, label: t('calendar.view_staff', 'Staff'),   icon: <CalendarIcon size={16} />, featureKey: 'staff' },
            ] as const).filter(o => !o.featureKey || hasSaaSFeature('agenda', o.featureKey));

            return (
              <div className={`flex-1 grid ${viewOptions.length === 3 ? 'grid-cols-3' : 'grid-cols-2'} gap-1 bg-gray-100 dark:bg-gray-800/80 rounded-2xl p-1 h-[46px] sm:h-[52px]`}>
                {viewOptions.map(({ view, label, icon }) => {
                  const active = calendarViewType === view;
                  return (
                    <button
                      key={view}
                      onClick={() => {
                        setCalendarViewType(view);
                        localStorage.setItem('korat_calendar_view', view);
                      }}
                      title={label}
                      className={`
                        flex items-center justify-center gap-1.5 h-full rounded-xl text-xs font-bold
                        transition-all duration-200 active:scale-95 min-h-[38px]
                        ${active
                          ? 'bg-white dark:bg-dark-card text-gray-900 dark:text-white shadow-sm'
                          : 'text-gray-500 dark:text-gray-400'
                        }
                      `}
                    >
                      <span className={active ? 'text-primary' : ''}>
                        {icon}
                      </span>
                      <span className="text-xs sm:text-[11px] md:text-sm">{label}</span>
                    </button>
                  );
                })}
              </div>
            );
          })()}

          {/* Acciones Rápidas (Fullscreen & Refresh) */}
          <div className="flex gap-1.5 h-[46px] sm:h-[52px]">
            <button
              onClick={() => setIsFullScreen(!isFullScreen)}
              className="flex items-center justify-center aspect-square h-full rounded-2xl border border-gray-200 bg-white text-gray-500 hover:bg-gray-50 dark:border-dark-border dark:bg-dark-card dark:text-gray-300 active:scale-95 transition-all shadow-sm min-w-[44px]"
              title={isFullScreen ? "Salir de pantalla completa" : "Pantalla completa"}
              aria-label={isFullScreen ? "Salir de pantalla completa" : "Pantalla completa"}
            >
              {isFullScreen ? <Minimize size={18} /> : <Maximize size={18} />}
            </button>
            <button
              onClick={refresh}
              disabled={isLoading}
              className="flex items-center justify-center aspect-square h-full rounded-2xl border border-gray-200 bg-white text-gray-500 hover:bg-gray-50 dark:border-dark-border dark:bg-dark-card dark:text-gray-300 active:scale-95 transition-all shadow-sm disabled:opacity-50 min-w-[44px]"
              title="Actualizar agenda"
              aria-label="Actualizar agenda"
            >
              <RefreshCw size={18} className={isLoading ? 'animate-spin' : ''} />
            </button>
          </div>
        </div>

        {/* SMART TRIGGER: ANTI NO-SHOW RECORDATORIOS POR WHATSAPP - Solo para cuentas Free */}
        {!isPro && !isCalBannerDismissed && (
          <AnimatePresence>
            <motion.div
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, height: 0, marginBottom: 0, overflow: 'hidden' }}
              transition={{ duration: 0.25 }}
              className="mx-4 sm:mx-0 p-3 rounded-2xl bg-gradient-to-r from-pink-500/10 via-purple-500/10 to-pink-500/5 border border-pink-500/20 flex flex-col sm:flex-row items-center justify-between gap-3 shadow-xs relative group"
            >
              <div className="flex items-center gap-2.5 pr-6 sm:pr-0">
                <span className="p-2 rounded-xl bg-pink-500/15 text-pink-600 dark:text-pink-400 text-base shrink-0">⚡</span>
                <div>
                  <p className="text-xs font-black text-gray-900 dark:text-white">
                    ¿Cansada de que tus clientas no asistan a su cita?
                  </p>
                  <p className="text-[11px] text-gray-500 dark:text-gray-400">
                    Activa los Recordatorios Automáticos por WhatsApp 24h y 3h antes con confirmación directa.
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 w-full sm:w-auto">
                <button
                  type="button"
                  onClick={() => {
                    setUpgradeModalContext('recordatorios_whatsapp');
                    setIsUpgradeModalOpen(true);
                  }}
                  className="flex-1 sm:flex-none shrink-0 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-gradient-to-r from-pink-600 to-purple-600 hover:from-pink-700 hover:to-purple-700 text-white font-bold text-xs shadow-md shadow-pink-500/20 transition-all cursor-pointer active:scale-95 text-center"
                >
                  <Sparkles size={13} />
                  <span>Activar en Plan PRO</span>
                  <ChevronRight size={13} />
                </button>
                <button
                  type="button"
                  onClick={handleDismissCalBanner}
                  className="p-1.5 rounded-xl text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 hover:bg-black/5 dark:hover:bg-white/10 transition-all cursor-pointer shrink-0"
                  title="Cerrar aviso"
                  aria-label="Cerrar aviso"
                >
                  <X size={15} />
                </button>
              </div>
            </motion.div>
          </AnimatePresence>
        )}

        {/* List View Tabs (Upcoming/History) */}
        {calendarViewType === 'list' && (
          <div className="flex gap-2">
            <button
              onClick={() => setViewMode('upcoming')}
              className={`flex-1 flex items-center justify-center gap-2 px-3 py-2.5 text-xs sm:text-sm font-bold rounded-xl transition-all active:scale-95 min-h-[44px] ${viewMode === 'upcoming'
                ? 'btn-primary text-white shadow-md shadow-brand/20'
                : 'bg-white dark:bg-dark-card text-gray-500 dark:text-gray-400 border border-gray-200 dark:border-dark-border hover:border-primary/40'
                }`}
            >
              <CalendarIcon size={15} />
              {t('calendar.upcoming', 'Próximas')}
              <span className={`rounded-full px-2 py-0 text-[10px] font-black ${viewMode === 'upcoming' ? 'bg-white/25 text-white' : 'bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-300'
                }`}>
                {(() => {
                  return appointments.filter(a => {
                    const estado = (a.estado || '').toLowerCase();
                    const isFinalState = estado === 'completada' || estado === 'cancelada' || estado === 'no-show' || estado === 'reagendada';
                    return !isFinalState;
                  }).length;
                })()}
              </span>
            </button>
            <button
              onClick={() => setViewMode('history')}
              className={`flex-1 flex items-center justify-center gap-2 px-3 py-2.5 text-xs sm:text-sm font-bold rounded-xl transition-all active:scale-95 min-h-[44px] ${viewMode === 'history'
                ? 'bg-gradient-to-r from-gray-700 to-gray-900 text-white shadow-md shadow-gray-900/20 dark:from-gray-600 dark:to-gray-800'
                : 'bg-white dark:bg-dark-card text-gray-500 dark:text-gray-400 border border-gray-200 dark:border-dark-border hover:border-gray-400'
                }`}
            >
              <History size={15} />
              {t('calendar.history', 'Historial')}
            </button>
          </div>
        )}
      </div>

      {/* STAFF FILTER TABS (only in monthly view) */}
      {calendarViewType === 'monthly' && (
        <div className="mx-4 sm:mx-0 rounded-2xl bg-white px-3 py-3 shadow-sm dark:bg-dark-card border border-gray-100 dark:border-dark-border overflow-hidden">
          <StaffFilterTabs
            selected={staffFilter}
            onChange={(esp) => setStaffFilter(esp)}
            counts={{
              todos: appointments.filter(a => a.estado !== 'Cancelada' && a.estado !== 'No-Show').length,
              manos: appointments.filter(a => (a.categoria || '').toLowerCase() === 'manos').length,
              pies: appointments.filter(a => (a.categoria || '').toLowerCase() === 'pies').length,
              pestañas: appointments.filter(a => (a.categoria || '').toLowerCase() === 'pestañas').length,
              rostro: appointments.filter(a => (a.categoria || '').toLowerCase() === 'rostro').length,
              cabello: appointments.filter(a => (a.categoria || '').toLowerCase() === 'cabello').length,
              multi: appointments.filter(a => (a.categoria || '').toLowerCase() === 'multi').length,
            }}
            showCounts={true}
          />
        </div>
      )}

      {/* MONTHLY CALENDAR VIEW */}
      {calendarViewType === 'monthly' && (
        <MonthlyCalendarView
          appointments={appointments}
          closedDays={closedDays}
          selectedEspecialidad={staffFilter}
          onSelectDate={(date) => {
             // Sync selection
          }}
          onCreateAppointment={(date) => {
            setNewDate(date);
            setNewTime('');
            setFormError(null);
            setFormSuccess(null);
            setIsNewApptModalOpen(true);
          }}
          onSelectAppointment={(apt) => setSelectedAppointment(apt)}
        />
      )}

      {/* STAFF COLUMNS VIEW */}
      {calendarViewType === 'columns' && (
        <StaffColumnsView
          date={quickBookDate}
          appointments={appointments.filter(apt => {
            if (staffFilter === 'todos') return true;
            return (apt.categoria || '').toLowerCase() === staffFilter;
          }).map(apt => ({
            ...apt,
            hora: apt.fecha ? getTimeInLima(apt.fecha) : '',
            cliente_nombre: getDisplayName(apt)
          }))}
          staff={staffList}
          businessHours={businessHours}
          lunchHours={lunchHours}
          closedDays={closedDays}
          onCreateAppointment={(time, staffId) => {
            // Pre-fill form data
            setNewTime(time);
            setNewDate(typeof quickBookDate === 'string' ? quickBookDate : quickBookDate.toISOString().split('T')[0]);
            if (staffId) setFormStaffId(staffId.toString());
            // Open standard modal
            setIsNewApptModalOpen(true);
          }}
          onSelectAppointment={(apt) => setSelectedAppointment(apt as any)}
          onDateChange={(date) => setQuickBookDate(date)}
        />
      )}

      {/* BANNER SUTIL: Citas pasadas por verificar asistencia (Mobile-First) */}
      <UnclosedAppointmentsBanner
        appointments={appointments}
        onUpdateStatus={handleUpdateStatus}
        isUpdatingStatus={isUpdatingStatus}
      />

      {/* LIST VIEW - FILTERS (only in list mode) */}
      {calendarViewType === 'list' && (
        <div className="mx-4 sm:mx-0 flex flex-col gap-2.5 rounded-2xl bg-white p-3 shadow-sm sm:flex-row sm:items-center dark:bg-dark-card border border-gray-100 dark:border-dark-border">
          <div className="relative flex-1">
            <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
            <input
              type="text"
              placeholder="Buscar por cliente o servicio..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full rounded-xl bg-gray-50 py-2.5 pl-10 pr-4 text-sm outline-none focus:ring-2 focus:ring-primary/50 dark:bg-dark-bg dark:text-white min-h-[44px]"
            />
          </div>
          <div className="flex items-center gap-2 overflow-x-auto pb-1 sm:pb-0 scrollbar-hide">
            <div className="flex items-center shrink-0 text-gray-400 pl-1">
              <ListFilter size={16} />
            </div>
            <select
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value)}
              className="rounded-xl bg-gray-50 px-3 py-2.5 text-xs sm:text-sm outline-none focus:ring-2 focus:ring-primary/50 dark:bg-dark-bg dark:text-white cursor-pointer min-w-[140px] min-h-[44px]"
            >
              <option value="Todos">{t('common.all', 'Todos')} {t('common.status', 'Estados')}</option>
              {Object.keys(STATUS_LABELS).map(key => (
                <option key={key} value={key}>{STATUS_LABELS[key]}</option>
              ))}
            </select>
            <select
              value={filterService}
              onChange={(e) => setFilterService(e.target.value)}
              className="rounded-xl bg-gray-50 px-3 py-2.5 text-xs sm:text-sm outline-none focus:ring-2 focus:ring-primary/50 dark:bg-dark-bg dark:text-white cursor-pointer min-w-[150px] min-h-[44px]"
            >
              <option value="Todos">{t('common.all', 'Todos')} {t('calendar.service', 'Servicios')}</option>
              {services.map(s => <option key={s.id} value={s.name}>{s.name}</option>)}
            </select>
          </div>
        </div>
      )}

      {/* APPOINTMENT LIST (only in list mode) */}
      {calendarViewType === 'list' && (
        <div className="space-y-6 px-4 sm:px-0">
          {isLoading ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-gray-100 dark:border-dark-border bg-white dark:bg-dark-card py-16">
              <Loader2 className="h-8 w-8 animate-spin text-primary mb-3" />
              <span className="text-sm text-gray-500 dark:text-gray-400 font-medium">Cargando citas...</span>
            </div>
          ) : Object.keys(groupedAppointments).length > 0 ? (
            Object.keys(groupedAppointments).map(dateKey => {
              const label = getDateHeaderLabel(dateKey);
              const isTodayLabel = label === 'HOY';

              return (
                <div key={dateKey} className="animate-in fade-in slide-in-from-bottom-2 duration-300">
                  {/* DATE HEADER — sutil, estilo iOS */}
                  <div className="sticky top-0 z-10 flex items-center gap-2 py-1.5 bg-gray-50/95 dark:bg-dark-bg/95 backdrop-blur-sm mb-2">
                    <span className={`text-xs font-black tracking-widest uppercase px-2.5 py-1 rounded-lg ${isTodayLabel
                      ? 'bg-primary text-white'
                      : 'text-gray-500 dark:text-gray-400'
                      }`}>
                      {label}
                    </span>
                    <div className="h-px flex-1 bg-gray-200/80 dark:bg-gray-700/60" />
                  </div>

                  <div className="flex flex-col gap-2">
                    {groupedAppointments[dateKey].map((apt) => {
                      const shield = getClientShield(apt);
                      const fechaApt = apt.fecha || '';
                      const timePart = fechaApt ? getTimeInLima(fechaApt) : '--:--';
                      const assignedStaff = staffList.find(s => s.id === (apt as any).staff_id);
                      // Color accent per category
                      const catNorm = (apt.categoria || apt.servicio || '').toLowerCase();
                      let accentColor = '#a855f7';
                      if (catNorm.includes('mano') || catNorm.includes('una')) accentColor = '#ec4899';
                      else if (catNorm.includes('pie') || catNorm.includes('pedicura')) accentColor = '#f97316';
                      else if (catNorm.includes('pestana') || catNorm.includes('ceja')) accentColor = '#8b5cf6';
                      else if (catNorm.includes('rostro') || catNorm.includes('facial')) accentColor = '#10b981';
                      else if (catNorm.includes('cabello') || catNorm.includes('corte')) accentColor = '#3b82f6';

                      return (
                        <div
                          key={apt.id}
                          className="group relative flex items-stretch overflow-hidden rounded-2xl bg-white dark:bg-dark-card border border-gray-100 dark:border-dark-border transition-all hover:shadow-md active:scale-[0.99] cursor-pointer"
                          onClick={() => setSelectedAppointment(apt)}
                          style={{ borderLeft: `3px solid ${accentColor}` }}
                        >
                          {/* LEFT: TIME BLOCK */}
                          <div className="flex flex-col items-center justify-center px-2.5 py-3 min-w-[52px] border-r border-gray-100 dark:border-dark-border bg-gray-50/40 dark:bg-white/[0.02]">
                            <span className="text-lg font-black text-gray-900 dark:text-white tabular-nums leading-none">{timePart.split(':')[0]}</span>
                            <span className="text-[11px] font-bold text-gray-400 leading-none">{timePart.split(':')[1]}</span>
                            {apt.isAiGenerated && (
                              <span className="mt-1 flex items-center gap-0.5 rounded bg-purple-100 dark:bg-purple-900/40 px-1 py-0.5 text-[8px] font-black text-purple-700 dark:text-purple-300">
                                <Bot size={7} /> IA
                              </span>
                            )}
                          </div>

                          {/* CENTER: INFO */}
                          <div className="flex-1 px-3 py-2.5 min-w-0">
                            <div className="flex items-center gap-2 mb-0.5">
                              <h3 className="font-bold text-gray-900 dark:text-white text-sm leading-tight flex-1 truncate">
                                {getDisplayName(apt)}
                              </h3>
                              {renderShield(shield)}
                            </div>
                            <p className="text-xs text-gray-500 dark:text-gray-400 truncate mb-1.5">
                              {apt.servicio}
                            </p>
                            <div className="flex items-center gap-1.5 flex-wrap">
                              {/* STATUS */}
                              <span className={`inline-flex items-center rounded-lg px-2 py-0.5 text-[10px] font-black uppercase tracking-wide ${STATUS_COLORS[apt.estado]}`}>
                                {STATUS_LABELS[apt.estado] || apt.estado}
                              </span>
                              {/* DEPOSIT BADGE */}
                              {(apt.requiere_deposito || (Number(apt.monto_deposito) > 0) || shield.level === 'Low') && (
                                <span className="inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[10px] font-black bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300 border border-rose-200/80 dark:border-rose-800/40">
                                  💳 Seña {Number(apt.monto_deposito) > 0 ? `S/ ${Number(apt.monto_deposito).toFixed(0)}` : '50%'}
                                </span>
                              )}
                              {/* STAFF */}
                              {assignedStaff ? (
                                <span className="inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[10px] font-bold bg-blue-50 dark:bg-blue-500/20 text-blue-700 dark:text-blue-400">
                                  👤 {assignedStaff.nombre.split(' ')[0]}
                                </span>
                              ) : (apt as any).categoria ? (
                                <span className="inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[10px] font-bold bg-amber-50 dark:bg-amber-500/20 text-amber-600 dark:text-amber-400">
                                  ⚠️ Sin asignar
                                </span>
                              ) : null}
                              {/* BADGE DE CITA SIMULTÁNEA / EN PARALELO */}
                              {(() => {
                                const currentStaffId = (apt as any).staff_id;
                                if (!currentStaffId || !apt.fecha) return null;
                                const aptTime = new Date(apt.fecha).getTime();
                                const aptDur = (apt as any).duracion_min || 60;
                                const aptEnd = aptTime + aptDur * 60000;

                                const isParallel = appointments.some(other => {
                                  if (other.id === apt.id) return false;
                                  if (other.estado === 'Cancelada' || other.estado === 'No-Show') return false;
                                  if ((other as any).staff_id !== currentStaffId) return false;
                                  const oTime = new Date(other.fecha).getTime();
                                  const oDur = (other as any).duracion_min || 60;
                                  const oEnd = oTime + oDur * 60000;
                                  return (aptTime < oEnd && aptEnd > oTime);
                                });

                                if (!isParallel) return null;
                                return (
                                  <span className="inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[10px] font-extrabold bg-indigo-50 text-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300 border border-indigo-200/80 dark:border-indigo-800/50" title="Atención simultánea con otra cita">
                                    <Users size={10} /> En paralelo
                                  </span>
                                );
                              })()}
                              {/* QUICK ASSIGN */}
                              {!(apt as any).staff_id && (apt as any).categoria && staffList.length > 0 && (
                                <select
                                  className="text-[10px] rounded-lg border border-gray-200 dark:border-dark-border bg-gray-50 dark:bg-dark-bg text-gray-700 dark:text-gray-300 px-1.5 py-0.5 cursor-pointer hover:border-primary focus:ring-1 focus:ring-primary focus:outline-none"
                                  defaultValue=""
                                  onClick={e => e.stopPropagation()}
                                  onChange={(e) => {
                                    e.stopPropagation();
                                    const staffId = e.target.value ? parseInt(e.target.value) : null;
                                    handleQuickStaffAssign(apt.id, staffId);
                                  }}
                                >
                                  <option value="">Asignar...</option>
                                  {staffList.map(s => (
                                    <option key={s.id} value={s.id}>{s.nombre}</option>
                                  ))}
                                </select>
                              )}
                            </div>
                          </div>

                          {/* RIGHT: PRICE + ARROW */}
                          <div className="flex flex-col items-end justify-between px-3 py-2.5 min-w-[64px]">
                            <span className="text-sm font-black text-gray-900 dark:text-white whitespace-nowrap">
                              S/ {(apt.precio || 0).toFixed(0)}
                            </span>
                            <ChevronRight size={15} className="text-gray-300 dark:text-gray-600 group-hover:text-primary group-hover:translate-x-0.5 transition-all" />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })
          ) : (
            <div className="flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-gray-200 dark:border-gray-700 py-16 text-center">
              <div className="mb-4 w-16 h-16 rounded-2xl bg-gradient-to-br from-gray-100 to-gray-200 dark:from-gray-800 dark:to-gray-700 flex items-center justify-center">
                <CalendarIcon className="h-8 w-8 text-gray-400" />
              </div>
              <h3 className="text-base font-bold text-gray-700 dark:text-gray-300">No hay citas {viewMode === 'history' ? 'en el historial' : 'próximas'}</h3>
              <p className="text-sm text-gray-400 mt-1">Intenta ajustar los filtros o crear una nueva cita.</p>
            </div>
          )}
        </div>
      )}

      {/* --- NEW APPOINTMENT MODAL --- */}
      {isNewApptModalOpen && (() => {
        // ── Smart emoji map for category names ──────────────────────────────
        const getCatEmoji = (nombre: string, existingEmoji?: string): string => {
          if (existingEmoji && existingEmoji !== '📁') return existingEmoji;
          const n = nombre.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
          if (n.includes('pestana') || n.includes('ceja') || n.includes('lash')) return '👁️';
          if (n.includes('mano') || n.includes('manicura') || n.includes('una')) return '💅';
          if (n.includes('pie') || n.includes('pedicura')) return '🦶';
          if (n.includes('rostro') || n.includes('facial') || n.includes('limpieza')) return '✨';
          if (n.includes('cabello') || n.includes('pelo') || n.includes('corte') || n.includes('tinte')) return '💇‍♀️';
          if (n.includes('masaje') || n.includes('spa') || n.includes('relaj')) return '💆‍♀️';
          if (n.includes('depilacion') || n.includes('cera')) return '🪒';
          if (n.includes('bronc') || n.includes('solar') || n.includes('bronceado')) return '☀️';
          if (n.includes('maquillaje') || n.includes('makeup')) return '💄';
          if (n.includes('multi')) return '🌟';
          return '💜';
        };

        // Helper para normalizar nombres largos y en mayúsculas a Title Case legible
        const formatCatDisplayName = (raw: string): string => {
          if (!raw) return '';
          const trimmed = raw.trim();
          // Casos conocidos con nombres muy largos
          const lower = trimmed.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
          if (lower.includes('limpieza') || lower.includes('tratamientos faciales') || lower.includes('facial')) {
            return 'Faciales';
          }
          if (lower.includes('micropigmentacion')) {
            return 'Micropigment.';
          }
          if (lower.includes('extensiones de pestana') || lower.includes('extensiones')) {
            return 'Ext. Pestañas';
          }
          if (lower.includes('blanqueamiento')) {
            return 'Blanqueamiento';
          }
          if (lower.includes('otros servicios')) {
            return 'Otros';
          }
          // Convertir de ALL CAPS a Title Case (ej: UÑAS -> Uñas, PEDICURA -> Pedicura)
          return trimmed.split(' ').map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(' ');
        };

        const getCatColor = (nombre: string): { bg: string; border: string; text: string; activeBg: string; activeBorder: string; activeText: string } => {
          const n = nombre.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
          if (n.includes('pestana') || n.includes('ceja') || n.includes('lash'))
            return { bg: 'bg-violet-50 dark:bg-violet-500/20', border: 'border-violet-200 dark:border-violet-500/30', text: 'text-violet-700 dark:text-violet-300', activeBg: 'bg-violet-500', activeBorder: 'border-violet-500', activeText: 'text-white' };
          if (n.includes('mano') || n.includes('manicura') || n.includes('una'))
            return { bg: 'bg-pink-50 dark:bg-pink-500/20', border: 'border-pink-200 dark:border-pink-500/30', text: 'text-pink-700 dark:text-pink-300', activeBg: 'bg-pink-500', activeBorder: 'border-pink-500', activeText: 'text-white' };
          if (n.includes('pie') || n.includes('pedicura'))
            return { bg: 'bg-teal-50 dark:bg-teal-500/20', border: 'border-teal-200 dark:border-teal-500/30', text: 'text-teal-700 dark:text-teal-300', activeBg: 'bg-teal-500', activeBorder: 'border-teal-500', activeText: 'text-white' };
          if (n.includes('rostro') || n.includes('facial'))
            return { bg: 'bg-amber-50 dark:bg-amber-500/20', border: 'border-amber-200 dark:border-amber-500/30', text: 'text-amber-700 dark:text-amber-300', activeBg: 'bg-amber-500', activeBorder: 'border-amber-500', activeText: 'text-white' };
          if (n.includes('cabello') || n.includes('pelo') || n.includes('corte'))
            return { bg: 'bg-orange-50 dark:bg-orange-500/20', border: 'border-orange-200 dark:border-orange-500/30', text: 'text-orange-700 dark:text-orange-300', activeBg: 'bg-orange-500', activeBorder: 'border-orange-500', activeText: 'text-white' };
          if (n.includes('masaje') || n.includes('spa'))
            return { bg: 'bg-blue-50 dark:bg-blue-500/20', border: 'border-blue-200 dark:border-blue-500/30', text: 'text-blue-700 dark:text-blue-300', activeBg: 'bg-blue-500', activeBorder: 'border-blue-500', activeText: 'text-white' };
          return { bg: 'bg-purple-50 dark:bg-purple-500/20', border: 'border-purple-200 dark:border-purple-500/30', text: 'text-purple-700 dark:text-purple-300', activeBg: 'bg-purple-500', activeBorder: 'border-purple-500', activeText: 'text-white' };
        };

        // ── Staff initials avatar color ──────────────────────────────────────
        const getStaffColor = (idx: number): string => {
          const colors = ['bg-violet-500', 'bg-pink-500', 'bg-teal-500', 'bg-amber-500', 'bg-blue-500', 'bg-orange-500', 'bg-emerald-500', 'bg-rose-500'];
          return colors[idx % colors.length];
        };

        const filteredStaff = staffList.filter(s => {
          if (!formCategoria) return true;
          const staffCats = (s.cat_staff || s.especialidad || '')
            .split(',')
            .map((c: string) => c.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim())
            .filter(Boolean);
          const catFilter = formCategoria.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();

          // Si el staff tiene categorías específicas configuradas (más allá de multi/general),
          // deben coincidir con la categoría seleccionada (incluyendo sinónimos comunes)
          const specificCats = staffCats.filter(c => c !== 'multi' && c !== 'general');
          if (specificCats.length > 0) {
            return specificCats.some(c => {
              if (c === catFilter) return true;
              if ((catFilter.includes('una') || catFilter.includes('mano')) && (c.includes('una') || c.includes('mano'))) return true;
              if ((catFilter.includes('pie') || catFilter.includes('pedicura')) && (c.includes('pie') || c.includes('pedicura'))) return true;
              if ((catFilter.includes('pesta') || catFilter.includes('pestana')) && (c.includes('pesta') || c.includes('pestana'))) return true;
              if ((catFilter.includes('facial') || catFilter.includes('rostro') || catFilter.includes('limpieza')) && (c.includes('facial') || c.includes('rostro') || c.includes('limpieza'))) return true;
              if (catFilter.includes('ceja') && c.includes('ceja')) return true;
              if (catFilter.includes('depila') && c.includes('depila')) return true;
              if (catFilter.includes('cabello') && (c.includes('cabello') || c.includes('pelo'))) return true;
              return c.includes(catFilter) || catFilter.includes(c);
            });
          }

          return staffCats.includes('multi') || staffCats.includes('general') || staffCats.length === 0;
        });

        const filteredServices = services.filter(s => {
          if (!formCategoria) return true;
          const filterCat = formCategoria.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
          const sCat = (s.categoria || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();

          // If the service has an explicit categoria set, match STRICTLY — 'multi' only shows when no filter
          if (sCat) {
            return sCat === filterCat;
          }

          // Only use keyword inference when the service has NO categoria field at all
          const name = (s.name || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
          if (filterCat.includes('pestana')) return name.includes('pestana') || name.includes('cejas') || name.includes('extensiones') || name.includes('lifting') || name.includes('volumen') || name.includes('wispy') || name.includes('rimel') || name.includes('fox');
          if (filterCat.includes('mano') || filterCat.includes('unas')) return name.includes('mano') || name.includes('manicura') || name.includes('una') || name.includes('gel') || name.includes('acril') || name.includes('esmalt') || name.includes('rubber');
          if (filterCat.includes('pie') || filterCat.includes('pedicura')) return name.includes('pedicura') || name.includes('callo') || (name.includes('pie') && !name.includes('piel'));
          if (filterCat.includes('rostro') || filterCat.includes('facial')) return name.includes('rostro') || name.includes('facial') || name.includes('hidra');
          if (filterCat.includes('cabello') || filterCat.includes('peluqueria')) return name.includes('cabello') || name.includes('corte') || name.includes('tinte') || name.includes('mechas') || name.includes('botox') || name.includes('keratina') || name.includes('cauterizacion');
          return false;
        });

        const hoy = new Date();
        const manana = new Date(); manana.setDate(manana.getDate() + 1);
        const hoyStr = `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, '0')}-${String(hoy.getDate()).padStart(2, '0')}`;
        const mananaStr = `${manana.getFullYear()}-${String(manana.getMonth() + 1).padStart(2, '0')}-${String(manana.getDate()).padStart(2, '0')}`;
        const isTimeInPast = Boolean(
          (newDate && newDate < hoyStr) ||
          (newDate === hoyStr && newTime && (() => {
            try {
              const [h, m] = newTime.split(':').map(Number);
              const apptMin = h * 60 + m;
              const nowMin = hoy.getHours() * 60 + hoy.getMinutes();
              return apptMin < (nowMin - 5);
            } catch {
              return false;
            }
          })())
        );

        // Helper para evaluar el estado de atención de una fecha específica
        const getDayScheduleInfo = (dateStr: string) => {
          // Evaluar si es día cerrado registrado
          const closedDay = closedDays.find(cd => cd.fecha === dateStr);
          if (closedDay && closedDay.es_dia_completo) {
            return {
              isClosed: true,
              closedReason: 'Día cerrado por descanso o feriado',
              openMin: 0,
              endMin: 0,
              startStr: '',
              endStr: '',
              isSpecialHours: false
            };
          }

          // Parsear día de la semana sin sesgo de UTC
          const [y, m, d] = dateStr.split('-').map(Number);
          const dayOfWeek = new Date(y, m - 1, d).getDay(); // 0 = Domingo, 6 = Sábado, 1-5 = Lun-Vie
          const dayHours = dayOfWeek === 0 ? businessHours.sunday : dayOfWeek === 6 ? businessHours.saturday : businessHours.weekdays;

          if (dayHours.closed || (dayHours.start === 0 && dayHours.end === 0)) {
            const dn = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
            return {
              isClosed: true,
              closedReason: `Cerrado los ${dn[dayOfWeek]}s según Ajustes`,
              openMin: 0,
              endMin: 0,
              startStr: '',
              endStr: '',
              isSpecialHours: false
            };
          }

          return {
            isClosed: false,
            closedReason: '',
            openMin: dayHours.startMin || (dayHours.start * 60),
            endMin: dayHours.endMin || (dayHours.end * 60),
            startStr: `${String(dayHours.start).padStart(2, '0')}:00`,
            endStr: `${String(dayHours.end).padStart(2, '0')}:00`,
            isSpecialHours: !!(closedDay && closedDay.hora_inicio && closedDay.hora_fin),
            specialOpen: closedDay?.hora_inicio,
            specialClose: closedDay?.hora_fin
          };
        };

        // Generar los próximos 14 días para selección rápida estilo carrusel / app móvil
        const diasSiguientes = Array.from({ length: 14 }).map((_, i) => {
          const d = new Date();
          d.setDate(d.getDate() + i);
          const y = d.getFullYear();
          const m = String(d.getMonth() + 1).padStart(2, '0');
          const day = String(d.getDate()).padStart(2, '0');
          const val = `${y}-${m}-${day}`;
          
          let diaSemana = d.toLocaleDateString('es-PE', { weekday: 'short' }).replace('.', '');
          diaSemana = diaSemana.charAt(0).toUpperCase() + diaSemana.slice(1);
          const mes = d.toLocaleDateString('es-PE', { month: 'short' }).replace('.', '');
          const scheduleInfo = getDayScheduleInfo(val);

          return {
            val,
            numero: d.getDate(),
            diaSemana,
            mes,
            esHoy: i === 0,
            esManana: i === 1,
            label: i === 0 ? 'Hoy' : i === 1 ? 'Mañana' : diaSemana,
            isClosed: scheduleInfo.isClosed,
            closedReason: scheduleInfo.closedReason
          };
        });

        const selectedDaySchedule = getDayScheduleInfo(newDate);

        return (
          <BottomSheet
            isOpen={isNewApptModalOpen}
            onClose={() => { setIsNewApptModalOpen(false); setFormError(null); setFormSuccess(null); }}
            maxHeight="94dvh"
            centered={Boolean(formSuccess)}
            showCloseButton={false}
            noScroll={true}
          >
            <style>{`
              @keyframes fadeInField { from { opacity: 0; transform: translateY(8px) } to { opacity: 1; transform: translateY(0) } }
              @keyframes chipPop { from { opacity: 0; transform: scale(0.85) } to { opacity: 1; transform: scale(1) } }
              @keyframes dropdownSlide { from { opacity: 0; transform: translateY(-8px) } to { opacity: 1; transform: translateY(0) } }
              .field-fade-in { animation: fadeInField 0.25s ease-out both; }
              .cat-card { transition: all 0.18s cubic-bezier(0.34, 1.56, 0.64, 1); }
              .cat-card:hover:not(.cat-active) { transform: translateY(-2px) scale(1.02); }
              .cat-card.cat-active { transform: scale(1.03); }
              .staff-card { transition: all 0.18s cubic-bezier(0.34, 1.56, 0.64, 1); }
              .staff-card:hover:not(.staff-active) { transform: translateY(-1px); }
              .staff-card.staff-active { box-shadow: 0 4px 14px -2px rgba(139,92,246,0.35); }
              .svc-chip { transition: all 0.15s cubic-bezier(0.34, 1.56, 0.64, 1); animation: chipPop 0.2s ease-out both; }
              .svc-chip:hover:not(.svc-chip-active) { transform: translateY(-1px) scale(1.02); box-shadow: 0 4px 12px -2px rgba(0,0,0,0.12); }
              .svc-chip-active { transform: scale(1.04); }
              .client-dropdown { animation: dropdownSlide 0.18s ease-out both; }
            `}</style>

            <div className="flex flex-col w-full h-full" style={{ minHeight: 0 }}>

              {/* Header fijo — no scrolleable */}
              {!formSuccess ? (
                <div className="sticky top-0 z-10 flex-shrink-0 px-5 pt-5 pb-5 bg-gradient-to-br from-primary/8 via-primary/4 to-violet-500/5 dark:from-primary/15 dark:via-primary/8 dark:to-violet-500/5">
                  <div className="flex items-center justify-between mt-3">
                    <div className="flex items-center gap-3.5">
                      <div className="flex h-12 w-12 items-center justify-center rounded-2xl shadow-lg bg-[var(--color-brand)] text-white">
                        <CalendarClock size={22} className="text-white" />
                      </div>
                      <div>
                        <h2 id="nueva-cita-title" className="text-xl font-black text-gray-900 dark:text-white leading-tight tracking-tight">
                          Nueva Cita
                        </h2>
                        <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                          Completa los datos para agendar
                        </p>
                      </div>
                    </div>
                    <button
                      aria-label="Cerrar modal"
                      onClick={() => { setIsNewApptModalOpen(false); setFormError(null); setFormSuccess(null); }}
                      className="flex h-11 w-11 items-center justify-center rounded-2xl bg-white/80 dark:bg-dark-bg/80 text-gray-500 hover:bg-white hover:text-gray-700 dark:text-gray-400 dark:hover:bg-dark-border shadow-sm border border-gray-200/60 dark:border-dark-border/60 transition-all active:scale-90 backdrop-blur-sm"
                    >
                      <X size={18} />
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  aria-label="Cerrar modal"
                  onClick={() => { setIsNewApptModalOpen(false); setFormError(null); setFormSuccess(null); }}
                  className="absolute top-3.5 right-3.5 z-20 flex h-8 w-8 items-center justify-center rounded-full bg-gray-100/80 dark:bg-white/10 text-gray-500 hover:text-gray-700 dark:text-gray-400 transition-all active:scale-90 cursor-pointer"
                >
                  <X size={15} />
                </button>
              )}

              {/* ── Scrollable body ─────────────────────────────────────────── */}
              <div className="flex-1 overflow-y-auto overscroll-contain px-4 pt-5" style={{ WebkitOverflowScrolling: 'touch' as any }}>

                {/* Alerts */}
                {formError && (
                  <div className="mb-4 flex items-start gap-3 rounded-2xl bg-red-50 dark:bg-red-500/10 p-4 border border-red-100 dark:border-red-500/20 text-red-600 dark:text-red-400 text-sm animate-shake field-fade-in">
                    <AlertCircle size={18} className="shrink-0 mt-0.5" />
                    <div><strong className="block font-bold text-xs uppercase tracking-wide mb-0.5">Error</strong><p className="text-xs font-medium leading-relaxed">{formError}</p></div>
                  </div>
                )}

                {/* Clean centered confirmation on success */}
                {formSuccess && (
                  <div className="pt-7 pb-4 px-5 flex flex-col items-center justify-center text-center gap-3.5 animate-fade-in">
                    <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[var(--color-brand)] text-white shadow-md ring-8 ring-[var(--color-brand)]/10">
                      <Sparkles size={24} />
                    </div>
                    <div className="space-y-1">
                      <h2 id="nueva-cita-title" className="text-lg font-bold text-gray-900 dark:text-white tracking-tight">
                        ¡Cita Agendada!
                      </h2>
                      <p className="text-xs text-gray-500 dark:text-gray-400">
                        La cita se guardó exitosamente en tu agenda.
                      </p>
                    </div>
                  </div>
                )}

                {/* Hide entire form on success to show clean state */}
                {!formSuccess && (
                  <form onSubmit={handleNewApptSubmit} className="space-y-6 animate-fade-in" id="nueva-cita-form">

                    {/* ── Cliente (Selector Asistido con Slots Inteligentes) ──────────────── */}
                    {/* ── Cliente (Buscador Compacto con Dropdown Flotante) ──────────────── */}
                    <div className="field-fade-in relative z-[60]" style={{ animationDelay: '0.05s' }} ref={clientDropdownRef}>
                      <label htmlFor="client-search-input" className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                        <span className="text-base">👤</span> Cliente <span className="text-red-400">*</span>
                      </label>

                      {/* ESTADO SELECCIONADO (Fila compacta con Escudo Anti No-Show Accionable) */}
                      {formClient ? (() => {
                        const sel = clients.find(c => c.id.toString() === formClient);
                        const score = sel?.fiabilidad_score ?? 100;
                        const isRisk = score < 50;
                        const isCaution = score >= 50 && score < 80;

                        return (
                          <div className="space-y-2.5 animate-in fade-in duration-150">
                            {/* Fila principal del cliente seleccionado */}
                            <div className={`flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-2xl border transition-all ${
                              isRisk 
                                ? 'bg-rose-50/80 dark:bg-rose-950/20 border-rose-200 dark:border-rose-900/40 shadow-xs' 
                                : isCaution 
                                  ? 'bg-amber-50/80 dark:bg-amber-950/20 border-amber-200 dark:border-amber-900/40 shadow-xs' 
                                  : 'bg-violet-50/70 dark:bg-violet-950/30 border-primary/30 shadow-xs'
                            }`}>
                              <div className="flex items-center gap-2.5 min-w-0">
                                <div className={`w-9 h-9 rounded-xl flex items-center justify-center text-xs font-bold shrink-0 shadow-xs ${
                                  isRisk 
                                    ? 'bg-rose-500 text-white' 
                                    : isCaution 
                                      ? 'bg-amber-500 text-white' 
                                      : 'bg-primary text-white'
                                }`}>
                                  {sel?.nombre?.charAt(0)?.toUpperCase() || '?'}
                                </div>
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1.5">
                                    <span className="text-sm font-bold text-gray-900 dark:text-white truncate">
                                      {sel?.nombre}
                                    </span>
                                    {isRisk && (
                                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 dark:bg-rose-900/50 dark:text-rose-300 text-[10px] font-extrabold border border-rose-200 dark:border-rose-800 shrink-0">
                                        🚨 Riesgo
                                      </span>
                                    )}
                                    {isCaution && (
                                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 text-amber-700 dark:bg-amber-900/50 dark:text-amber-300 text-[10px] font-extrabold border border-amber-200 dark:border-amber-800 shrink-0">
                                        ⚠️ Precaución
                                      </span>
                                    )}
                                  </div>
                                  {sel?.telefono && (
                                    <p className="text-[11px] text-gray-500 dark:text-gray-400">
                                      {sel.telefono}
                                    </p>
                                  )}
                                </div>
                              </div>

                              <button
                                type="button"
                                onClick={() => {
                                  setFormClient('');
                                  setClientSearch('');
                                  setIsClientDropdownOpen(true);
                                }}
                                className="shrink-0 p-1.5 rounded-xl hover:bg-white dark:hover:bg-dark-card text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 transition-colors"
                                title="Cambiar cliente"
                              >
                                <X size={16} />
                              </button>
                            </div>

                            {/* BANNER VIP SUTIL: PREMIO DISPONIBLE EN CLUB GLOW (Mobile First) */}
                            {clientPendingPrize && (
                              <div className="rounded-xl border border-amber-300/80 dark:border-amber-500/40 bg-gradient-to-r from-amber-50 via-yellow-50 to-amber-50/50 dark:from-amber-950/40 dark:to-yellow-950/20 px-3 py-2 flex items-center justify-between gap-2 shadow-xs animate-in slide-in-from-top-1 duration-150">
                                <div className="flex items-center gap-2 min-w-0">
                                  <div className="w-6 h-6 rounded-lg bg-amber-500 text-white flex items-center justify-center shrink-0 shadow-xs">
                                    <Gift size={13} />
                                  </div>
                                  <div className="min-w-0">
                                    <div className="flex items-center gap-1.5 flex-wrap">
                                      <span className="text-[11px] font-black tracking-tight text-amber-900 dark:text-amber-200">
                                        ¡Regalo Club Glow Pendiente!
                                      </span>
                                      <span className="text-[9px] font-extrabold uppercase px-1.5 py-0.2 rounded-full bg-amber-200/80 dark:bg-amber-400/20 text-amber-800 dark:text-amber-300">
                                        Sello #{clientPendingPrize.hito_sello}
                                      </span>
                                    </div>
                                    <p className="text-[10px] text-amber-800/90 dark:text-amber-300/80 font-medium truncate">
                                      {clientPendingPrize.nombre}
                                    </p>
                                  </div>
                                </div>
                                <span className="text-[9px] font-bold text-amber-700 dark:text-amber-300 bg-white/80 dark:bg-black/30 border border-amber-300/60 dark:border-amber-500/30 px-2 py-1 rounded-lg shrink-0">
                                  Recuérdaselo ✨
                                </span>
                              </div>
                            )}

                            {/* TARJETA ESCUDO ANTI NO-SHOW: CASO ALTO RIESGO */}
                            {isRisk && (
                              <div className="rounded-2xl border border-rose-200 dark:border-rose-900/50 bg-rose-50/70 dark:bg-rose-950/20 p-3 space-y-2.5 animate-in slide-in-from-top-1 duration-200">
                                <div className="flex items-start justify-between gap-2">
                                  <div className="flex items-start gap-2 min-w-0">
                                    <div className="w-6 h-6 rounded-lg bg-rose-100 dark:bg-rose-900/40 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0 mt-0.5">
                                      <ShieldAlert size={14} />
                                    </div>
                                    <div>
                                      <h4 className="text-xs font-bold text-rose-900 dark:text-rose-200">
                                        🚨 Escudo Anti No-Show: Score Crítico ({score}/100)
                                      </h4>
                                      <p className="text-[11px] text-rose-700/90 dark:text-rose-300/80 leading-tight mt-0.5">
                                        Historial de cancelaciones de último minuto o inasistencias previas.
                                      </p>
                                    </div>
                                  </div>
                                  <span className="px-2 py-0.5 rounded-full bg-rose-600 text-white text-[9px] font-extrabold tracking-wide uppercase shrink-0">
                                    Alto Riesgo
                                  </span>
                                </div>

                                <div className="rounded-xl bg-white dark:bg-dark-card/80 border border-rose-200/70 dark:border-rose-900/30 p-2.5 flex items-center justify-between gap-2 shadow-xs">
                                  <p className="text-[11px] text-gray-700 dark:text-gray-300 leading-snug">
                                    💡 <strong className="text-rose-600 dark:text-rose-400">Sugerencia Korat:</strong> Exigir anticipo obligatorio del <strong>50%</strong> antes de reservar.
                                  </p>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      // Sugerir adelanto predeterminado y desplegar campo
                                      if (!formAdelanto) setFormAdelanto('50');
                                      setShowAdelantoField(true);
                                    }}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-100 hover:bg-rose-200 text-rose-700 dark:bg-rose-900/40 dark:text-rose-300 text-[10px] font-bold shrink-0 transition-colors"
                                  >
                                    💳 Seña Sugerida
                                  </button>
                                </div>
                              </div>
                            )}

                            {/* TARJETA ESCUDO ANTI NO-SHOW: CASO PRECAUCIÓN */}
                            {isCaution && (
                              <div className="rounded-2xl border border-amber-200 dark:border-amber-900/50 bg-amber-50/70 dark:bg-amber-950/20 p-3 space-y-2.5 animate-in slide-in-from-top-1 duration-200">
                                <div className="flex items-start justify-between gap-2">
                                  <div className="flex items-start gap-2 min-w-0">
                                    <div className="w-6 h-6 rounded-lg bg-amber-100 dark:bg-amber-900/40 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0 mt-0.5">
                                      <Shield size={14} />
                                    </div>
                                    <div>
                                      <h4 className="text-xs font-bold text-amber-900 dark:text-amber-200">
                                        ⚠️ Score Moderado ({score}/100)
                                      </h4>
                                      <p className="text-[11px] text-amber-700/90 dark:text-amber-300/80 leading-tight mt-0.5">
                                        Reagendamientos frecuentes o retrasos registrados.
                                      </p>
                                    </div>
                                  </div>
                                  <span className="px-2 py-0.5 rounded-full bg-amber-500 text-white text-[9px] font-extrabold tracking-wide uppercase shrink-0">
                                    Precaución
                                  </span>
                                </div>

                                <div className="rounded-xl bg-white dark:bg-dark-card/80 border border-amber-200/70 dark:border-amber-900/30 p-2.5 flex items-center justify-between gap-2 shadow-xs">
                                  <p className="text-[11px] text-gray-700 dark:text-gray-300 leading-snug">
                                    💬 <strong className="text-amber-600 dark:text-amber-400">Sugerencia Korat:</strong> Enviar recordatorio de confirmación por WhatsApp 24h antes.
                                  </p>
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })() : (
                        /* ESTADO BUSCADOR (1 sola línea limpia con Dropdown Flotante) */
                        <div className="relative">
                          <div className="relative flex items-center">
                            <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
                            <input
                              id="client-search-input"
                              type="text"
                              placeholder="Buscar cliente por nombre o teléfono..."
                              autoComplete="off"
                              disabled={isSubmitting}
                              value={clientSearch}
                              onChange={(e) => {
                                setClientSearch(e.target.value);
                                setIsClientDropdownOpen(true);
                              }}
                              onFocus={() => setIsClientDropdownOpen(true)}
                              className="w-full pl-10 pr-9 py-2.5 rounded-2xl border-2 border-gray-200 dark:border-dark-border bg-white dark:bg-dark-card text-sm font-medium text-gray-900 dark:text-white placeholder-gray-400 focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 transition-all shadow-xs"
                            />
                            {clientSearch && (
                              <button
                                type="button"
                                onClick={() => setClientSearch('')}
                                className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 p-0.5"
                              >
                                <X size={15} />
                              </button>
                            )}
                          </div>

                          {/* DROPDOWN FLOTANTE (Overlay absoluto mobile-first limpio) */}
                          {isClientDropdownOpen && (
                            <div className="absolute left-0 right-0 top-full mt-1.5 z-[100] max-h-72 overflow-y-auto rounded-2xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-card shadow-2xl p-1 divide-y divide-gray-100 dark:divide-dark-border/40 overscroll-contain animate-in fade-in">
                              {(() => {
                                const q = clientSearch.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
                                const cleanDigits = clientSearch.replace(/\D/g, '');
                                const filtered = clients.filter(c => {
                                  if (!q) return true;
                                  const matchName = c.nombre?.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').includes(q);
                                  const matchPhone = cleanDigits && c.telefono ? c.telefono.replace(/\D/g, '').includes(cleanDigits) : false;
                                  return matchName || matchPhone;
                                }).slice(0, 30);

                                if (filtered.length === 0) {
                                  return (
                                    <div className="p-3.5 text-center space-y-2">
                                      <p className="text-xs text-gray-400">
                                        No existe ningún cliente con "{clientSearch}"
                                      </p>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setQuickClientModal({
                                            isOpen: true,
                                            mode: 'primary',
                                            name: clientSearch.trim(),
                                            phone: '',
                                            isSubmitting: false
                                          });
                                        }}
                                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-primary text-white text-xs font-bold shadow-xs hover:scale-105 active:scale-95 transition-all"
                                      >
                                        <UserPlus size={13} /> Crear "{clientSearch}"
                                      </button>
                                    </div>
                                  );
                                }

                                return (
                                  <>
                                    {filtered.map((c) => {
                                      const score = c.fiabilidad_score ?? 100;
                                      const isRisk = score < 50;
                                      const isCaution = score >= 50 && score < 80;

                                      return (
                                        <button
                                          key={c.id}
                                          type="button"
                                          onClick={() => {
                                            setFormClient(c.id.toString());
                                            setClientSearch('');
                                            setIsClientDropdownOpen(false);
                                            setFormError(null);
                                          }}
                                          className="w-full flex items-center justify-between p-2.5 rounded-xl hover:bg-violet-50/60 dark:hover:bg-violet-950/20 transition-colors text-left group"
                                        >
                                          <div className="flex items-center gap-2.5 min-w-0">
                                            <div className="w-8 h-8 rounded-xl bg-gray-100 dark:bg-dark-bg text-gray-700 dark:text-gray-300 group-hover:bg-primary group-hover:text-white flex items-center justify-center text-xs font-bold shrink-0 transition-colors">
                                              {c.nombre?.charAt(0)?.toUpperCase() || '?'}
                                            </div>
                                            <div className="min-w-0">
                                              <p className="text-xs font-bold text-gray-900 dark:text-white truncate group-hover:text-primary transition-colors">
                                                {c.nombre}
                                              </p>
                                              {c.telefono && (
                                                <p className="text-[10px] text-gray-400 truncate">
                                                  {c.telefono}
                                                </p>
                                              )}
                                            </div>
                                          </div>

                                          {/* Solo mostramos avisos de advertencia si los tiene */}
                                          <div className="flex items-center gap-1.5 shrink-0 ml-2">
                                            {isRisk && (
                                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-50 text-rose-600 dark:bg-rose-950/50 dark:text-rose-300 text-[10px] font-bold border border-rose-200 dark:border-rose-900">
                                                🚨 Riesgo
                                              </span>
                                            )}
                                            {isCaution && (
                                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300 text-[10px] font-bold border border-amber-200 dark:border-amber-900">
                                                ⚠️ Precauc.
                                              </span>
                                            )}
                                          </div>
                                        </button>
                                      );
                                    })}

                                    {/* Opción rápida al pie para registrar nuevo */}
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setQuickClientModal({
                                          isOpen: true,
                                          mode: 'primary',
                                          name: '',
                                          phone: '',
                                          isSubmitting: false
                                        });
                                      }}
                                      className="w-full flex items-center gap-2 p-2 text-primary hover:bg-primary/5 dark:hover:bg-primary/10 rounded-xl text-xs font-bold transition-colors"
                                    >
                                      <UserPlus size={14} /> + Registrar nuevo cliente
                                    </button>
                                  </>
                                );
                              })()}
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    {/* ── Categoría y Especialista Inicial (Solo cuando aún no se han elegido servicios) ── */}
                    {selectedServices.length === 0 && (
                      <div className="space-y-4">
                        <div className="field-fade-in relative z-[50]" style={{ animationDelay: '0.1s' }}>
                          <div className="flex items-center justify-between mb-1.5">
                            <label className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                              <span className="text-base">🏷️</span> Categoría <span className="text-gray-400 font-normal normal-case tracking-normal">(filtro opcional)</span>
                            </label>
                            <span className="text-[11px] text-gray-400 font-medium">Desliza ↔</span>
                          </div>
                          
                          {(() => {
                            const activeList = categoriasList.filter(c => c.activo);
                            if (activeList.length === 0) {
                              return <p className="rounded-2xl border-2 border-dashed border-gray-200 dark:border-dark-border p-3 text-center text-xs text-gray-400">Sin categorías configuradas</p>;
                            }

                            const seen = new Set<string>();
                            const uniqueCats = activeList.filter(c => {
                              const norm = c.nombre.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
                              if (seen.has(norm)) return false;
                              seen.add(norm);
                              return true;
                            });

                            return (
                              <div className="flex gap-1.5 overflow-x-auto py-1 px-0.5 scrollbar-hide touch-pan-x -mx-1 px-1">
                                <button
                                  type="button"
                                  disabled={isSubmitting}
                                  onClick={() => { setFormCategoria(''); setFormStaffId(''); }}
                                  className={`shrink-0 flex items-center gap-1.5 px-3.5 py-2 rounded-2xl text-xs font-bold transition-all active:scale-95 border ${
                                    !formCategoria
                                      ? 'bg-violet-600 text-white border-violet-600 shadow-sm shadow-violet-500/25'
                                      : 'bg-white dark:bg-dark-card text-gray-700 dark:text-gray-300 border-gray-200 dark:border-white/10 hover:border-gray-300'
                                  }`}
                                >
                                  <span>✨</span>
                                  <span>Todas</span>
                                </button>

                                {uniqueCats.map(c => {
                                  const val = c.nombre.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
                                  const isActive = formCategoria === val;
                                  const emoji = getCatEmoji(c.nombre, c.emoji);
                                  const displayName = formatCatDisplayName(c.nombre);

                                  return (
                                    <button
                                      key={c.id}
                                      type="button"
                                      disabled={isSubmitting}
                                      onClick={() => { setFormCategoria(isActive ? '' : val); setFormStaffId(''); }}
                                      title={c.nombre}
                                      className={`shrink-0 flex items-center gap-1.5 px-3.5 py-2 rounded-2xl text-xs font-bold transition-all active:scale-95 border whitespace-nowrap ${
                                        isActive
                                          ? 'bg-violet-600 text-white border-violet-600 shadow-sm shadow-violet-500/25 scale-[1.02]'
                                          : 'bg-white dark:bg-dark-card text-gray-700 dark:text-gray-300 border-gray-200 dark:border-white/10 hover:border-gray-300'
                                      }`}
                                    >
                                      <span className="text-sm select-none">{emoji}</span>
                                      <span>{displayName}</span>
                                    </button>
                                  );
                                })}
                              </div>
                            );
                          })()}
                        </div>

                        {(filteredStaff.length > 0 || !formCategoria) && (
                          <div className="field-fade-in relative z-[40]" style={{ animationDelay: '0.15s' }}>
                            <label className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                              <span className="text-base">✂️</span> Especialista inicial <span className="text-gray-400 font-normal normal-case tracking-normal">(opcional)</span>
                            </label>
                            <div className="flex gap-2 overflow-x-auto py-1 px-0.5 scrollbar-hide">
                              <button
                                type="button"
                                disabled={isSubmitting}
                                onClick={() => setFormStaffId('')}
                                className={`staff-card ${!formStaffId ? 'staff-active' : ''} flex-shrink-0 flex items-center gap-1.5 rounded-2xl border-2 px-3 py-2 transition-shadow disabled:opacity-50 ${!formStaffId
                                  ? 'border-primary bg-primary/10 text-primary shadow-xs'
                                  : 'border-gray-200 bg-gray-50 text-gray-600 dark:border-dark-border dark:bg-dark-bg dark:text-gray-300'
                                  }`}
                              >
                                <span className="text-sm">🎲</span>
                                <span className="text-xs font-bold">Cualquiera</span>
                              </button>
                              {filteredStaff.map((s, idx) => {
                                const isActive = formStaffId === String(s.id);
                                const initials = s.nombre.split(' ').map((w: string) => w[0]).join('').substring(0, 2).toUpperCase();
                                const avatarColor = getStaffColor(idx);
                                return (
                                  <button
                                    key={s.id}
                                    type="button"
                                    disabled={isSubmitting}
                                    onClick={() => {
                                      const nextStaffId = isActive ? '' : String(s.id);
                                      setFormStaffId(nextStaffId);
                                    }}
                                    className={`staff-card ${isActive ? 'staff-active' : ''} flex-shrink-0 flex items-center gap-2 rounded-2xl border-2 px-3 py-2 transition-shadow disabled:opacity-50 ${isActive
                                      ? 'border-primary bg-primary/10 text-primary shadow-xs'
                                      : 'border-gray-200 bg-gray-50 text-gray-700 dark:border-dark-border dark:bg-dark-bg dark:text-gray-200'
                                      }`}
                                  >
                                    <div className={`h-6 w-6 rounded-full flex items-center justify-center text-[10px] font-bold text-white relative ${avatarColor}`}>
                                      {initials}
                                    </div>
                                    <span className="text-xs font-bold truncate max-w-[80px]">
                                      {s.nombre.split(' ')[0]}
                                    </span>
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {/* ── Servicios y Cronograma por Especialista (Mobile-First) ──────────── */}
                    <div className="field-fade-in relative z-[30]" style={{ animationDelay: '0.2s' }}>
                      <div className="flex items-center justify-between mb-2">
                        <label className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                          <span className="text-base">💎</span> Servicios y Especialistas <span className="text-red-400">*</span>
                        </label>
                        <div className="flex items-center gap-1.5">
                          {selectedServices.length > 1 && (
                            <button
                              type="button"
                              onClick={() => setSelectedServices(prev => [...prev].reverse())}
                              className="inline-flex items-center gap-1 rounded-full bg-violet-100 hover:bg-violet-200 dark:bg-violet-900/40 px-2.5 py-0.5 text-[10px] font-extrabold text-violet-700 dark:text-violet-300 transition-colors active:scale-95"
                              title="Invertir el orden de atención de los servicios"
                            >
                              ⇅ Invertir orden
                            </button>
                          )}
                          {selectedServices.length > 0 && (
                            <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-bold text-primary">
                              {selectedServices.length} {selectedServices.length === 1 ? 'servicio' : 'servicios'}
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Botón principal para abrir catálogo de servicios */}
                      <button
                        type="button"
                        disabled={isSubmitting}
                        onClick={() => {
                          setServiceModalCategory(formCategoria || 'todos');
                          setServiceModalSearch('');
                          setIsServiceModalOpen(true);
                        }}
                        className={`w-full flex items-center justify-between rounded-2xl border-2 border-dashed border-primary/40 bg-gradient-to-r from-primary/5 via-primary/10 to-violet-500/5 dark:from-primary/10 dark:via-primary/15 dark:to-violet-500/10 hover:border-primary active:scale-[0.99] transition-all group text-left ${
                          selectedServices.length > 0 ? 'p-2.5' : 'p-3.5'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className={`${selectedServices.length > 0 ? 'h-8 w-8 rounded-lg' : 'h-10 w-10 rounded-xl'} bg-primary text-white flex items-center justify-center shadow-sm shadow-primary/20 shrink-0 group-hover:scale-105 transition-transform`}>
                            {selectedServices.length > 0 ? <Plus size={18} /> : <Sparkles size={20} />}
                          </div>
                          <div className="min-w-0">
                            <p className={`${selectedServices.length > 0 ? 'text-xs' : 'text-sm'} font-bold text-gray-900 dark:text-white leading-tight`}>
                              {selectedServices.length === 0 ? 'Explorar y Elegir Servicios' : '+ Agregar otro servicio a la cita'}
                            </p>
                            {selectedServices.length === 0 && (
                              <p className="text-[11px] text-gray-500 dark:text-gray-400 mt-0.5 truncate">
                                Puedes combinar varios servicios y asignar especialistas distintas
                              </p>
                            )}
                          </div>
                        </div>
                        <div className="flex items-center gap-1 text-primary font-bold text-xs shrink-0 ml-2">
                          <span>{selectedServices.length === 0 ? 'Abrir' : 'Catálogo'}</span>
                          <ChevronRight size={16} className="group-hover:translate-x-0.5 transition-transform" />
                        </div>
                      </button>

                      {/* ── Panel precio variable ─────────────────────────── */}
                      {variablePricePendingSvc && (() => {
                        const svc = variablePricePendingSvc;
                        const basePrice = svc.price || 0;
                        return (
                          <div className="mt-3 rounded-2xl border-2 border-amber-300 dark:border-amber-500/50 bg-amber-50 dark:bg-amber-900/20 p-3.5 space-y-2.5 field-fade-in shadow-inner">
                            <div className="flex items-start gap-2">
                              <span className="text-lg leading-none">✏️</span>
                              <div className="flex-1 min-w-0">
                                <p className="text-xs font-bold text-amber-800 dark:text-amber-300 leading-tight">
                                  Precio personalizado — <span className="font-black">{svc.name}</span>
                                </p>
                                <p className="text-[10px] text-amber-600 dark:text-amber-400 mt-0.5">
                                  Ingresa el monto acordado con la clienta.
                                </p>
                              </div>
                            </div>
                            <div className="flex gap-2 items-center">
                              <div className="relative flex-1">
                                <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-sm font-bold text-gray-500">S/</span>
                                <input
                                  type="number"
                                  min="0"
                                  step="0.50"
                                  autoFocus
                                  value={variablePriceInput}
                                  onChange={(e) => setVariablePriceInput(e.target.value)}
                                  placeholder={String(basePrice || '0.00')}
                                  className="w-full rounded-xl border-2 border-amber-300 bg-white dark:bg-dark-bg dark:border-amber-500/50 pl-10 pr-4 py-2 text-sm font-bold text-gray-800 dark:text-white focus:outline-none focus:ring-4 focus:ring-amber-300/30"
                                />
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  const precio = parseFloat(variablePriceInput) || 0;
                                  const sId = selectedServices.length === 0 && formStaffId ? parseInt(formStaffId) : null;
                                  const sName = sId ? staffList.find(sl => sl.id === sId)?.nombre : undefined;
                                  setSelectedServices(prev => [...prev, {
                                    servicio: svc.name,
                                    duracion_min: svc.durationMin || svc.duration || 60,
                                    precio,
                                    categoria: formCategoria || svc.categoria || '',
                                    staff_id: sId,
                                    _staffName: sName,
                                    _esVariable: true,
                                  } as any]);
                                  setVariablePriceInput('');
                                  setVariablePricePendingSvc(null);
                                  setFormError(null);
                                }}
                                className="flex-shrink-0 rounded-xl bg-amber-500 hover:bg-amber-600 active:scale-95 px-4 py-2 text-xs font-bold text-white shadow-md shadow-amber-400/30 transition-all"
                              >
                                ✓ Añadir
                              </button>
                              <button
                                type="button"
                                onClick={() => { setVariablePricePendingSvc(null); setVariablePriceInput(''); }}
                                className="flex-shrink-0 rounded-xl bg-white dark:bg-dark-bg hover:bg-gray-50 border-2 border-amber-200 dark:border-amber-900 px-2.5 py-2 text-gray-400 transition-colors"
                              >
                                <X size={16} />
                              </button>
                            </div>
                          </div>
                        );
                      })()}
                      
                      {/* Lista de servicios seleccionados (Cronograma interactivo por especialista) */}
                      {selectedServices.length > 0 && (
                        <div className="mt-3 space-y-2.5">
                          {selectedServices.map((ss, idx) => {
                            const isVar = (ss as any)._esVariable;
                            const slot = serviceTimeslots[idx];
                            const effectiveSId = ss.staff_id || (formStaffId ? parseInt(formStaffId) : null);
                            const assignedStaffObj = effectiveSId ? staffList.find(st => st.id === effectiveSId) : null;
                            const activeStaffMembers = staffList.filter(s => s.activo !== false);

                            return (
                              <div
                                key={idx}
                                className={`rounded-2xl border-2 p-3 transition-all ${
                                  isVar
                                    ? 'border-amber-300/60 bg-amber-50/50 dark:bg-amber-900/10 dark:border-amber-500/30'
                                    : 'border-primary/25 bg-white dark:bg-dark-card shadow-2xs'
                                }`}
                              >
                                {/* Fila 1: Número de orden + Nombre del Servicio + Subir/Bajar + Eliminar */}
                                <div className="flex items-center justify-between gap-2">
                                  <div className="flex items-center gap-2 min-w-0">
                                    <span className={`flex-shrink-0 h-6 w-6 rounded-full text-white text-[11px] font-black flex items-center justify-center shadow-2xs ${isVar ? 'bg-amber-500' : 'bg-primary'}`}>
                                      {idx + 1}
                                    </span>
                                    <p className="text-xs font-extrabold text-gray-900 dark:text-white truncate">
                                      {ss.servicio}
                                    </p>
                                  </div>

                                  <div className="flex items-center gap-1 shrink-0">
                                    {selectedServices.length > 1 && (
                                      <div className="flex items-center bg-gray-100 dark:bg-dark-bg rounded-lg p-0.5 border border-gray-200/70 dark:border-dark-border">
                                        <button
                                          type="button"
                                          disabled={idx === 0}
                                          onClick={() => {
                                            if (idx === 0) return;
                                            setSelectedServices(prev => {
                                              const copy = [...prev];
                                              const temp = copy[idx - 1];
                                              copy[idx - 1] = copy[idx];
                                              copy[idx] = temp;
                                              return copy;
                                            });
                                          }}
                                          className="px-1.5 py-0.5 text-[10px] font-black text-gray-600 dark:text-gray-300 disabled:opacity-30 hover:text-primary"
                                          title="Atender antes (Subir)"
                                        >
                                          ↑
                                        </button>
                                        <button
                                          type="button"
                                          disabled={idx === selectedServices.length - 1}
                                          onClick={() => {
                                            if (idx === selectedServices.length - 1) return;
                                            setSelectedServices(prev => {
                                              const copy = [...prev];
                                              const temp = copy[idx + 1];
                                              copy[idx + 1] = copy[idx];
                                              copy[idx] = temp;
                                              return copy;
                                            });
                                          }}
                                          className="px-1.5 py-0.5 text-[10px] font-black text-gray-600 dark:text-gray-300 disabled:opacity-30 hover:text-primary"
                                          title="Atender después (Bajar)"
                                        >
                                          ↓
                                        </button>
                                      </div>
                                    )}
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setSelectedServices(prev => prev.filter((_, i) => i !== idx));
                                      }}
                                      className="p-1.5 text-gray-400 hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-900/20 rounded-xl transition-colors"
                                      title="Quitar servicio"
                                    >
                                      <Trash2 size={15} />
                                    </button>
                                  </div>
                                </div>

                                {/* Fila 2: Horario Exacto + Duración Ajustable (-15/+15m) + Precio */}
                                <div className="mt-2 flex items-center justify-between gap-2 flex-wrap bg-gray-50 dark:bg-dark-bg/80 rounded-xl px-2.5 py-1.5 border border-gray-100 dark:border-white/5">
                                  <div className="flex items-center gap-2 flex-wrap">
                                    {slot?.start && slot?.end ? (
                                      <span className="inline-flex items-center gap-1 rounded-lg bg-violet-100/90 dark:bg-violet-950/60 px-2 py-0.5 text-[10px] font-extrabold text-violet-800 dark:text-violet-300 border border-violet-200/60 dark:border-violet-800/40">
                                        ⏰ {slot.start} → {slot.end}
                                      </span>
                                    ) : (
                                      <span className="text-[10px] text-gray-400 font-medium">
                                        Elige hora abajo
                                      </span>
                                    )}

                                    {/* Control rápido de duración por servicio */}
                                    <div className="inline-flex items-center gap-1 rounded-lg bg-white dark:bg-dark-card border border-gray-200 dark:border-dark-border px-1.5 py-0.5">
                                      <button
                                        type="button"
                                        onClick={() => {
                                          const nextDur = Math.max(15, (ss.duracion_min || 60) - 15);
                                          setSelectedServices(prev => prev.map((item, i) => i === idx ? { ...item, duracion_min: nextDur } : item));
                                        }}
                                        className="text-[10px] font-black text-gray-500 hover:text-primary px-1"
                                        title="Reducir 15 min"
                                      >
                                        -
                                      </button>
                                      <span className="text-[10px] font-bold text-gray-700 dark:text-gray-200 min-w-[38px] text-center">
                                        {ss.duracion_min || 60} min
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          const nextDur = Math.min(360, (ss.duracion_min || 60) + 15);
                                          setSelectedServices(prev => prev.map((item, i) => i === idx ? { ...item, duracion_min: nextDur } : item));
                                        }}
                                        className="text-[10px] font-black text-gray-500 hover:text-primary px-1"
                                        title="Aumentar 15 min"
                                      >
                                        +
                                      </button>
                                    </div>
                                  </div>

                                  {/* Precio */}
                                  <div className="flex items-center gap-1">
                                    <span className="text-[10px] font-bold text-gray-400">S/</span>
                                    <input
                                      type="number"
                                      min="0"
                                      step="0.50"
                                      value={ss.precio}
                                      onChange={(e) => {
                                        const newPrice = parseFloat(e.target.value) || 0;
                                        setSelectedServices(prev => prev.map((item, i) => i === idx ? { ...item, precio: newPrice } : item));
                                      }}
                                      className="w-16 rounded-lg border border-gray-200 dark:border-white/10 bg-white dark:bg-dark-card px-2 py-0.5 text-xs font-black text-right text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-primary/30"
                                    />
                                  </div>
                                </div>

                                {/* Fila 3: Píldoras Táctiles de Especialista (1 solo toque) + Hora de Liberación */}
                                <div className="mt-2.5">
                                  <div className="flex items-center justify-between gap-1 mb-1">
                                    <span className="text-[10px] font-bold text-gray-500 dark:text-gray-400">
                                      👤 ¿Quién atiende este servicio?
                                    </span>
                                    {assignedStaffObj && slot?.end && (
                                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 dark:bg-emerald-950/40 px-2 py-0.5 text-[9px] font-extrabold text-emerald-700 dark:text-emerald-300 border border-emerald-200/70 dark:border-emerald-800/40">
                                        🟢 {assignedStaffObj.nombre.split(' ')[0]} libre {slot.end}
                                      </span>
                                    )}
                                  </div>

                                  <div className="flex gap-1.5 overflow-x-auto pb-1 scrollbar-hide">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        if (selectedServices.length === 1) setFormStaffId('');
                                        setSelectedServices(prev => prev.map((item, i) => i === idx ? { ...item, staff_id: null, _staffName: undefined } : item));
                                      }}
                                      className={`shrink-0 px-2.5 py-1 rounded-xl text-[11px] font-bold border transition-all active:scale-95 ${
                                        !effectiveSId
                                          ? 'bg-primary text-white border-primary shadow-2xs'
                                          : 'bg-gray-50 dark:bg-dark-bg text-gray-600 dark:text-gray-300 border-gray-200 dark:border-dark-border hover:border-gray-300'
                                      }`}
                                    >
                                      🎲 Auto
                                    </button>
                                    {activeStaffMembers.map((st) => {
                                      const isSelectedStaff = effectiveSId === st.id;
                                      return (
                                        <button
                                          key={st.id}
                                          type="button"
                                          onClick={() => {
                                            if (selectedServices.length === 1) setFormStaffId(String(st.id));
                                            setSelectedServices(prev => prev.map((item, i) => {
                                              if (i === idx) {
                                                return { ...item, staff_id: st.id, _staffName: st.nombre };
                                              }
                                              // Preservar explícitamente el staff de los demás servicios para no pisarlos
                                              return {
                                                ...item,
                                                staff_id: item.staff_id ?? (formStaffId ? parseInt(formStaffId) : null),
                                              };
                                            }));
                                          }}
                                          className={`shrink-0 px-2.5 py-1 rounded-xl text-[11px] font-bold border transition-all active:scale-95 ${
                                            isSelectedStaff
                                              ? 'bg-primary text-white border-primary shadow-2xs'
                                              : 'bg-gray-50 dark:bg-dark-bg text-gray-700 dark:text-gray-200 border-gray-200 dark:border-dark-border hover:border-primary/40'
                                          }`}
                                        >
                                          {st.nombre.split(' ')[0]}
                                        </button>
                                      );
                                    })}
                                  </div>
                                </div>
                              </div>
                            );
                          })}

                          {/* Selector Inteligente de Modalidad cuando hay 2+ servicios */}
                          {selectedServices.length > 1 && (() => {
                            if (!canRunSimultaneously) {
                              // Todos los servicios tienen asignada a la MISMA especialista
                              const firstSId = effectiveServicesWithStaff[0]?.effectiveStaffId;
                              const sameStaffName = staffList.find(s => s.id === firstSId)?.nombre?.split(' ')[0] || 'la especialista';
                              return (
                                <div className="p-3 rounded-2xl border border-emerald-200 dark:border-emerald-800/50 bg-emerald-50/70 dark:bg-emerald-950/20 flex items-start gap-2.5">
                                  <span className="text-base leading-none mt-0.5">🔗</span>
                                  <div className="min-w-0 flex-1">
                                    <p className="text-xs font-extrabold text-emerald-950 dark:text-emerald-200 leading-tight">
                                      Servicios seguidos con {sameStaffName} (Uno tras otro)
                                    </p>
                                    <p className="text-[11px] text-emerald-800/90 dark:text-emerald-300/90 mt-0.5 leading-snug">
                                      Se agendarán automáticamente en fila sin cruzarse. 💡 <em>Si otra trabajadora hará alguno de los servicios, tócala en su tarjeta arriba para dividir los tiempos.</em>
                                    </p>
                                  </div>
                                </div>
                              );
                            }

                            // Hay distintas especialistas (o Auto): permitir elegir entre "Por turnos (Cara)" vs "En paralelo (Manos/Pies)"
                            return (
                              <div className="rounded-2xl border border-gray-200 dark:border-dark-border bg-gray-50/80 dark:bg-dark-bg/60 p-2.5 space-y-2">
                                <p className="text-[10px] font-extrabold uppercase tracking-wider text-gray-500 dark:text-gray-400 px-1">
                                  ¿Cómo atenderán a la clienta?
                                </p>
                                <div className="grid grid-cols-2 gap-2">
                                  <button
                                    type="button"
                                    onClick={() => setIsSimultaneousServices(false)}
                                    className={`p-2.5 rounded-xl border-2 text-left transition-all active:scale-95 ${
                                      !isSimultaneousServices
                                        ? 'border-primary bg-white dark:bg-dark-card shadow-xs ring-2 ring-primary/15'
                                        : 'border-gray-200/80 dark:border-white/10 bg-white/60 dark:bg-dark-card/40 opacity-75 hover:opacity-100'
                                    }`}
                                  >
                                    <div className="flex items-center gap-1.5 mb-0.5">
                                      <span className="text-xs">1️⃣→2️⃣</span>
                                      <span className={`text-xs font-black ${!isSimultaneousServices ? 'text-primary' : 'text-gray-700 dark:text-gray-300'}`}>
                                        Uno por uno
                                      </span>
                                    </div>
                                    <p className="text-[10px] text-gray-500 dark:text-gray-400 leading-tight">
                                      Por turnos (ej. rostro + pestañas). Cada chica se libera al acabar su parte.
                                    </p>
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => setIsSimultaneousServices(true)}
                                    className={`p-2.5 rounded-xl border-2 text-left transition-all active:scale-95 ${
                                      isSimultaneousServices
                                        ? 'border-amber-500 bg-white dark:bg-dark-card shadow-xs ring-2 ring-amber-500/20'
                                        : 'border-gray-200/80 dark:border-white/10 bg-white/60 dark:bg-dark-card/40 opacity-75 hover:opacity-100'
                                    }`}
                                  >
                                    <div className="flex items-center gap-1.5 mb-0.5">
                                      <span className="text-xs">⚡</span>
                                      <span className={`text-xs font-black ${isSimultaneousServices ? 'text-amber-600 dark:text-amber-400' : 'text-gray-700 dark:text-gray-300'}`}>
                                        Al mismo tiempo
                                      </span>
                                    </div>
                                    <p className="text-[10px] text-gray-500 dark:text-gray-400 leading-tight">
                                      En paralelo (ej. manos y pies a la vez) sin sumar tiempos.
                                    </p>
                                  </button>
                                </div>
                              </div>
                            );
                          })()}

                          {/* Resumen compacto de Duración Total y Precio Total */}
                          <div className="flex items-center justify-between rounded-2xl bg-gray-100 dark:bg-dark-bg px-4 py-2.5 text-xs font-bold text-gray-700 dark:text-gray-200">
                            <span>
                              ⏱ Duración clienta:{' '}
                              {effectiveSimultaneous
                                ? Math.max(...computedServiceSchedule.map(s => (s.offsetMin || 0) + (s.duracion_min || 60)), 60)
                                : selectedServices.reduce((a, s) => a + (s.duracion_min || 60), 0)}{' '}
                              min
                              {effectiveSimultaneous ? (
                                <span className="ml-1.5 px-1.5 py-0.2 rounded-md bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-300 font-extrabold text-[9px] uppercase tracking-wider">
                                  ⚡ Paralelo
                                </span>
                              ) : selectedServices.length > 1 ? (
                                <span className="ml-1.5 px-1.5 py-0.2 rounded-md bg-violet-100 dark:bg-violet-900/40 text-violet-800 dark:text-violet-300 font-extrabold text-[9px] uppercase tracking-wider">
                                  1→2 En fila
                                </span>
                              ) : null}
                            </span>
                            <span className="text-sm font-black text-gray-900 dark:text-white">
                              💰 S/ {selectedServices.reduce((a, s) => a + (Number(s.precio) || 0), 0).toFixed(2)}
                            </span>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* ── Fecha & Hora (Rediseñado con UX Premium Mobile-First) ──────────── */}
                    <div className="field-fade-in" style={{ animationDelay: '0.25s' }}>
                      <div className="mb-2 flex items-center justify-between gap-2">
                        <label className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                          <span className="text-base">📅</span> Fecha y Hora <span className="text-red-400">*</span>
                        </label>
                        {/* Botón compacto de calendario para elegir cualquier mes/día más allá de los 14 días */}
                        <div className="relative">
                          <label
                            htmlFor="appt-date-input"
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl border border-primary/30 bg-primary/5 dark:bg-primary/10 text-[11px] font-bold text-primary cursor-pointer hover:bg-primary/15 transition-colors active:scale-95"
                          >
                            <CalendarIcon size={12} />
                            <span>
                              {(() => {
                                if (!newDate) return 'Elegir fecha';
                                try {
                                  const [y, m, d] = newDate.split('-').map(Number);
                                  const dateObj = new Date(y, m - 1, d);
                                  const dayName = dateObj.toLocaleDateString('es-PE', { weekday: 'short' });
                                  const dayNum = dateObj.getDate();
                                  const monthName = dateObj.toLocaleDateString('es-PE', { month: 'short' });
                                  return `${dayName.charAt(0).toUpperCase() + dayName.slice(1)} ${dayNum} ${monthName}`;
                                } catch {
                                  return newDate;
                                }
                              })()}
                            </span>
                            <span className="text-[9px] opacity-70">▾</span>
                          </label>
                          <input
                            id="appt-date-input"
                            type="date"
                            disabled={isSubmitting}
                            value={newDate}
                            onChange={(e) => {
                              setNewDate(e.target.value);
                              setFormError(null);
                              if (e.target.value !== hoyStr) setIsAlreadyAttended(false);
                            }}
                            className="absolute inset-0 opacity-0 w-full h-full cursor-pointer z-10"
                            onClick={(e) => {
                              try {
                                (e.currentTarget as any).showPicker?.();
                              } catch {}
                            }}
                          />
                        </div>
                      </div>

                      {/* Selector de días horizontal estilo App Móvil (14 días próximos) */}
                      <div className="mb-3">
                        <div className="flex gap-2 overflow-x-auto pb-2 pt-0.5 scrollbar-hide overscroll-contain -mx-1 px-1">
                          {diasSiguientes.map((d) => {
                            const isSelected = newDate === d.val;
                            return (
                              <button
                                key={d.val}
                                type="button"
                                disabled={isSubmitting}
                                onClick={() => {
                                  setNewDate(d.val);
                                  setFormError(null);
                                  if (d.val !== hoyStr) setIsAlreadyAttended(false);
                                }}
                                className={`flex-shrink-0 flex flex-col items-center justify-center min-w-[60px] py-1.5 px-2 rounded-2xl border-2 transition-all active:scale-95 relative ${
                                  isSelected
                                    ? d.isClosed
                                      ? 'border-rose-500 bg-rose-500 text-white shadow-lg shadow-rose-500/25 scale-[1.03]'
                                      : 'border-primary bg-primary text-white shadow-lg shadow-primary/30 scale-[1.03]'
                                    : d.isClosed
                                      ? 'border-rose-200/80 bg-rose-50/50 dark:border-rose-900/30 dark:bg-rose-950/20 text-gray-500 dark:text-gray-400 opacity-80 hover:opacity-100 hover:border-rose-300'
                                      : 'border-gray-200/80 bg-white dark:border-white/10 dark:bg-dark-card text-gray-700 dark:text-gray-300 hover:border-primary/40'
                                }`}
                              >
                                {d.isClosed && (
                                  <span className={`text-[8px] font-black uppercase px-1.5 py-0.2 rounded-full mb-0.5 tracking-tighter ${
                                    isSelected ? 'bg-white/20 text-white' : 'bg-rose-100 dark:bg-rose-900/50 text-rose-600 dark:text-rose-400'
                                  }`}>
                                    Cerrado
                                  </span>
                                )}
                                <span className={`text-[10px] font-bold uppercase tracking-tight ${
                                  isSelected ? 'text-white/90' : 'text-gray-400 dark:text-gray-400'
                                }`}>
                                  {d.esHoy ? 'Hoy' : d.esManana ? 'Mañ.' : d.diaSemana}
                                </span>
                                <span className={`text-base font-black my-0.5 leading-none ${
                                  isSelected ? 'text-white' : 'text-gray-900 dark:text-white'
                                }`}>
                                  {d.numero}
                                </span>
                                <span className={`text-[9px] font-medium leading-none ${
                                  isSelected ? 'text-white/80' : 'text-gray-400'
                                }`}>
                                  {d.mes}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {/* Alerta si el día seleccionado está configurado como CERRADO en Ajustes */}
                      {selectedDaySchedule.isClosed && (
                        <div className="mb-3 p-3 rounded-2xl bg-rose-50/90 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/50 flex items-start gap-2.5 animate-fadeIn">
                          <div className="w-6 h-6 rounded-lg bg-rose-500/15 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0 mt-0.5 font-bold text-xs">
                            ✕
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-bold text-rose-900 dark:text-rose-200 leading-tight">
                              Negocio cerrado este día
                            </p>
                            <p className="text-[11px] text-rose-700/90 dark:text-rose-400 mt-0.5 leading-relaxed">
                              {selectedDaySchedule.closedReason || 'Según los horarios de atención de tus Ajustes, este día el local no atiende al público.'}
                            </p>
                          </div>
                        </div>
                      )}

                      {/* Control Inteligente de Citas Pasadas / Regularización */}
                      {(isTimeInPast || isAlreadyAttended || (newDate && newDate < hoyStr)) ? (
                        <div className="mb-3 p-3 rounded-2xl bg-amber-50/95 dark:bg-amber-950/30 border-2 border-amber-300 dark:border-amber-700/60 transition-all shadow-xs space-y-2.5">
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="text-lg shrink-0">⏰</span>
                              <div className="min-w-0">
                                <p className="text-xs font-black text-amber-950 dark:text-amber-200 leading-tight truncate">
                                  Horario pasado ({newTime || 'Hora'}) — Estado de la cita:
                                </p>
                                <p className="text-[11px] text-amber-800 dark:text-amber-400 mt-0.5 leading-snug">
                                  Elige el resultado real para evitar cobros indebidos o mensajes automáticos erróneos:
                                </p>
                              </div>
                            </div>
                            <span className="text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full bg-amber-200 dark:bg-amber-900/80 text-amber-900 dark:text-amber-200 shrink-0">
                              {pastResolutionStatus}
                            </span>
                          </div>

                          {/* 4 Opciones de Resolución */}
                          <div className="grid grid-cols-2 gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setPastResolutionStatus('Completada');
                                setIsAlreadyAttended(true);
                              }}
                              className={`p-2 rounded-xl border-2 text-left transition-all active:scale-95 ${
                                pastResolutionStatus === 'Completada'
                                  ? 'border-emerald-500 bg-white dark:bg-dark-900 shadow-xs ring-2 ring-emerald-500/20'
                                  : 'border-gray-200 dark:border-white/10 bg-white/70 dark:bg-dark-900/50 hover:border-emerald-300'
                              }`}
                            >
                              <div className="flex items-center gap-1.5 mb-0.5">
                                <span className="text-xs">✅</span>
                                <span className={`text-xs font-black ${pastResolutionStatus === 'Completada' ? 'text-emerald-700 dark:text-emerald-400' : 'text-gray-700 dark:text-gray-300'}`}>
                                  Ya Atendida
                                </span>
                              </div>
                              <p className="text-[10px] text-gray-500 dark:text-gray-400 leading-tight">
                                Suma a caja y comisiones.
                              </p>
                            </button>

                            <button
                              type="button"
                              onClick={() => {
                                setPastResolutionStatus('No-Show');
                                setIsAlreadyAttended(false);
                              }}
                              className={`p-2 rounded-xl border-2 text-left transition-all active:scale-95 ${
                                pastResolutionStatus === 'No-Show'
                                  ? 'border-rose-500 bg-white dark:bg-dark-900 shadow-xs ring-2 ring-rose-500/20'
                                  : 'border-gray-200 dark:border-white/10 bg-white/70 dark:bg-dark-900/50 hover:border-rose-300'
                              }`}
                            >
                              <div className="flex items-center gap-1.5 mb-0.5">
                                <span className="text-xs">❌</span>
                                <span className={`text-xs font-black ${pastResolutionStatus === 'No-Show' ? 'text-rose-700 dark:text-rose-400' : 'text-gray-700 dark:text-gray-300'}`}>
                                  No-Show (Faltó)
                                </span>
                              </div>
                              <p className="text-[10px] text-gray-500 dark:text-gray-400 leading-tight">
                                Registra falta en CRM sin cobro.
                              </p>
                            </button>

                            <button
                              type="button"
                              onClick={() => {
                                setPastResolutionStatus('Cancelada');
                                setIsAlreadyAttended(false);
                              }}
                              className={`p-2 rounded-xl border-2 text-left transition-all active:scale-95 ${
                                pastResolutionStatus === 'Cancelada'
                                  ? 'border-slate-500 bg-white dark:bg-dark-900 shadow-xs ring-2 ring-slate-500/20'
                                  : 'border-gray-200 dark:border-white/10 bg-white/70 dark:bg-dark-900/50 hover:border-slate-300'
                              }`}
                            >
                              <div className="flex items-center gap-1.5 mb-0.5">
                                <span className="text-xs">🚫</span>
                                <span className={`text-xs font-black ${pastResolutionStatus === 'Cancelada' ? 'text-slate-700 dark:text-slate-300' : 'text-gray-700 dark:text-gray-300'}`}>
                                  Cancelada
                                </span>
                              </div>
                              <p className="text-[10px] text-gray-500 dark:text-gray-400 leading-tight">
                                Clienta canceló sin costo.
                              </p>
                            </button>

                            <button
                              type="button"
                              onClick={() => {
                                setPastResolutionStatus('Pendiente');
                                setIsAlreadyAttended(false);
                              }}
                              className={`p-2 rounded-xl border-2 text-left transition-all active:scale-95 ${
                                pastResolutionStatus === 'Pendiente'
                                  ? 'border-amber-500 bg-white dark:bg-dark-900 shadow-xs ring-2 ring-amber-500/20'
                                  : 'border-gray-200 dark:border-white/10 bg-white/70 dark:bg-dark-900/50 hover:border-amber-300'
                              }`}
                            >
                              <div className="flex items-center gap-1.5 mb-0.5">
                                <span className="text-xs">⏳</span>
                                <span className={`text-xs font-black ${pastResolutionStatus === 'Pendiente' ? 'text-amber-700 dark:text-amber-400' : 'text-gray-700 dark:text-gray-300'}`}>
                                  En Sala / Retrasada
                                </span>
                              </div>
                              <p className="text-[10px] text-gray-500 dark:text-gray-400 leading-tight">
                                Aún se atiende hoy.
                              </p>
                            </button>
                          </div>
                        </div>
                      ) : (
                        newDate === hoyStr && (
                          <div className="mb-2.5 px-3 py-2 rounded-xl bg-amber-50/80 dark:bg-amber-950/20 border border-amber-200/80 dark:border-amber-900/40 flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="text-sm shrink-0">⚡</span>
                              <span className="text-[11px] font-bold text-amber-950 dark:text-amber-200 truncate">
                                ¿Cita ya atendida hoy?
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                const next = !isAlreadyAttended;
                                setIsAlreadyAttended(next);
                                if (next) {
                                  setPastResolutionStatus('Completada');
                                  if (!newTime || newTime > '18:00') {
                                    setNewTime('17:00');
                                  }
                                }
                              }}
                              className={`px-2.5 py-1 rounded-lg text-[10px] font-bold shrink-0 transition-all active:scale-95 ${
                                isAlreadyAttended
                                  ? 'bg-amber-500 text-white shadow-xs'
                                  : 'bg-white dark:bg-dark-bg text-gray-700 dark:text-gray-200 border border-gray-200 dark:border-dark-border'
                              }`}
                            >
                              {isAlreadyAttended ? '✓ Realizada' : 'Marcar atendida'}
                            </button>
                          </div>
                        )
                      )}

                      {/* Barra unificada de Hora de Inicio + Ajuste rápido (-15m / +15m) */}
                      <div className="flex items-center justify-between gap-2 p-2.5 rounded-2xl border-2 border-gray-200/90 dark:border-dark-border bg-gray-50/70 dark:bg-dark-bg/80">
                        <div className="relative flex-1 min-w-0">
                          <label
                            htmlFor="appt-time-input"
                            className="flex items-center gap-2.5 cursor-pointer"
                          >
                            <div className={`flex h-9 w-9 items-center justify-center rounded-xl shrink-0 ${
                              isAlreadyAttended ? 'bg-amber-500/20 text-amber-600' : 'bg-primary/15 text-primary'
                            }`}>
                              <Clock size={18} />
                            </div>
                            <div className="min-w-0">
                              <span className="block text-[9px] uppercase font-bold text-gray-400 leading-none mb-0.5">
                                {isAlreadyAttended ? 'Hora Real Atendida' : 'Hora de Inicio (Toca para escribir)'}
                              </span>
                              <span className={`block text-sm font-black truncate ${newTime ? 'text-gray-900 dark:text-white' : 'text-primary'}`}>
                                {(() => {
                                  if (!newTime) return 'Seleccionar hora...';
                                  try {
                                    const [h, m] = newTime.split(':').map(Number);
                                    const period = h >= 12 ? 'PM' : 'AM';
                                    const hour12 = h % 12 || 12;
                                    return `${hour12}:${String(m).padStart(2, '0')} ${period}`;
                                  } catch {
                                    return newTime;
                                  }
                                })()}
                              </span>
                            </div>
                          </label>
                          <input
                            id="appt-time-input"
                            type="time"
                            disabled={isSubmitting}
                            value={newTime}
                            onChange={(e) => { setNewTime(e.target.value); setFormError(null); }}
                            className="absolute inset-0 opacity-0 w-full h-full cursor-pointer z-10"
                            onClick={(e) => {
                              try {
                                (e.currentTarget as any).showPicker?.();
                              } catch {}
                            }}
                          />
                        </div>

                        {/* Ajuste fino +/- 15 min directo al alcance del pulgar */}
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              try {
                                const base = newTime || '10:00';
                                const [h, m] = base.split(':').map(Number);
                                let totalM = h * 60 + m - 15;
                                if (totalM < 0) totalM = 0;
                                const newH = String(Math.floor(totalM / 60)).padStart(2, '0');
                                const newMin = String(totalM % 60).padStart(2, '0');
                                setNewTime(`${newH}:${newMin}`);
                                setFormError(null);
                              } catch {}
                            }}
                            className="px-2.5 py-1.5 rounded-xl bg-white hover:bg-gray-100 dark:bg-dark-card dark:hover:bg-dark-border border border-gray-200 dark:border-dark-border text-xs font-extrabold text-gray-700 dark:text-gray-200 active:scale-95 transition-all shadow-2xs"
                            title="Restar 15 minutos"
                          >
                            -15m
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              try {
                                const base = newTime || '10:00';
                                const [h, m] = base.split(':').map(Number);
                                let totalM = h * 60 + m + 15;
                                if (totalM > 23 * 60 + 45) totalM = 23 * 60 + 45;
                                const newH = String(Math.floor(totalM / 60)).padStart(2, '0');
                                const newMin = String(totalM % 60).padStart(2, '0');
                                setNewTime(`${newH}:${newMin}`);
                                setFormError(null);
                              } catch {}
                            }}
                            className="px-2.5 py-1.5 rounded-xl bg-white hover:bg-gray-100 dark:bg-dark-card dark:hover:bg-dark-border border border-gray-200 dark:border-dark-border text-xs font-extrabold text-gray-700 dark:text-gray-200 active:scale-95 transition-all shadow-2xs"
                            title="Sumar 15 minutos"
                          >
                            +15m
                          </button>
                        </div>
                      </div>

                      {/* Horarios frecuentes rápidos + Horas exactas en que se libera la especialista (:15 / :45) */}
                      <div className="mt-2">
                        {selectedDaySchedule.isClosed ? (
                          <div className="py-2 px-3 rounded-xl bg-gray-50 dark:bg-dark-card border border-dashed border-gray-200 dark:border-dark-border text-center">
                            <span className="text-xs text-gray-400 dark:text-gray-500 font-medium">
                              El local figura cerrado en esta fecha.
                            </span>
                          </div>
                        ) : (
                          <div className="flex gap-1.5 overflow-x-auto pb-1 scrollbar-hide">
                            {(() => {
                              const slotSet = new Set<string>();
                              const releaseSlotSet = new Set<string>();

                              if (isAlreadyAttended) {
                                ['10:00', '11:00', '12:00', '13:00', '14:00', '15:00', '16:00', '17:00', '18:00', '19:00', '20:00'].forEach(t => slotSet.add(t));
                              } else {
                                const startMin = selectedDaySchedule.openMin;
                                const endMin = selectedDaySchedule.endMin;

                                let lunchStartMin = -1;
                                let lunchEndMin = -1;
                                if (lunchHours && lunchHours.includes('-') && lunchHours.toLowerCase() !== 'cerrado') {
                                  try {
                                    const parseToMin = (s: string) => {
                                      const clean = s.toLowerCase().trim();
                                      const isPm = clean.includes('pm');
                                      const isAm = clean.includes('am');
                                      const [hStr, mStr] = clean.replace(/[apm]/g, '').split(':');
                                      let h = parseInt(hStr) || 0;
                                      let m = mStr ? parseInt(mStr) : 0;
                                      if (isPm && h < 12) h += 12;
                                      if (isAm && h === 12) h = 0;
                                      return h * 60 + m;
                                    };
                                    const [lStart, lEnd] = lunchHours.split('-');
                                    lunchStartMin = parseToMin(lStart);
                                    lunchEndMin = parseToMin(lEnd);
                                  } catch (e) {}
                                }

                                for (let min = startMin; min < endMin; min += 30) {
                                  if (lunchStartMin !== -1 && lunchEndMin !== -1 && min >= lunchStartMin && min < lunchEndMin) {
                                    continue;
                                  }
                                  const slotH = String(Math.floor(min / 60)).padStart(2, '0');
                                  const slotM = String(min % 60).padStart(2, '0');
                                  slotSet.add(`${slotH}:${slotM}`);
                                }

                                if (slotSet.size === 0) {
                                  ['09:00', '10:00', '11:00', '12:00', '14:00', '15:00', '16:00', '17:00', '18:00', '19:00'].forEach(t => slotSet.add(t));
                                }

                                // Inyectar horas exactas de salida (:15, :45, etc.) de las citas de hoy/fecha elegida
                                if (newDate) {
                                  const activeStaffIds = new Set<number>();
                                  if (formStaffId) activeStaffIds.add(parseInt(formStaffId));
                                  effectiveServicesWithStaff.forEach(s => {
                                    if (s.effectiveStaffId) activeStaffIds.add(s.effectiveStaffId);
                                  });

                                  appointments.forEach(a => {
                                    if (a.estado === 'Cancelada' || a.estado === 'No-Show' || a.estado === 'Reagendada') return;
                                    if (activeStaffIds.size > 0 && !activeStaffIds.has(Number((a as any).staff_id))) return;
                                    const aStart = new Date(a.fecha);
                                    if (isNaN(aStart.getTime())) return;
                                    const aDateStr = `${aStart.getFullYear()}-${String(aStart.getMonth() + 1).padStart(2, '0')}-${String(aStart.getDate()).padStart(2, '0')}`;
                                    if (aDateStr !== newDate) return;
                                    const aDur = Number((a as any).duracion_min) || 60;
                                    const aEnd = a.hora_fin ? new Date(a.hora_fin) : new Date(aStart.getTime() + aDur * 60000);
                                    if (!isNaN(aEnd.getTime())) {
                                      const endHhMm = `${String(aEnd.getHours()).padStart(2, '0')}:${String(aEnd.getMinutes()).padStart(2, '0')}`;
                                      slotSet.add(endHhMm);
                                      releaseSlotSet.add(endHhMm);
                                    }
                                  });
                                }
                              }

                              const timeSlots = Array.from(slotSet).sort();

                              return timeSlots.map((timePreset) => {
                                const [h, m] = timePreset.split(':').map(Number);
                                const period = h >= 12 ? 'PM' : 'AM';
                                const hour12 = h % 12 || 12;
                                const label = `${hour12}:${String(m).padStart(2, '0')} ${period}`;
                                const isSelected = newTime === timePreset;
                                const isExactRelease = releaseSlotSet.has(timePreset);

                                return (
                                  <button
                                    key={timePreset}
                                    type="button"
                                    disabled={isSubmitting}
                                    onClick={() => { setNewTime(timePreset); setFormError(null); }}
                                    className={`flex-shrink-0 px-2.5 py-1 rounded-xl text-[11px] font-bold transition-all flex items-center gap-1 ${
                                      isSelected
                                        ? isAlreadyAttended
                                          ? 'bg-amber-500 text-white shadow-sm scale-105'
                                          : 'bg-primary text-white shadow-sm scale-105'
                                        : isExactRelease
                                          ? 'bg-emerald-50 text-emerald-700 border border-emerald-300 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-700/60'
                                          : 'bg-gray-100 text-gray-600 hover:bg-gray-200 dark:bg-dark-bg dark:text-gray-300 dark:hover:bg-dark-border'
                                    }`}
                                    title={isExactRelease ? 'Hora exacta en que se desocupa una especialista' : undefined}
                                  >
                                    {isExactRelease && !isSelected && <span className="text-[9px]">🟢</span>}
                                    <span>{label}</span>
                                  </button>
                                );
                              });
                            })()}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* ── ALERTA PROACTIVA CON SOLUCIÓN 1-TAP: CRUCE DE HORARIO / CAPACIDAD ─────────── */}
                    {overlappingAppointmentsForSelectedStaff.length > 0 && (() => {
                      const conflictStaffIds = Array.from(new Set(
                        overlappingAppointmentsForSelectedStaff
                          .map(a => Number((a as any)?.staff_id))
                          .filter(Boolean)
                      ));
                      const conflictStaffId = conflictStaffIds[0] || parseInt(formStaffId);
                      const selStaff = staffList.find(s => s.id === conflictStaffId) ||
                        staffList.find(s => s.id === parseInt(formStaffId));
                      const maxConcurrent = selStaff?.max_concurrent_appointments || 1;
                      const allConflictsHaveCapacity = conflictStaffIds.length > 0
                        ? conflictStaffIds.every(sId => {
                            const st = staffList.find(s => s.id === sId);
                            const cap = st?.max_concurrent_appointments || 1;
                            const count = overlappingAppointmentsForSelectedStaff.filter(a => Number((a as any)?.staff_id) === sId).length;
                            return count < cap;
                          })
                        : overlappingAppointmentsForSelectedStaff.length < maxConcurrent;
                      const hasCapacity = allConflictsHaveCapacity;
                      const isOverbookAuthorized = !hasCapacity && allowSingleOverbook;
                      const staffFirstName = selStaff?.nombre?.split(' ')[0] || 'La especialista';

                      return (
                        <div className={`p-3.5 rounded-2xl border-2 transition-all space-y-2.5 ${
                          hasCapacity || isOverbookAuthorized
                            ? 'bg-indigo-50/90 dark:bg-indigo-950/30 border-indigo-200 dark:border-indigo-800/50 text-indigo-900 dark:text-indigo-200'
                            : 'bg-amber-50/95 dark:bg-amber-950/40 border-amber-300 dark:border-amber-700/70 text-amber-950 dark:text-amber-100'
                        }`}>
                          <div className="flex items-start gap-2.5">
                            <span className="text-lg leading-none shrink-0 mt-0.5">
                              {hasCapacity || isOverbookAuthorized ? '⚡' : '⚠️'}
                            </span>
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <h4 className="text-xs font-black leading-tight">
                                  {hasCapacity
                                    ? `Atención simultánea con ${staffFirstName}`
                                    : isOverbookAuthorized
                                      ? `Sobrecupo autorizado solo para esta cita`
                                      : `${staffFirstName} ya tiene cita en este horario`}
                                </h4>
                                <span className={`px-2 py-0.2 rounded-full text-[9px] font-black uppercase tracking-wider ${
                                  hasCapacity || isOverbookAuthorized
                                    ? 'bg-indigo-600 text-white shadow-xs'
                                    : 'bg-amber-600 text-white shadow-xs'
                                }`}>
                                  {hasCapacity
                                    ? `Cupo ${overlappingAppointmentsForSelectedStaff.length + 1}/${maxConcurrent}`
                                    : isOverbookAuthorized
                                      ? 'Solo esta cita'
                                      : 'Ocupada'}
                                </span>
                              </div>
                              <p className="text-[11px] opacity-90 mt-1 leading-snug">
                                {isOverbookAuthorized ? (
                                  <>
                                    Se agendará en paralelo con <strong>{overlappingAppointmentsForSelectedStaff.map(a => a.nombre_cliente).join(', ')}</strong>. Tu portal público y bot seguirán protegidos con el límite habitual.
                                  </>
                                ) : (
                                  <>
                                    Atiende a <strong>{overlappingAppointmentsForSelectedStaff.map(a => a.nombre_cliente).join(', ')}</strong>
                                    {nextFreeTimeForConflict ? ` hasta las ${nextFreeTimeForConflict.label}.` : ' en ese bloque.'}
                                  </>
                                )}
                              </p>
                            </div>
                            {isOverbookAuthorized && (
                              <button
                                type="button"
                                onClick={() => setAllowSingleOverbook(false)}
                                className="shrink-0 text-[10px] font-bold text-indigo-700 dark:text-indigo-300 underline hover:opacity-80"
                              >
                                Deshacer
                              </button>
                            )}
                          </div>

                          {/* Botones de Solución en 1 Toque cuando hay conflicto */}
                          {!hasCapacity && !isOverbookAuthorized && (
                            <div className="space-y-1.5 pt-1">
                              <div className="flex flex-col sm:flex-row gap-2">
                                {nextFreeTimeForConflict && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setNewTime(nextFreeTimeForConflict.hhmm);
                                      setAllowSingleOverbook(false);
                                      setFormError(null);
                                    }}
                                    className="flex-1 flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold shadow-sm active:scale-95 transition-all"
                                  >
                                    <span>Pasar a las {nextFreeTimeForConflict.label}</span>
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => {
                                    setAllowSingleOverbook(true);
                                    setFormError(null);
                                  }}
                                  className="flex-1 flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold shadow-sm active:scale-95 transition-all"
                                >
                                  <span>⚡ Agendar igual (solo esta cita)</span>
                                </button>
                              </div>
                              <p className="text-[10px] text-amber-800/85 dark:text-amber-200/80 text-center">
                                No cambia la disponibilidad de tu link público ni de WhatsApp.
                              </p>
                            </div>
                          )}
                        </div>
                      );
                    })()}

                    {/* ── OPCIONES ADICIONALES COLAPSABLES (PROGRESSIVE DISCLOSURE) ─────────── */}
                    <div className="pt-1 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-gray-400 dark:text-gray-500">
                          Opciones adicionales (toca para agregar)
                        </span>
                      </div>

                      {/* Barra de 4 Píldoras Rápidas */}
                      <div className="flex flex-wrap gap-1.5">
                        {/* Píldora 1: Adelanto / Seña */}
                        <button
                          type="button"
                          onClick={() => setShowAdelantoField(prev => !prev)}
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition-all active:scale-95 ${
                            showAdelantoField || Number(formAdelanto) > 0
                              ? 'border-emerald-500 bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-700'
                              : 'border-gray-200 dark:border-dark-border bg-gray-50 dark:bg-dark-bg text-gray-600 dark:text-gray-300 hover:border-gray-300'
                          }`}
                        >
                          <span>💰</span>
                          <span>{Number(formAdelanto) > 0 ? `Adelanto: S/ ${Number(formAdelanto).toFixed(2)}` : '+ Adelanto / Seña'}</span>
                        </button>

                        {/* Píldora 2: Cita Dúo (2 personas) */}
                        <button
                          type="button"
                          onClick={() => {
                            const next = !isDuoBooking;
                            setIsDuoBooking(next);
                            if (!next) {
                              setDuoClient('');
                              setDuoClientSearch('');
                              setDuoSelectedServices([]);
                            }
                          }}
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition-all active:scale-95 ${
                            isDuoBooking
                              ? 'border-indigo-500 bg-indigo-50 text-indigo-700 dark:bg-indigo-950/40 dark:text-indigo-300 dark:border-indigo-700'
                              : 'border-gray-200 dark:border-dark-border bg-gray-50 dark:bg-dark-bg text-gray-600 dark:text-gray-300 hover:border-gray-300'
                          }`}
                        >
                          <span>👥</span>
                          <span>{isDuoBooking ? 'Cita Dúo Activa' : '+ 2da Persona (Dúo)'}</span>
                        </button>

                        {/* Píldora 3: Notas */}
                        <button
                          type="button"
                          onClick={() => setShowNotesField(prev => !prev)}
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition-all active:scale-95 ${
                            showNotesField || Boolean(formNotes.trim())
                              ? 'border-amber-500 bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-700'
                              : 'border-gray-200 dark:border-dark-border bg-gray-50 dark:bg-dark-bg text-gray-600 dark:text-gray-300 hover:border-gray-300'
                          }`}
                        >
                          <span>📝</span>
                          <span>{formNotes.trim() ? 'Notas agregadas' : '+ Notas'}</span>
                        </button>

                        {/* Píldora 4: Origen */}
                        <button
                          type="button"
                          onClick={() => setShowOrigenField(prev => !prev)}
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition-all active:scale-95 ${
                            showOrigenField || formOrigenCita !== 'organico'
                              ? 'border-purple-500 bg-purple-50 text-purple-700 dark:bg-purple-950/40 dark:text-purple-300 dark:border-purple-700'
                              : 'border-gray-200 dark:border-dark-border bg-gray-50 dark:bg-dark-bg text-gray-600 dark:text-gray-300 hover:border-gray-300'
                          }`}
                        >
                          <span>📢</span>
                          <span>{formOrigenCita !== 'organico' ? `Origen: ${formOrigenCita}` : '+ Origen'}</span>
                        </button>
                      </div>

                      {/* Panel Expandible 1: Adelanto / Depósito */}
                      {(showAdelantoField || Number(formAdelanto) > 0) && (
                        <div className="p-3 rounded-2xl border-2 border-emerald-200 dark:border-emerald-900/50 bg-emerald-50/40 dark:bg-emerald-950/20 space-y-2.5 animate-fadeIn">
                          <div className="flex items-center justify-between">
                            <label className="flex items-center gap-1.5 text-xs font-bold text-emerald-900 dark:text-emerald-200">
                              <span>💰</span> Adelanto o Seña recibida
                            </label>
                            <button
                              type="button"
                              onClick={() => { setFormAdelanto(''); setShowAdelantoField(false); }}
                              className="text-[10px] font-bold text-gray-400 hover:text-rose-500"
                            >
                              Quitar ✕
                            </button>
                          </div>
                          <div className="relative">
                            <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400 font-bold text-sm">S/</span>
                            <input
                              type="number"
                              min="0"
                              step="0.10"
                              disabled={isSubmitting}
                              value={formAdelanto}
                              onChange={(e) => setFormAdelanto(e.target.value)}
                              placeholder="0.00"
                              className="w-full rounded-xl border border-emerald-300 dark:border-emerald-800 bg-white dark:bg-dark-card py-2.5 pl-9 pr-4 text-sm font-bold text-gray-800 dark:text-white focus:border-emerald-500 focus:outline-none"
                            />
                          </div>
                          {selectedServices.length > 0 && Number(formAdelanto) > 0 && (
                            <div className="flex justify-between items-center pt-1 text-xs font-bold text-emerald-800 dark:text-emerald-300">
                              <span>Saldo restante a cobrar en salón:</span>
                              <span>S/ {Math.max(0, selectedServices.reduce((acc, s) => acc + (Number(s.precio) || 0), 0) - (Number(formAdelanto) || 0)).toFixed(2)}</span>
                            </div>
                          )}
                        </div>
                      )}

                      {/* Panel Expandible 2: Cita Dúo (2da Persona en paralelo) */}
                      {isDuoBooking && (
                        <div className="rounded-2xl border-2 border-indigo-200 dark:border-indigo-900/50 bg-indigo-50/50 dark:bg-indigo-950/20 p-3.5 space-y-3 animate-fadeIn">
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2">
                              <div className="h-7 w-7 rounded-lg bg-indigo-600 text-white flex items-center justify-center shadow-xs shrink-0">
                                <Users size={14} />
                              </div>
                              <div>
                                <p className="text-xs font-bold text-gray-900 dark:text-white leading-tight">
                                  Cita Dúo (2da persona al mismo tiempo)
                                </p>
                                <p className="text-[10px] text-gray-500 dark:text-gray-400">
                                  Para cuando vienen 2 amigas o familiares juntas
                                </p>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                setIsDuoBooking(false);
                                setDuoClient('');
                                setDuoClientSearch('');
                                setDuoSelectedServices([]);
                              }}
                              className="text-[10px] font-bold text-gray-400 hover:text-rose-500"
                            >
                              Cerrar ✕
                            </button>
                          </div>

                          <div className="relative" ref={duoClientDropdownRef}>
                            <label className="block text-[10px] font-bold uppercase tracking-wider text-indigo-700 dark:text-indigo-300 mb-1">
                              Cliente 2 (Acompañante) <span className="text-red-400">*</span>
                            </label>

                            {duoClient ? (() => {
                              const selDuo = clients.find(c => c.id.toString() === duoClient);
                              return (
                                <div className="flex items-center justify-between gap-3 px-3 py-2 rounded-xl bg-white dark:bg-dark-card border border-indigo-200 dark:border-indigo-800 shadow-xs">
                                  <div className="flex items-center gap-2 min-w-0">
                                    <div className="w-7 h-7 rounded-lg bg-indigo-100 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center text-xs font-bold shrink-0">
                                      {selDuo?.nombre?.charAt(0)?.toUpperCase() || '?'}
                                    </div>
                                    <div className="min-w-0">
                                      <p className="text-xs font-bold text-gray-900 dark:text-white truncate">
                                        {selDuo?.nombre}
                                      </p>
                                      {selDuo?.telefono && (
                                        <p className="text-[10px] text-gray-400 truncate">
                                          {selDuo.telefono}
                                        </p>
                                      )}
                                    </div>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setDuoClient('');
                                      setDuoClientSearch('');
                                      setIsDuoClientDropdownOpen(true);
                                    }}
                                    className="p-1 rounded-lg text-gray-400 hover:text-gray-600 dark:hover:text-gray-200"
                                    title="Cambiar cliente 2"
                                  >
                                    <X size={14} />
                                  </button>
                                </div>
                              );
                            })() : (
                              <div className="relative">
                                <div className="relative flex items-center">
                                  <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
                                  <input
                                    type="text"
                                    placeholder="Buscar por nombre o celular para Cliente 2..."
                                    autoComplete="off"
                                    value={duoClientSearch}
                                    onChange={(e) => {
                                      setDuoClientSearch(e.target.value);
                                      setIsDuoClientDropdownOpen(true);
                                    }}
                                    onFocus={() => setIsDuoClientDropdownOpen(true)}
                                    className="w-full pl-8 pr-8 py-2 rounded-xl border border-indigo-200 dark:border-indigo-800/60 bg-white dark:bg-dark-card text-xs font-medium text-gray-900 dark:text-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-indigo-400/30"
                                  />
                                </div>

                                {isDuoClientDropdownOpen && (
                                  <div className="absolute left-0 right-0 top-full mt-1 z-[100] max-h-56 overflow-y-auto rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-card shadow-xl p-1 divide-y divide-gray-100 dark:divide-dark-border/40">
                                    {(() => {
                                      const q = duoClientSearch.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
                                      const cleanDigits = duoClientSearch.replace(/\D/g, '');
                                      const filtered = clients
                                        .filter(c => c.id.toString() !== formClient)
                                        .filter(c => {
                                          if (!q) return true;
                                          const matchName = c.nombre?.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').includes(q);
                                          const matchPhone = cleanDigits && c.telefono ? c.telefono.replace(/\D/g, '').includes(cleanDigits) : false;
                                          return matchName || matchPhone;
                                        }).slice(0, 20);

                                      if (filtered.length === 0) {
                                        return (
                                          <div className="p-3 text-center space-y-1.5">
                                            <p className="text-[11px] text-gray-400">
                                              No encontrado "{duoClientSearch}"
                                            </p>
                                            <button
                                              type="button"
                                              onClick={() => {
                                                setQuickClientModal({
                                                  isOpen: true,
                                                  mode: 'duo',
                                                  name: duoClientSearch.trim(),
                                                  phone: '',
                                                  isSubmitting: false
                                                });
                                              }}
                                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-600 text-white text-[11px] font-bold"
                                            >
                                              <UserPlus size={12} /> Crear "{duoClientSearch}"
                                            </button>
                                          </div>
                                        );
                                      }

                                      return (
                                        <>
                                          {filtered.map(c => (
                                            <button
                                              key={c.id}
                                              type="button"
                                              onClick={() => {
                                                setDuoClient(c.id.toString());
                                                setDuoClientSearch('');
                                                setIsDuoClientDropdownOpen(false);
                                              }}
                                              className="w-full flex items-center justify-between p-2 rounded-lg hover:bg-indigo-50/60 dark:hover:bg-indigo-950/20 text-left transition-colors"
                                            >
                                              <div className="min-w-0">
                                                <p className="text-xs font-bold text-gray-900 dark:text-white truncate">
                                                  {c.nombre}
                                                </p>
                                                {c.telefono && (
                                                  <p className="text-[10px] text-gray-400 truncate">
                                                    {c.telefono}
                                                  </p>
                                                )}
                                              </div>
                                              <span className="text-[10px] font-bold text-indigo-600 dark:text-indigo-400">
                                                Elegir
                                              </span>
                                            </button>
                                          ))}
                                          <button
                                            type="button"
                                            onClick={() => {
                                              setQuickClientModal({
                                                isOpen: true,
                                                mode: 'duo',
                                                name: '',
                                                phone: '',
                                                isSubmitting: false
                                              });
                                            }}
                                            className="w-full flex items-center gap-1.5 p-2 text-indigo-600 hover:bg-indigo-50/50 rounded-lg text-xs font-bold"
                                          >
                                            <UserPlus size={12} /> + Registrar nuevo cliente
                                          </button>
                                        </>
                                      );
                                    })()}
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        </div>
                      )}

                      {/* Panel Expandible 3: Notas */}
                      {(showNotesField || Boolean(formNotes.trim())) && (
                        <div className="p-3 rounded-2xl border border-amber-200 dark:border-amber-900/50 bg-amber-50/30 dark:bg-amber-950/15 space-y-1.5 animate-fadeIn">
                          <div className="flex items-center justify-between">
                            <label className="text-xs font-bold text-gray-700 dark:text-gray-300">
                              📝 Notas de la cita
                            </label>
                            <button
                              type="button"
                              onClick={() => { setFormNotes(''); setShowNotesField(false); }}
                              className="text-[10px] font-bold text-gray-400 hover:text-rose-500"
                            >
                              Quitar ✕
                            </button>
                          </div>
                          <textarea
                            disabled={isSubmitting}
                            value={formNotes}
                            onChange={(e) => setFormNotes(e.target.value)}
                            placeholder="Ej: Alérgica a ciertos productos, preferencias especiales..."
                            rows={2}
                            className="w-full resize-none rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-card px-3 py-2 text-xs text-gray-800 dark:text-white placeholder-gray-400 focus:border-primary focus:outline-none"
                          />
                        </div>
                      )}

                      {/* Panel Expandible 4: Origen */}
                      {(showOrigenField || formOrigenCita !== 'organico') && (
                        <div className="p-3 rounded-2xl border border-purple-200 dark:border-purple-900/50 bg-purple-50/30 dark:bg-purple-950/15 space-y-1.5 animate-fadeIn">
                          <div className="flex items-center justify-between">
                            <label className="text-xs font-bold text-gray-700 dark:text-gray-300">
                              📢 Origen de la cita
                            </label>
                            <button
                              type="button"
                              onClick={() => { setFormOrigenCita('organico'); setShowOrigenField(false); }}
                              className="text-[10px] font-bold text-gray-400 hover:text-rose-500"
                            >
                              Cerrar ✕
                            </button>
                          </div>
                          <div className="relative">
                            <select
                              disabled={isSubmitting}
                              value={formOrigenCita}
                              onChange={(e) => setFormOrigenCita(e.target.value)}
                              className="w-full appearance-none rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-card px-3 py-2 pr-8 text-xs font-semibold text-gray-800 dark:text-white focus:border-primary focus:outline-none"
                            >
                              <option value="organico">Orgánico (Amistades, De paso, etc.)</option>
                              <option value="fb_ads">Facebook Ads</option>
                              <option value="recordatorio_mantenimiento">Recordatorio Mantenimiento</option>
                              <option value="whatsapp_marketing">WhatsApp Marketing Semanal</option>
                              <option value="recordatorio_24h">Recordatorio 24h</option>
                              <option value="retencion_35">Retención 35 días</option>
                              <option value="retencion_60">Retención 60 días</option>
                              <option value="retencion_90">Retención 90 días</option>
                            </select>
                            <ChevronRight size={14} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 rotate-90 text-gray-400" />
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Spacer for footer */}
                    <div className="h-2" />
                  </form>
                )}
              </div>

              {/* ── Footer sticky — SIEMPRE visible y con safe-area nativo ───────────────────────── */}
              <div
                className="sticky bottom-0 flex-shrink-0 px-5 pt-3 border-t border-gray-100 dark:border-white/10 bg-white dark:bg-dark-card z-10"
                style={{ paddingBottom: 'max(0.85rem, env(safe-area-inset-bottom, 0.85rem))' }}
              >
                <div className="flex gap-3">
                  {!formSuccess && (
                    <button
                      type="button"
                      disabled={isSubmitting}
                      onClick={() => { setIsNewApptModalOpen(false); setFormError(null); setFormSuccess(null); }}
                      className="flex-1 rounded-2xl border-2 border-gray-200 bg-transparent py-3 text-sm font-semibold text-gray-600 transition-all hover:bg-gray-50 active:scale-95 dark:border-dark-border dark:text-gray-300 dark:hover:bg-dark-bg disabled:opacity-50"
                    >
                      Cancelar
                    </button>
                  )}
                  <button
                    type={formSuccess ? "button" : "submit"}
                    form={formSuccess ? undefined : "nueva-cita-form"}
                    disabled={isSubmitting || (!formSuccess && selectedServices.length === 0)}
                    onClick={formSuccess ? () => { setIsNewApptModalOpen(false); setFormError(null); setFormSuccess(null); } : undefined}
                    className="flex-[2] flex items-center justify-center gap-2 rounded-2xl py-3 text-sm font-bold text-white transition-all hover:shadow-xl active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed btn-primary"
                  >
                    {isSubmitting ? (
                      <>
                        <Loader2 size={16} className="animate-spin" />
                        <span>Agendando...</span>
                      </>
                    ) : formSuccess ? (
                      <>
                        <Sparkles size={16} />
                        <span>¡Listo!</span>
                      </>
                    ) : (
                      <>
                        <CalendarClock size={16} />
                        <span>
                          Confirmar {(selectedServices.length > 0) ? (
                            selectedServices.length > 1 ? `${selectedServices.length} Servicios` : 'Cita'
                          ) : 'Cita'}
                        </span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              {/* ══════════════════════════════════════════════════════════════
                  MODAL DEDICADO: SELECTOR DE SERVICIOS (Full-Featured Modal)
                  ══════════════════════════════════════════════════════════════ */}
              {isServiceModalOpen && (
                <div className="fixed inset-0 z-[120] flex flex-col justify-end sm:items-center sm:justify-center animate-fade-in">
                  {/* Backdrop */}
                  <div
                    className="absolute inset-0 bg-black/60 backdrop-blur-sm"
                    onClick={() => setIsServiceModalOpen(false)}
                  />

                  {/* Panel */}
                  <div
                    className="relative z-10 w-full flex flex-col rounded-t-[28px] sm:rounded-3xl bg-white dark:bg-dark-card shadow-2xl sm:max-w-xl h-[88dvh] max-h-[88dvh] overflow-hidden"
                  >
                    {/* Header */}
                    <div className="p-4 border-b border-gray-100 dark:border-dark-border flex-shrink-0 bg-gray-50/80 dark:bg-dark-bg/60">
                      <div className="flex items-center justify-between mb-3">
                        <div className="flex items-center gap-2">
                          <span className="text-xl">💎</span>
                          <div>
                            <h3 className="text-base font-black text-gray-900 dark:text-white leading-tight">
                              Catálogo de Servicios
                            </h3>
                            <p className="text-[11px] text-gray-500 dark:text-gray-400">
                              Selecciona uno o más servicios para la cita
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => setIsServiceModalOpen(false)}
                          className="h-9 w-9 rounded-full bg-gray-200/80 dark:bg-dark-border flex items-center justify-center text-gray-600 dark:text-gray-300 active:scale-90 transition-transform"
                        >
                          <X size={16} />
                        </button>
                      </div>

                      {/* Buscador interactivo */}
                      <div className="relative">
                        <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" />
                        <input
                          type="text"
                          autoFocus
                          placeholder="Buscar por nombre o precio..."
                          value={serviceModalSearch}
                          onChange={(e) => setServiceModalSearch(e.target.value)}
                          className="w-full pl-9 pr-8 py-2.5 rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-bg text-sm text-gray-800 dark:text-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-primary/20"
                        />
                        {serviceModalSearch && (
                          <button
                            type="button"
                            onClick={() => setServiceModalSearch('')}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-gray-400 hover:text-gray-600"
                          >
                            <X size={14} />
                          </button>
                        )}
                      </div>

                      {/* Categorías Filter Tabs */}
                      <div className="flex gap-1.5 overflow-x-auto pt-2.5 pb-0.5 scrollbar-hide">
                        <button
                          type="button"
                          onClick={() => setServiceModalCategory('todos')}
                          className={`flex-shrink-0 px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${
                            serviceModalCategory === 'todos'
                              ? 'bg-primary text-white shadow-sm'
                              : 'bg-white dark:bg-dark-bg text-gray-600 dark:text-gray-300 border border-gray-200 dark:border-dark-border'
                          }`}
                        >
                          ✨ Todos ({services.length})
                        </button>
                        {(() => {
                          const seenModalCats = new Set<string>();
                          const modalUniqueCats = categoriasList.filter(c => {
                            if (!c.activo) return false;
                            const norm = c.nombre.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
                            if (!norm || seenModalCats.has(norm)) return false;
                            seenModalCats.add(norm);
                            return true;
                          });

                          return modalUniqueCats.map((cat) => {
                            const val = cat.nombre.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
                            const isCatActive = serviceModalCategory === val;
                            const emoji = getCatEmoji(cat.nombre, cat.emoji);
                            const count = services.filter(s => {
                              const sCat = (s.categoria || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
                              if (sCat) return sCat === val || sCat.includes(val) || val.includes(sCat);
                              const sName = (s.name || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
                              return sName.includes(val);
                            }).length;

                            return (
                              <button
                                key={cat.id}
                                type="button"
                                onClick={() => setServiceModalCategory(val)}
                                className={`flex-shrink-0 flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${
                                  isCatActive
                                    ? 'bg-primary text-white shadow-sm'
                                    : 'bg-white dark:bg-dark-bg text-gray-600 dark:text-gray-300 border border-gray-200 dark:border-dark-border'
                                }`}
                              >
                                <span>{emoji}</span>
                                <span>{cat.nombre}</span>
                                <span className={`text-[10px] opacity-70`}>({count})</span>
                              </button>
                            );
                          });
                        })()}
                      </div>
                    </div>

                    {/* Lista de Servicios */}
                    <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
                      {(() => {
                        const q = serviceModalSearch.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
                        const filtered = services.filter(s => {
                          const matchesQuery = !q || s.name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').includes(q) || String(s.price).includes(q);
                          if (!matchesQuery) return false;
                          if (serviceModalCategory === 'todos') return true;

                          const sCat = (s.categoria || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
                          if (sCat) return sCat === serviceModalCategory || sCat.includes(serviceModalCategory) || serviceModalCategory.includes(sCat);
                          const name = (s.name || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
                          return name.includes(serviceModalCategory);
                        });

                        if (filtered.length === 0) {
                          return (
                            <div className="flex flex-col items-center justify-center py-16 text-center">
                              <span className="text-4xl mb-2">🔍</span>
                              <p className="text-sm font-bold text-gray-700 dark:text-gray-200">No se encontraron servicios</p>
                              <p className="text-xs text-gray-400 mt-1">Prueba con otro término de búsqueda o categoría</p>
                            </div>
                          );
                        }

                        return filtered.map((s) => {
                          const isSelected = selectedServices.some(ss => ss.servicio === s.name);
                          const isVar = (s as any).es_variable;

                          return (
                            <div
                              key={s.id}
                              onClick={() => {
                                if (isSelected) {
                                  setSelectedServices(prev => prev.filter(ss => ss.servicio !== s.name));
                                } else {
                                  if (isVar) {
                                    setVariablePriceInput(String((s as any).price || ''));
                                    setVariablePricePendingSvc(s);
                                    setIsServiceModalOpen(false);
                                    return;
                                  }
                                  const svcCat = (s as any).categoria || formCategoria || '';
                                  const sId = formStaffId ? parseInt(formStaffId) : null;
                                  const sName = sId ? staffList.find(sl => sl.id === sId)?.nombre : undefined;
                                  setSelectedServices(prev => [...prev, {
                                    servicio: s.name,
                                    duracion_min: (s as any).durationMin || (s as any).duration || 60,
                                    precio: (s as any).price || 0,
                                    categoria: svcCat,
                                    staff_id: sId,
                                    _staffName: sName,
                                  }]);
                                }
                              }}
                              className={`flex items-center justify-between p-3.5 rounded-2xl border-2 cursor-pointer transition-all active:scale-[0.99] ${
                                isSelected
                                  ? 'border-primary bg-primary/10 dark:bg-primary/20 shadow-sm'
                                  : 'border-gray-100 dark:border-dark-border bg-gray-50/70 dark:bg-dark-bg hover:border-gray-300 dark:hover:border-gray-600'
                              }`}
                            >
                              <div className="flex items-center gap-3 min-w-0 flex-1">
                                <div className={`h-10 w-10 rounded-xl flex items-center justify-center font-bold text-sm shrink-0 transition-colors ${
                                  isSelected ? 'bg-primary text-white shadow-sm' : 'bg-gray-200/80 dark:bg-dark-border text-gray-600 dark:text-gray-300'
                                }`}>
                                  {isSelected ? <CheckCircle size={20} /> : <Plus size={18} />}
                                </div>
                                <div className="min-w-0 flex-1">
                                  <p className={`text-sm font-bold truncate leading-tight ${isSelected ? 'text-primary dark:text-primary' : 'text-gray-900 dark:text-white'}`}>
                                    {s.name}
                                  </p>
                                  <div className="flex items-center gap-2 mt-1 text-[11px] text-gray-500 dark:text-gray-400">
                                    <span className="flex items-center gap-1">
                                      <Clock size={11} />
                                      {(s as any).durationMin || (s as any).duration || 60} min
                                    </span>
                                    {s.categoria && (
                                      <span className="capitalize px-1.5 py-0.2 rounded-md bg-gray-200/60 dark:bg-dark-border text-[10px]">
                                        {s.categoria}
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </div>

                              <div className="text-right pl-3 shrink-0">
                                <span className={`text-sm font-black block ${isSelected ? 'text-primary' : 'text-gray-900 dark:text-white'}`}>
                                  {isVar ? '✏️ Variable' : `S/ ${(Number(s.price) || 0).toFixed(2)}`}
                                </span>
                                <span className="text-[10px] text-gray-400 block font-medium">
                                  {isSelected ? 'Seleccionado' : 'Tocar para añadir'}
                                </span>
                              </div>
                            </div>
                          );
                        });
                      })()}
                    </div>

                    {/* Footer de Selección */}
                    <div
                      className="p-4 border-t border-gray-100 dark:border-dark-border bg-white dark:bg-dark-card flex items-center justify-between gap-3 flex-shrink-0"
                      style={{ paddingBottom: 'max(1rem, env(safe-area-inset-bottom, 1rem))' }}
                    >
                      <div>
                        <p className="text-xs font-bold text-gray-500 dark:text-gray-400">
                          {selectedServices.length} servicio(s) seleccionado(s)
                        </p>
                        <p className="text-base font-black text-gray-900 dark:text-white">
                          Total: S/ {selectedServices.reduce((acc, s) => acc + (Number(s.precio) || 0), 0).toFixed(2)}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setIsServiceModalOpen(false)}
                        className="btn-primary px-6 py-3 rounded-2xl text-sm font-bold text-white shadow-lg shadow-primary/30 active:scale-95 transition-transform"
                      >
                        ✓ Listo
                      </button>
                    </div>
                  </div>
                </div>
              )}

            </div>
          </BottomSheet>
        );
      })()}

      {/* --- DETAILS MODAL: Bottom Sheet en mobile, centered en desktop --- */}
      {
        selectedAppointment && (
          <BottomSheet
            isOpen={!!selectedAppointment}
            onClose={() => { setSelectedAppointment(null); setIsRescheduling(false); setRescheduleDate(''); setRescheduleTime(''); setIsEditingQuickPrice(false); setQuickPriceValue(0); setShowDeleteConfirm(false); }}
            maxHeight="90dvh"
            showCloseButton={false}
            noScroll={true}
          >
            <div className="flex flex-col w-full h-full" style={{ minHeight: 0 }}>
              {/* Modal Header — fijo */}
              <div className="flex-shrink-0 flex items-center justify-between border-b border-gray-100 bg-gray-50 px-6 py-4 dark:border-dark-border dark:bg-[#252525]">
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-lg font-bold text-gray-900 dark:text-white">Detalles de la Cita</h2>
                    {selectedAppointment.isAiGenerated && (
                      <span className="flex items-center gap-1 rounded bg-purple-100 px-2 py-0.5 text-[10px] font-bold uppercase text-purple-700 dark:bg-purple-900/40 dark:text-purple-300">
                        <Bot size={12} /> Nilah IA
                      </span>
                    )}
                    {!isEditingAppointment && selectedAppointment.estado !== 'Cancelada' && (
                      <button
                        onClick={handleStartEdit}
                        className="ml-2 rounded-full p-1.5 text-gray-500 hover:bg-gray-100 hover:text-primary dark:text-gray-400 dark:hover:bg-gray-700"
                        title="Editar Cita"
                      >
                        <Pencil size={14} />
                      </button>
                    )}
                  </div>
                  <p className="text-xs text-gray-500">ID: #{selectedAppointment.id}</p>
                </div>
                <button onClick={() => { setSelectedAppointment(null); setIsRescheduling(false); setRescheduleDate(''); setRescheduleTime(''); setIsEditingQuickPrice(false); setQuickPriceValue(0); setShowDeleteConfirm(false); }} className="rounded-full p-1 hover:bg-gray-200 dark:hover:bg-gray-700">
                  <X size={20} className="text-gray-500" />
                </button>
              </div>

              {/* Cuerpo scrolleable */}
              <div className="flex-1 overflow-y-auto overscroll-contain" style={{ WebkitOverflowScrolling: 'touch' as any }}>
              <div className="p-6">
                {/* 1. Appointment Info - Edit Mode or View Mode */}
                {isEditingAppointment ? (
                  <div className="mb-6 rounded-xl border border-blue-100 bg-blue-50/50 p-4 dark:border-blue-900/30 dark:bg-blue-900/10">
                    <div className="mb-3">
                      <label className="mb-1 block text-xs font-bold uppercase text-gray-500">Servicio</label>
                      <select
                        value={editService}
                        onChange={(e) => {
                          const newService = e.target.value;
                          setEditService(newService);
                          const sObj = services.find(s => s.name === newService);
                          if (sObj) setEditPrice(sObj.price);
                        }}
                        className="w-full rounded-lg border border-gray-300 bg-white p-2 text-sm dark:border-gray-600 dark:bg-dark-bg dark:text-white"
                      >
                        {services.map(s => <option key={s.id} value={s.name}>{s.name}</option>)}
                      </select>
                    </div>
                    <div className="mb-3 grid grid-cols-2 gap-3">
                      <div>
                        <label className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-gray-500">Fecha</label>
                        <input
                          type="date"
                          value={editDate}
                          onChange={(e) => setEditDate(e.target.value)}
                          className="w-full rounded-xl border border-gray-300 bg-white p-3 text-base font-medium shadow-sm focus:border-primary focus:ring-2 focus:ring-primary/20 dark:border-gray-600 dark:bg-dark-bg dark:text-white"
                        />
                      </div>
                      <div>
                        <label className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-gray-500">Hora</label>
                        <input
                          type="time"
                          value={editTime}
                          onChange={(e) => setEditTime(e.target.value)}
                          className="w-full rounded-xl border border-gray-300 bg-white p-3 text-base font-medium shadow-sm focus:border-primary focus:ring-2 focus:ring-primary/20 dark:border-gray-600 dark:bg-dark-bg dark:text-white"
                        />
                      </div>
                    </div>
                    <div className="mb-3">
                      <label className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-gray-500">Precio (S/)</label>
                      <input
                        type="number"
                        value={editPrice}
                        onChange={(e) => setEditPrice(e.target.value)}
                        className="w-full rounded-xl border border-gray-300 bg-white p-3 text-base font-medium shadow-sm focus:border-primary focus:ring-2 focus:ring-primary/20 dark:border-gray-600 dark:bg-dark-bg dark:text-white"
                        step="0.01"
                        min="0"
                      />
                    </div>
                    <div className="mb-5">
                      <label className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-gray-500">
                        💰 Adelanto / Depósito (S/)
                      </label>
                      <div className="relative">
                        <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm font-bold text-gray-400">S/</span>
                        <input
                          type="number"
                          value={editAdelanto}
                          onChange={(e) => setEditAdelanto(e.target.value)}
                          placeholder="0.00"
                          className="w-full rounded-xl border border-gray-300 bg-white pl-9 pr-3 p-3 text-base font-medium shadow-sm focus:border-primary focus:ring-2 focus:ring-primary/20 dark:border-gray-600 dark:bg-dark-bg dark:text-white"
                          step="0.01"
                          min="0"
                        />
                      </div>
                      {Number(editAdelanto) > 0 && (
                        <p className="mt-1.5 text-[11px] text-green-600 dark:text-green-400 font-medium flex items-center gap-1">
                          <CheckCircle size={11} />
                          Saldo a cobrar: S/ {Math.max(0, Number(editPrice) - Number(editAdelanto)).toFixed(2)}
                        </p>
                      )}
                    </div>
                    <div className="flex gap-3">
                      <button
                        onClick={handleSaveEdit}
                        disabled={isEditSubmitting}
                        className="flex-1 flex items-center justify-center gap-2 rounded-xl bg-primary py-3.5 text-sm font-bold text-white shadow-lg shadow-primary/30 hover:bg-primary/90 disabled:opacity-50"
                      >
                        {isEditSubmitting ? <Loader2 size={18} className="animate-spin" /> : <Save size={18} />}
                        Guardar Cambios
                      </button>
                      <button
                        onClick={handleCancelEdit}
                        disabled={isEditSubmitting}
                        className="flex-1 rounded-xl border border-gray-300 bg-white py-3.5 text-sm font-bold text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:bg-dark-bg dark:text-gray-300"
                      >
                        Cancelar
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="mb-6 grid grid-cols-2 gap-4">
                    <div className="rounded-xl border border-gray-100 bg-white p-3 shadow-sm dark:border-dark-border dark:bg-dark-bg">
                      <div className="flex items-center gap-2 mb-1">
                        <CalendarIcon size={16} className="text-primary" />
                        <span className="text-xs font-bold text-gray-500">FECHA Y HORA</span>
                      </div>
                      <p className="font-semibold text-gray-900 dark:text-white text-sm leading-relaxed">{formatDateTimeLima(selectedAppointment.fecha)}</p>
                    </div>
                    <div className={`rounded-xl border border-gray-100 bg-white p-3 shadow-sm dark:border-dark-border dark:bg-dark-bg flex flex-col justify-center transition-all ${isEditingQuickPrice ? 'col-span-2 ring-2 ring-primary/20' : ''}`}>
                      <div className="flex items-center justify-between mb-1">
                        <div className="flex items-center gap-2">
                          <DollarSign size={16} className="text-green-500" />
                          <span className="text-xs font-bold text-gray-500">PRECIO FINAL</span>
                        </div>
                        {!isEditingQuickPrice && selectedAppointment.estado !== 'Cancelada' && (
                          <button
                            onClick={() => {
                              setQuickPriceValue(selectedAppointment.precio || 0);
                              setIsEditingQuickPrice(true);
                            }}
                            className="rounded-lg p-2 text-gray-400 hover:bg-gray-100 hover:text-primary dark:hover:bg-gray-800 transition-colors"
                            title="Ajustar precio final (ej. agregos o extensiones)"
                          >
                            <Pencil size={16} />
                          </button>
                        )}
                      </div>
                      {isEditingQuickPrice ? (
                        <div className="flex flex-col gap-3 mt-2">
                          <div className="relative w-full">
                            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-base font-bold text-gray-400">S/</span>
                            <input
                              type="number"
                              min="0"
                              step="0.5"
                              value={quickPriceValue}
                              onChange={(e) => setQuickPriceValue(e.target.value)}
                              className="w-full rounded-xl border-2 border-primary/30 bg-white pl-9 pr-3 py-3 text-lg font-black text-gray-900 focus:outline-none focus:border-primary focus:ring-4 focus:ring-primary/20 dark:bg-dark-bg dark:text-white"
                              autoFocus
                            />
                          </div>
                          <div className="flex gap-2">
                            <button
                              onClick={() => setIsEditingQuickPrice(false)}
                              disabled={isQuickPriceSubmitting}
                              className="flex-1 flex items-center justify-center gap-2 rounded-xl bg-gray-100 py-3 text-sm font-bold text-gray-600 hover:bg-gray-200 dark:bg-gray-800 dark:text-gray-300 dark:hover:bg-gray-700 disabled:opacity-50"
                            >
                              <X size={18} />
                              Cancelar
                            </button>
                            <button
                              onClick={handleQuickPriceSave}
                              disabled={isQuickPriceSubmitting}
                              className="flex-[2] flex items-center justify-center gap-2 rounded-xl bg-green-500 py-3 text-sm font-bold text-white shadow-lg shadow-green-500/30 hover:bg-green-600 disabled:opacity-50"
                            >
                              {isQuickPriceSubmitting ? <Loader2 size={18} className="animate-spin" /> : <CheckCircle size={18} />}
                              Guardar
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div>
                          <p className="font-semibold text-gray-900 dark:text-white mt-1 text-base">S/ {(selectedAppointment.precio || 0).toFixed(2)}</p>
                          {selectedAppointment.requiere_deposito && (
                            <div className="mt-1 flex items-center gap-1.5 rounded-md bg-green-50 px-2 py-1 dark:bg-green-900/20">
                              <CheckCircle size={12} className="text-green-600 dark:text-green-400" />
                              <span className="text-[10px] font-bold uppercase text-green-700 dark:text-green-400">
                                Adelanto: S/ {selectedAppointment.monto_deposito}
                              </span>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                    {/* STAFF INFO */}
                    <div className="rounded-xl border border-gray-100 bg-white p-3 shadow-sm dark:border-dark-border dark:bg-dark-bg col-span-2">
                      <div className="flex items-center gap-2 mb-1">
                        <User size={16} className="text-blue-500" />
                        <span className="text-xs font-bold text-gray-500">STAFF ASIGNADO</span>
                      </div>
                      <p className="font-semibold text-gray-900 dark:text-white">
                        {selectedAppointment.staff_id
                          ? staffList.find(s => s.id === selectedAppointment.staff_id)?.nombre || 'Desconocido'
                          : 'Sin Asignar'}
                      </p>
                    </div>
                  </div>
                )}

                {/* 2. Client Context */}
                {(() => {
                  const client = getClientContext(selectedAppointment);
                  const shield = getClientShield(selectedAppointment);
                  const telefono = getClientPhone(selectedAppointment);

                  return (
                    <div className="mb-6 rounded-xl border border-gray-100 bg-gray-50 p-4 dark:border-dark-border dark:bg-dark-bg">
                      <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-gray-400">Cliente</h3>
                      <div className="flex items-start justify-between">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="text-lg font-bold text-gray-900 dark:text-white">
                              {getDisplayName(selectedAppointment)}
                            </span>
                            {client && renderShield(shield)}
                          </div>
                          <div className="mt-2 space-y-1">
                            <div className="flex items-center gap-2 text-sm text-gray-600 dark:text-gray-400">
                              <Phone size={14} className="text-primary" />
                              <span>{telefono}</span>
                            </div>
                            <div className="flex gap-2 mt-1">
                              <span className="rounded bg-gray-200 px-1.5 py-0.5 text-[10px] font-bold text-gray-600 dark:bg-gray-700 dark:text-gray-300">
                                {client?.categoria || 'Regular'}
                              </span>
                              <span className="text-xs text-gray-500">
                                Servicio: <span className="font-medium">{selectedAppointment.servicio}</span>
                              </span>
                            </div>
                          </div>
                        </div>
                        {client && (
                          <div className="text-right">
                            <span className="block text-xl font-bold text-primary">{client.total_visitas}</span>
                            <span className="text-[10px] uppercase text-gray-400">Visitas</span>
                          </div>
                        )}
                      </div>

                      {/* Extended Props Section */}
                      {(selectedAppointment as any)._extendedProps && Object.keys((selectedAppointment as any)._extendedProps).length > 0 && (
                        <div className="mt-4 pt-3 border-t border-gray-200 dark:border-dark-border">
                          <h4 className="text-[10px] font-bold uppercase text-gray-400 mb-2">Información Adicional</h4>
                          <div className="grid grid-cols-2 gap-2 text-xs">
                            {Object.entries((selectedAppointment as any)._extendedProps).map(([key, value]) => (
                              key !== 'cliente_id' && key !== 'nombre_cliente' && value && (
                                <div key={key} className="flex justify-between bg-white dark:bg-dark-card rounded px-2 py-1">
                                  <span className="text-gray-500 capitalize">{key.replace(/_/g, ' ')}:</span>
                                  <span className="font-medium text-gray-700 dark:text-gray-300">{String(value)}</span>
                                </div>
                              )
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })()}

                {/* 3. Communication Buttons */}
                {selectedAppointment.estado !== 'Cancelada' && (
                  <div className="mb-4">
                    <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-gray-400">Comunicación</h3>
                    <div className="flex gap-2">
                      {/* WhatsApp Reminder Button */}
                      {(() => {
                        const telefono = getClientPhone(selectedAppointment);
                        let cleanPhone = telefono.replace(/\D/g, '');
                        const countryCode = getSalonPhoneCode();
                        // Si el teléfono ya incluye el código de país al inicio, evitar duplicarlo
                        if (cleanPhone.startsWith(countryCode) && cleanPhone.length > 9) {
                          cleanPhone = cleanPhone.slice(countryCode.length);
                        }
                        const hasValidPhone = cleanPhone.length >= 8 && telefono !== 'No disponible';

                        return hasValidPhone ? (
                          <a
                            href={`https://wa.me/${countryCode}${cleanPhone}?text=${encodeURIComponent(generateWhatsAppMessage(selectedAppointment))}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="flex-1 flex items-center justify-center gap-2 rounded-lg bg-green-500 py-2.5 text-xs font-bold text-white shadow-lg shadow-green-500/30 transition-transform hover:scale-[1.02] hover:bg-green-400"
                          >
                            <MessageCircle size={16} />
                            Enviar Recordatorio
                          </a>
                        ) : (
                          <button
                            disabled
                            className="flex-1 flex items-center justify-center gap-2 rounded-lg bg-gray-200 py-2.5 text-xs font-bold text-gray-400 cursor-not-allowed dark:bg-gray-700"
                          >
                            <MessageCircle size={16} />
                            Sin teléfono
                          </button>
                        );
                      })()}

                      {/* Reschedule Button */}
                      <button
                        onClick={() => setIsRescheduling(!isRescheduling)}
                        className={`flex-1 flex items-center justify-center gap-2 rounded-lg py-2.5 text-xs font-bold transition-all ${isRescheduling
                          ? 'bg-blue-500 text-white shadow-lg shadow-blue-500/30'
                          : 'bg-blue-100 text-blue-700 hover:bg-blue-200 dark:bg-blue-900/30 dark:text-blue-400'}`}
                      >
                        <CalendarClock size={16} />
                        {isRescheduling ? 'Cancelar' : 'Reagendar'}
                      </button>
                    </div>

                    {/* Reschedule Form */}
                    {isRescheduling && (
                      <div className="mt-3 p-3 rounded-lg border border-blue-200 bg-blue-50 dark:border-blue-800 dark:bg-blue-900/20">
                        <p className="text-xs font-medium text-blue-700 dark:text-blue-400 mb-2">
                          Selecciona la nueva fecha y hora:
                        </p>
                        <div className="flex gap-2 mb-2">
                          <input
                            type="date"
                            value={rescheduleDate}
                            onChange={(e) => setRescheduleDate(e.target.value)}
                            className="flex-1 rounded-lg border border-blue-300 bg-white p-2 text-sm dark:border-blue-700 dark:bg-dark-bg dark:text-white"
                          />
                          <input
                            type="time"
                            value={rescheduleTime}
                            onChange={(e) => setRescheduleTime(e.target.value)}
                            className="w-28 rounded-lg border border-blue-300 bg-white p-2 text-sm dark:border-blue-700 dark:bg-dark-bg dark:text-white"
                          />
                        </div>
                        <button
                          onClick={handleReschedule}
                          disabled={!rescheduleDate || !rescheduleTime || isReschedulingSubmitting}
                          className="w-full flex items-center justify-center gap-2 rounded-lg bg-blue-600 py-2 text-xs font-bold text-white hover:bg-blue-500 disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                          {isReschedulingSubmitting ? (
                            <Loader2 size={14} className="animate-spin" />
                          ) : (
                            <CheckCircle size={14} />
                          )}
                          Confirmar Nueva Fecha
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {/* 4. Quick Actions - State Machine */}
                <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-gray-400">Acciones Rápidas</h3>

                {selectedAppointment.estado === 'Cancelada' ? (
                  /* ── Estado Terminal: Cancelada ── */
                  <div className="flex items-center gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 dark:border-rose-800/40 dark:bg-rose-900/15">
                    <Ban size={20} className="shrink-0 text-rose-500" />
                    <div>
                      <p className="text-sm font-bold text-rose-700 dark:text-rose-400">Cita cancelada</p>
                      <p className="text-xs text-rose-500 dark:text-rose-500/80">No hay acciones disponibles para esta cita.</p>
                    </div>
                  </div>

                ) : selectedAppointment.estado === 'Pendiente' ? (
                  /* ── Estado: Pendiente — Acción principal = Confirmar ── */
                  <div className="space-y-3">
                    {/* Confirmar — CTA principal */}
                    <button
                      onClick={() => handleUpdateStatus(selectedAppointment.id, 'Confirmada')}
                      disabled={isUpdatingStatus}
                      className="w-full flex items-center justify-center gap-2.5 rounded-xl bg-blue-600 py-3.5 text-sm font-bold text-white shadow-lg shadow-blue-500/30 transition-all hover:scale-[1.01] hover:bg-blue-500 disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      {isUpdatingStatus ? <Loader2 size={18} className="animate-spin" /> : <CheckCircle size={18} />}
                      Confirmar Cita ✓
                    </button>
                    {/* Acciones secundarias */}
                    <div className="grid grid-cols-3 gap-2">
                      <button
                        onClick={() => {
                          const apt = selectedAppointment;
                          const apptStartTime = new Date(apt.fecha).getTime();
                          const now = Date.now();
                          if (now > apptStartTime + 45 * 60000) {
                            setCompletionConfirmAppt(apt);
                            setCompletionSelectedOption('estimated');
                            setCompletionCustomTime('');
                          } else {
                            handleUpdateStatus(apt.id, 'Completada');
                          }
                        }}
                        disabled={isUpdatingStatus}
                        className="flex flex-col items-center justify-center gap-1 rounded-xl border border-emerald-200 bg-emerald-50 py-2.5 text-[10px] font-bold text-emerald-700 hover:bg-emerald-100 dark:border-emerald-800/40 dark:bg-emerald-900/20 dark:text-emerald-400 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                      >
                        {isUpdatingStatus ? <Loader2 size={16} className="animate-spin" /> : <ThumbsUp size={16} />}
                        Completada
                      </button>
                      <button
                        onClick={() => handleUpdateStatus(selectedAppointment.id, 'No-Show')}
                        disabled={isUpdatingStatus}
                        className="flex flex-col items-center justify-center gap-1 rounded-xl border border-gray-200 bg-gray-100 py-2.5 text-[10px] font-bold text-gray-600 hover:bg-gray-200 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-400 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                      >
                        {isUpdatingStatus ? <Loader2 size={16} className="animate-spin" /> : <Eye size={16} />}
                        No-Show
                      </button>
                      <button
                        onClick={() => handleUpdateStatus(selectedAppointment.id, 'Cancelada')}
                        disabled={isUpdatingStatus}
                        className="flex flex-col items-center justify-center gap-1 rounded-xl bg-red-100 py-2.5 text-[10px] font-bold text-red-600 hover:bg-red-200 dark:bg-red-900/30 dark:text-red-400 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                      >
                        {isUpdatingStatus ? <Loader2 size={16} className="animate-spin" /> : <Ban size={16} />}
                        Cancelar
                      </button>
                    </div>
                  </div>

                ) : selectedAppointment.estado === 'Confirmada' ? (
                  /* ── Estado: Confirmada — Acción principal = Completar ── */
                  <div className="space-y-3">
                    {/* Completar — CTA principal con Club Glow */}
                    <button
                      onClick={() => {
                        const apt = selectedAppointment;
                        const apptStartTime = new Date(apt.fecha).getTime();
                        const now = Date.now();
                        if (now > apptStartTime + 45 * 60000) {
                          setCompletionConfirmAppt(apt);
                          setCompletionSelectedOption('estimated');
                          setCompletionCustomTime('');
                        } else {
                          handleUpdateStatus(apt.id, 'Completada');
                        }
                      }}
                      disabled={isUpdatingStatus}
                      className="w-full flex items-center justify-between px-4 rounded-xl bg-gradient-to-r from-emerald-600 via-emerald-600 to-emerald-500 py-3.5 text-sm font-bold text-white shadow-lg shadow-emerald-500/30 transition-all hover:scale-[1.01] hover:brightness-105 disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      <div className="flex items-center gap-2">
                        {isUpdatingStatus ? <Loader2 size={18} className="animate-spin" /> : <ThumbsUp size={18} />}
                        <span>Marcar Completada</span>
                      </div>
                      <span className="flex items-center gap-1 px-2.5 py-1 rounded-full bg-black/30 border border-amber-300/40 text-[11px] font-extrabold text-[#f5d77f]">
                        <Sparkles size={12} className="text-[#f5d77f]" /> +1 Sello Glow
                      </span>
                    </button>
                    {/* Acciones secundarias */}
                    <div className="grid grid-cols-3 gap-2">
                      <button
                        onClick={() => handleUpdateStatus(selectedAppointment.id, 'Pendiente')}
                        disabled={isUpdatingStatus}
                        className="flex flex-col items-center justify-center gap-1 rounded-xl border border-amber-200 bg-amber-50 py-2.5 text-[10px] font-bold text-amber-700 hover:bg-amber-100 dark:border-amber-700/40 dark:bg-amber-900/20 dark:text-amber-400 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                      >
                        {isUpdatingStatus ? <Loader2 size={16} className="animate-spin" /> : <RefreshCw size={16} />}
                        Pendiente
                      </button>
                      <button
                        onClick={() => handleUpdateStatus(selectedAppointment.id, 'No-Show')}
                        disabled={isUpdatingStatus}
                        className="flex flex-col items-center justify-center gap-1 rounded-xl border border-gray-200 bg-gray-100 py-2.5 text-[10px] font-bold text-gray-600 hover:bg-gray-200 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-400 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                      >
                        {isUpdatingStatus ? <Loader2 size={16} className="animate-spin" /> : <Eye size={16} />}
                        No-Show
                      </button>
                      <button
                        onClick={() => handleUpdateStatus(selectedAppointment.id, 'Cancelada')}
                        disabled={isUpdatingStatus}
                        className="flex flex-col items-center justify-center gap-1 rounded-xl bg-red-100 py-2.5 text-[10px] font-bold text-red-600 hover:bg-red-200 dark:bg-red-900/30 dark:text-red-400 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                      >
                        {isUpdatingStatus ? <Loader2 size={16} className="animate-spin" /> : <Ban size={16} />}
                        Cancelar
                      </button>
                    </div>
                  </div>

                ) : selectedAppointment.estado === 'Completada' ? (
                  /* ── Estado: Completada — Solo revertir ── */
                  <div className="space-y-2">
                    <div className="flex items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 dark:border-emerald-800/40 dark:bg-emerald-900/15 mb-3">
                      <ThumbsUp size={18} className="shrink-0 text-emerald-600 dark:text-emerald-400" />
                      <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">¡Servicio completado! La clienta fue atendida.</p>
                    </div>
                    <button
                      onClick={() => handleUpdateStatus(selectedAppointment.id, 'Pendiente')}
                      disabled={isUpdatingStatus}
                      className="w-full flex items-center justify-center gap-2 rounded-xl border border-gray-300 bg-white py-3 text-xs font-bold text-gray-600 hover:bg-gray-50 dark:border-gray-600 dark:bg-dark-bg dark:text-gray-300 dark:hover:bg-gray-800 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                    >
                      {isUpdatingStatus ? <Loader2 size={16} className="animate-spin" /> : <RefreshCw size={16} />}
                      Revertir a Pendiente
                    </button>
                  </div>

                ) : selectedAppointment.estado === 'No-Show' ? (
                  /* ── Estado: No-Show — Solo revertir ── */
                  <div className="space-y-2">
                    <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-700/40 dark:bg-slate-800/30 mb-3">
                      <Eye size={18} className="shrink-0 text-slate-500" />
                      <p className="text-xs font-semibold text-slate-600 dark:text-slate-400">Registrado como No-Show. La clienta no se presentó.</p>
                    </div>
                    <button
                      onClick={() => handleUpdateStatus(selectedAppointment.id, 'Pendiente')}
                      disabled={isUpdatingStatus}
                      className="w-full flex items-center justify-center gap-2 rounded-xl border border-gray-300 bg-white py-3 text-xs font-bold text-gray-600 hover:bg-gray-50 dark:border-gray-600 dark:bg-dark-bg dark:text-gray-300 dark:hover:bg-gray-800 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                    >
                      {isUpdatingStatus ? <Loader2 size={16} className="animate-spin" /> : <RefreshCw size={16} />}
                      Revertir a Pendiente
                    </button>
                  </div>

                ) : (
                  /* ── Fallback: Reagendada u otro estado ── */
                  <div className="grid grid-cols-2 gap-3">
                    <button
                      onClick={() => {
                        const apt = selectedAppointment;
                        const apptStartTime = new Date(apt.fecha).getTime();
                        const now = Date.now();
                        if (now > apptStartTime + 45 * 60000) {
                          setCompletionConfirmAppt(apt);
                          setCompletionSelectedOption('estimated');
                          setCompletionCustomTime('');
                        } else {
                          handleUpdateStatus(apt.id, 'Completada');
                        }
                      }}
                      disabled={isUpdatingStatus}
                      className="flex items-center justify-center gap-2 rounded-xl bg-emerald-600 py-3 text-xs font-bold text-white shadow-lg shadow-emerald-500/30 hover:bg-emerald-500 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                    >
                      {isUpdatingStatus ? <Loader2 size={18} className="animate-spin" /> : <ThumbsUp size={18} />}
                      Completada
                    </button>
                    <button
                      onClick={() => handleUpdateStatus(selectedAppointment.id, 'Cancelada')}
                      disabled={isUpdatingStatus}
                      className="flex items-center justify-center gap-2 rounded-xl bg-red-100 py-3 text-xs font-bold text-red-600 hover:bg-red-200 dark:bg-red-900/30 dark:text-red-400 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                    >
                      {isUpdatingStatus ? <Loader2 size={18} className="animate-spin" /> : <Ban size={18} />}
                      Cancelar
                    </button>
                  </div>
                )}
              </div>

              {/* Delete Appointment Section (Staff + Admin) */}
              {(isAdmin || isStaff) && (
                <div className="px-6 pb-2 pt-0">
                  {!showDeleteConfirm ? (
                    <button
                      onClick={() => setShowDeleteConfirm(true)}
                      className="w-full flex items-center justify-center gap-2 rounded-xl border border-red-200 bg-red-50 py-2.5 text-xs font-bold text-red-600 hover:bg-red-100 dark:border-red-800/50 dark:bg-red-900/20 dark:text-red-400 dark:hover:bg-red-900/30 transition-colors"
                    >
                      <Trash2 size={14} />
                      Eliminar Cita
                    </button>
                  ) : (
                    <div className="rounded-xl border border-red-300 bg-red-50 dark:border-red-800 dark:bg-red-900/20 p-3">
                      <p className="text-xs font-bold text-red-700 dark:text-red-400 text-center mb-2">¿Eliminar esta cita permanentemente?</p>
                      <p className="text-[10px] text-red-600/80 dark:text-red-400/70 text-center mb-3">Esta acción no se puede deshacer.</p>
                      <div className="flex gap-2">
                        <button
                          onClick={handleDeleteAppointment}
                          disabled={isDeleteSubmitting}
                          className="flex-1 flex items-center justify-center gap-1 rounded-lg bg-red-600 py-2 text-xs font-bold text-white hover:bg-red-700 disabled:opacity-50"
                        >
                          {isDeleteSubmitting ? <Loader2 size={12} className="animate-spin" /> : <Trash2 size={12} />}
                          Sí, eliminar
                        </button>
                        <button
                          onClick={() => setShowDeleteConfirm(false)}
                          disabled={isDeleteSubmitting}
                          className="flex-1 rounded-lg border border-gray-300 bg-white py-2 text-xs font-bold text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:bg-dark-bg dark:text-gray-300 disabled:opacity-50"
                        >
                          Cancelar
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
              </div>{/* /scrollable body */}

              {/* Footer sticky: pipeline visual de estado */}
              <div className="sticky bottom-0 flex-shrink-0 bg-gray-50 px-4 py-3 dark:bg-[#252525] border-t border-gray-100 dark:border-dark-border">
                {/* Pipeline stepper: Pendiente → Confirmada → Completada */}
                {!['Cancelada', 'No-Show', 'Reagendada'].includes(selectedAppointment.estado) ? (
                  <div className="flex items-center justify-center gap-0">
                    {/* Step 1: Pendiente */}
                    <div className="flex flex-col items-center">
                      <div className={`w-7 h-7 rounded-full flex items-center justify-center text-[10px] font-black transition-all ${
                        ['Pendiente', 'Confirmada', 'Completada'].includes(selectedAppointment.estado)
                          ? 'bg-amber-500 text-white shadow-sm shadow-amber-400/50'
                          : 'bg-gray-200 text-gray-400 dark:bg-gray-700'
                      }`}>1</div>
                      <span className={`text-[9px] font-bold mt-0.5 ${selectedAppointment.estado === 'Pendiente' ? 'text-amber-600 dark:text-amber-400' : 'text-gray-400'}`}>Pendiente</span>
                    </div>
                    {/* Connector 1→2 */}
                    <div className={`w-8 h-0.5 mb-3 mx-0.5 transition-all ${
                      ['Confirmada', 'Completada'].includes(selectedAppointment.estado) ? 'bg-blue-500' : 'bg-gray-200 dark:bg-gray-700'
                    }`} />
                    {/* Step 2: Confirmada */}
                    <div className="flex flex-col items-center">
                      <div className={`w-7 h-7 rounded-full flex items-center justify-center text-[10px] font-black transition-all ${
                        ['Confirmada', 'Completada'].includes(selectedAppointment.estado)
                          ? 'bg-blue-500 text-white shadow-sm shadow-blue-400/50'
                          : 'bg-gray-200 text-gray-400 dark:bg-gray-700'
                      }`}>2</div>
                      <span className={`text-[9px] font-bold mt-0.5 ${selectedAppointment.estado === 'Confirmada' ? 'text-blue-600 dark:text-blue-400' : 'text-gray-400'}`}>Confirmada</span>
                    </div>
                    {/* Connector 2→3 */}
                    <div className={`w-8 h-0.5 mb-3 mx-0.5 transition-all ${
                      selectedAppointment.estado === 'Completada' ? 'bg-emerald-500' : 'bg-gray-200 dark:bg-gray-700'
                    }`} />
                    {/* Step 3: Completada */}
                    <div className="flex flex-col items-center">
                      <div className={`w-7 h-7 rounded-full flex items-center justify-center text-[10px] font-black transition-all ${
                        selectedAppointment.estado === 'Completada'
                          ? 'bg-emerald-500 text-white shadow-sm shadow-emerald-400/50'
                          : 'bg-gray-200 text-gray-400 dark:bg-gray-700'
                      }`}>✓</div>
                      <span className={`text-[9px] font-bold mt-0.5 ${selectedAppointment.estado === 'Completada' ? 'text-emerald-600 dark:text-emerald-400' : 'text-gray-400'}`}>Completada</span>
                    </div>
                  </div>
                ) : (
                  /* Estados terminales fuera del pipeline normal */
                  <div className="flex items-center justify-center gap-2">
                    <span className="text-xs text-gray-500 dark:text-gray-400">Estado:</span>
                    <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-bold ${STATUS_COLORS[selectedAppointment.estado]}`}>
                      {STATUS_LABELS[selectedAppointment.estado] || selectedAppointment.estado}
                    </span>
                  </div>
                )}
              </div>
            </div>
          </BottomSheet>
        )
      }

      {/* Quick Book Modal */}
      {/* Quick Book Modal Removed */}

      {/* FAB móvil blindado con createPortal en zona del pulgar */}
      {typeof document !== 'undefined' && createPortal(
        <button
          onClick={() => {
            const d = new Date();
            setNewDate(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`);
            setIsNewApptModalOpen(true);
          }}
          className="sm:hidden fixed z-[60] flex items-center gap-1.5 h-12 px-4 rounded-full bg-gradient-to-r from-violet-600 via-purple-600 to-pink-500 text-white text-xs font-bold shadow-lg shadow-violet-500/30 active:scale-95 transition-transform cursor-pointer"
          style={{
            bottom: 'calc(84px + env(safe-area-inset-bottom, 0px))',
            right: '16px',
          }}
          aria-label="Nueva Cita"
        >
          <Plus size={18} strokeWidth={2.5} />
          <span>Nueva Cita</span>
        </button>,
        document.body
      )}

      {/* 👤 MODAL INLINE DE CREACIÓN RÁPIDA DE CLIENTE */}
      {quickClientModal?.isOpen && typeof document !== 'undefined' && createPortal(
        <div
          className="fixed inset-0 z-[99999] flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-xs p-0 sm:p-4"
          onClick={() => !quickClientModal.isSubmitting && setQuickClientModal(null)}
        >
          <form
            onSubmit={handleQuickClientSubmit}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-t-3xl sm:rounded-2xl bg-white dark:bg-dark-card p-5 sm:p-6 shadow-2xl border border-gray-100 dark:border-dark-border space-y-4"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-primary/10 text-primary flex items-center justify-center">
                  <UserPlus size={18} />
                </div>
                <div>
                  <h3 className="text-base font-bold text-gray-900 dark:text-white leading-tight">
                    {quickClientModal.mode === 'duo' ? 'Nuevo Cliente 2 (Dúo)' : 'Registrar Nuevo Cliente'}
                  </h3>
                  <p className="text-xs text-gray-500 dark:text-gray-400">
                    Creación rápida para agendar cita
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={quickClientModal.isSubmitting}
                onClick={() => setQuickClientModal(null)}
                className="p-1.5 rounded-full text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-dark-750 transition-colors"
                aria-label="Cerrar"
              >
                <X size={16} />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1">
                  Nombre completo *
                </label>
                <input
                  type="text"
                  autoFocus
                  required
                  value={quickClientModal.name}
                  onChange={(e) => setQuickClientModal(prev => (prev ? { ...prev, name: e.target.value } : null))}
                  placeholder="Ej. María Pérez"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-gray-50 dark:bg-dark-bg border border-gray-200 dark:border-dark-border text-sm text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-primary/40"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1">
                  Teléfono / WhatsApp (opcional)
                </label>
                <input
                  type="tel"
                  value={quickClientModal.phone}
                  onChange={(e) => setQuickClientModal(prev => (prev ? { ...prev, phone: e.target.value } : null))}
                  placeholder="Ej. 987654321"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-gray-50 dark:bg-dark-bg border border-gray-200 dark:border-dark-border text-sm text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-primary/40"
                />
              </div>
            </div>

            <div className="flex flex-col-reverse sm:flex-row gap-2 sm:justify-end pt-1">
              <button
                type="button"
                disabled={quickClientModal.isSubmitting}
                onClick={() => setQuickClientModal(null)}
                className="w-full sm:w-auto px-4 py-2.5 rounded-xl text-xs sm:text-sm font-medium text-gray-700 dark:text-gray-200 bg-gray-100 dark:bg-dark-750 hover:bg-gray-200 dark:hover:bg-dark-700 transition-colors"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={quickClientModal.isSubmitting}
                className="w-full sm:w-auto px-5 py-2.5 rounded-xl text-xs sm:text-sm font-semibold text-white bg-[var(--color-brand)] hover:opacity-95 active:scale-98 transition-all disabled:opacity-60"
              >
                {quickClientModal.isSubmitting ? 'Creando...' : 'Crear cliente'}
              </button>
            </div>
          </form>
        </div>,
        document.body
      )}

      {/* 🔴 MODAL DE ERROR / AVISO CENTRADO PREMIUM */}
      {errorModalMsg && typeof document !== 'undefined' && createPortal(
        <div 
          className="fixed inset-0 z-[99999] flex items-center justify-center bg-black/60 backdrop-blur-md px-4 p-safe"
          style={{ animation: 'fadeInOverlay 0.2s ease-out' }}
          onClick={() => setErrorModalMsg(null)}
        >
          <div 
            className="w-full max-w-sm rounded-[28px] bg-white dark:bg-dark-card p-6 sm:p-7 shadow-2xl border border-gray-100 dark:border-dark-border text-center transform transition-all"
            style={{ animation: 'slideUpModal 0.25s cubic-bezier(0.16, 1, 0.3, 1)' }}
            onClick={e => e.stopPropagation()}
          >
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200/60 dark:border-amber-500/20 mb-4 shadow-sm">
              <AlertCircle className="h-8 w-8 text-amber-600 dark:text-amber-400" />
            </div>
            <h3 className="text-xl font-black text-gray-900 dark:text-white mb-2 tracking-tight">
              Aviso de Disponibilidad
            </h3>
            <p className="text-sm font-medium text-gray-600 dark:text-gray-300 mb-6 leading-relaxed">
              {errorModalMsg}
            </p>
            <div className="flex flex-col gap-2.5">
              {errorModalMsg.includes('Agendar igual (solo esta cita)') && (
                <button
                  type="button"
                  onClick={() => {
                    setAllowSingleOverbook(true);
                    setFormError(null);
                    setErrorModalMsg(null);
                    toast.success('Listo, ahora toca "Guardar Cita" para confirmar en paralelo.');
                  }}
                  className="w-full rounded-2xl bg-indigo-600 hover:bg-indigo-700 py-3.5 px-4 text-sm font-extrabold text-white transition-all active:scale-95 shadow-lg shadow-indigo-500/25"
                >
                  ⚡ Agendar igual (solo esta cita)
                </button>
              )}
              <button
                type="button"
                onClick={() => setErrorModalMsg(null)}
                className={
                  errorModalMsg.includes('Agendar igual (solo esta cita)')
                    ? 'w-full rounded-2xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-card py-3 px-4 text-sm font-bold text-gray-700 dark:text-gray-200 transition-all hover:bg-gray-50 dark:hover:bg-white/5 active:scale-95'
                    : 'w-full rounded-2xl bg-gradient-to-r from-primary to-violet-600 py-3.5 px-4 text-sm font-bold text-white transition-all hover:opacity-95 active:scale-95 shadow-lg shadow-primary/30'
                }
              >
                Entendido / Ajustar Horario
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* ⚠️ MODAL DE CONFIRMACIÓN DE HORARIO ESPECIAL / ALMUERZO FLEXIBLE */}
      {scheduleWarning && typeof document !== 'undefined' && createPortal(
        <div 
          className="fixed inset-0 z-[99999] flex items-center justify-center bg-black/60 backdrop-blur-md px-4 p-safe"
          style={{ animation: 'fadeInOverlay 0.2s ease-out' }}
          onClick={() => setScheduleWarning(null)}
        >
          <div 
            className="w-full max-w-sm rounded-[28px] bg-white dark:bg-dark-card p-6 sm:p-7 shadow-2xl border border-gray-100 dark:border-dark-border text-center transform transition-all"
            style={{ animation: 'slideUpModal 0.25s cubic-bezier(0.16, 1, 0.3, 1)' }}
            onClick={e => e.stopPropagation()}
          >
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200/60 dark:border-amber-500/20 mb-4 shadow-sm">
              <AlertTriangle className="h-8 w-8 text-amber-600 dark:text-amber-400" />
            </div>
            <h3 className="text-xl font-black text-gray-900 dark:text-white mb-2 tracking-tight">
              {scheduleWarning.title}
            </h3>
            <p className="text-sm font-medium text-gray-600 dark:text-gray-300 mb-3 leading-relaxed">
              {scheduleWarning.message}
            </p>
            <p className="text-xs text-amber-800 dark:text-amber-300 font-semibold mb-6 bg-amber-50/80 dark:bg-amber-950/40 py-2.5 px-3 rounded-xl border border-amber-200/60 dark:border-amber-800/40">
              ¿Deseas agendar esta cita de todas formas como excepción?
            </p>
            <div className="flex flex-col gap-2.5">
              <button
                type="button"
                onClick={() => {
                  const cb = scheduleWarning.onConfirm;
                  setScheduleWarning(null);
                  cb();
                }}
                className="w-full rounded-2xl bg-gradient-to-r from-primary to-violet-600 py-3.5 px-4 text-sm font-bold text-white transition-all hover:opacity-95 active:scale-95 shadow-lg shadow-primary/30"
              >
                Continuar y Agendar
              </button>
              <button
                type="button"
                onClick={() => setScheduleWarning(null)}
                className="w-full rounded-2xl bg-gray-100 hover:bg-gray-200 dark:bg-dark-bg dark:hover:bg-dark-border py-2.5 px-4 text-xs font-semibold text-gray-700 dark:text-gray-300 transition-colors"
              >
                Ajustar Horario
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* 🟢 BOTTOM SHEET UX 100% MOBILE: CONFIRMAR HORA DE TÉRMINO AL COMPLETAR */}
      <BottomSheet
        isOpen={!!completionConfirmAppt}
        onClose={() => setCompletionConfirmAppt(null)}
        maxHeight="60dvh"
        title=""
        showCloseButton={true}
      >
        {completionConfirmAppt && (() => {
          const appt = completionConfirmAppt;
          const startIso = appt.fecha;
          const durMin = (appt as any).duracion_min || 60;
          const startDate = new Date(startIso);
          const estimatedEndDate = new Date(startDate.getTime() + durMin * 60000);
          
          const formatTimeChip = (d: Date) => {
            const h = d.getHours();
            const m = d.getMinutes();
            const period = h >= 12 ? 'PM' : 'AM';
            const hour12 = h % 12 || 12;
            return `${hour12}:${String(m).padStart(2, '0')} ${period}`;
          };

          const estimatedTimeStr = formatTimeChip(estimatedEndDate);
          const nowTimeStr = formatTimeChip(new Date());

          const handleConfirmFinish = async () => {
            if (!completionConfirmAppt) return;
            let finalHoraFinIso: string | undefined = undefined;

            if (completionSelectedOption === 'estimated') {
              finalHoraFinIso = estimatedEndDate.toISOString();
            } else if (completionSelectedOption === 'now') {
              finalHoraFinIso = new Date().toISOString();
            } else if (completionSelectedOption === 'custom' && completionCustomTime) {
              try {
                const [ch, cm] = completionCustomTime.split(':').map(Number);
                const customDate = new Date(startDate);
                customDate.setHours(ch, cm, 0, 0);
                finalHoraFinIso = customDate.toISOString();
              } catch {
                finalHoraFinIso = estimatedEndDate.toISOString();
              }
            } else {
              finalHoraFinIso = estimatedEndDate.toISOString();
            }

            const targetId = completionConfirmAppt.id;
            setCompletionConfirmAppt(null);
            await handleUpdateStatus(targetId, 'Completada', finalHoraFinIso);
          };

          return (
            <div className="p-4 sm:p-5 flex flex-col gap-4">
              <div className="flex items-center gap-3">
                <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-400 shrink-0">
                  <CheckCircle size={22} />
                </div>
                <div className="min-w-0">
                  <h3 className="text-base font-black text-gray-900 dark:text-white leading-tight">
                    Completar Servicio
                  </h3>
                  <p className="text-xs text-gray-500 dark:text-gray-400 truncate mt-0.5">
                    {appt.nombre || (appt as any).nombre_cliente} · {appt.servicio}
                  </p>
                </div>
              </div>

              <div className="space-y-1">
                <p className="text-xs font-semibold text-gray-600 dark:text-gray-300">
                  ¿A qué hora terminó de atenderse a la clienta?
                </p>
                <p className="text-[11px] text-gray-400">
                  Esto asegura que el mensaje de agradecimiento y fidelización se envíe en el momento perfecto.
                </p>
              </div>

              {/* Opciones rápidas 1-tap */}
              <div className="grid grid-cols-1 gap-2">
                {/* Opción 1: A su hora habitual estimada (Recomendada) */}
                <button
                  type="button"
                  onClick={() => setCompletionSelectedOption('estimated')}
                  className={`flex items-center justify-between p-3.5 rounded-2xl border-2 text-left transition-all active:scale-[0.99] ${
                    completionSelectedOption === 'estimated'
                      ? 'border-emerald-500 bg-emerald-50/50 dark:bg-emerald-950/20 shadow-sm'
                      : 'border-gray-200 dark:border-dark-border bg-white dark:bg-dark-bg'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-black text-gray-900 dark:text-white">
                        A su hora estimada ({estimatedTimeStr})
                      </span>
                      <span className="px-1.5 py-0.2 rounded-md bg-emerald-100 text-emerald-700 dark:bg-emerald-900/50 dark:text-emerald-300 text-[10px] font-extrabold uppercase">
                        Sugerido
                      </span>
                    </div>
                    <p className="text-[11px] text-gray-500 dark:text-gray-400 mt-0.5">
                      Duró los {durMin} min habituales
                    </p>
                  </div>
                  <div className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 ${
                    completionSelectedOption === 'estimated'
                      ? 'border-emerald-500 bg-emerald-500 text-white'
                      : 'border-gray-300 dark:border-gray-600'
                  }`}>
                    {completionSelectedOption === 'estimated' && <CheckCircle size={12} strokeWidth={3} />}
                  </div>
                </button>

                {/* Opción 2: Hace un momento (Ahora) */}
                <button
                  type="button"
                  onClick={() => setCompletionSelectedOption('now')}
                  className={`flex items-center justify-between p-3.5 rounded-2xl border-2 text-left transition-all active:scale-[0.99] ${
                    completionSelectedOption === 'now'
                      ? 'border-emerald-500 bg-emerald-50/50 dark:bg-emerald-950/20 shadow-sm'
                      : 'border-gray-200 dark:border-dark-border bg-white dark:bg-dark-bg'
                  }`}
                >
                  <div className="min-w-0">
                    <span className="text-xs font-bold text-gray-900 dark:text-white">
                      Recién acaba de salir ({nowTimeStr})
                    </span>
                    <p className="text-[11px] text-gray-500 dark:text-gray-400 mt-0.5">
                      Terminó hace unos minutos
                    </p>
                  </div>
                  <div className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 ${
                    completionSelectedOption === 'now'
                      ? 'border-emerald-500 bg-emerald-500 text-white'
                      : 'border-gray-300 dark:border-gray-600'
                  }`}>
                    {completionSelectedOption === 'now' && <CheckCircle size={12} strokeWidth={3} />}
                  </div>
                </button>

                {/* Opción 3: Elegir otra hora */}
                <button
                  type="button"
                  onClick={() => setCompletionSelectedOption('custom')}
                  className={`flex flex-col gap-2 p-3.5 rounded-2xl border-2 text-left transition-all ${
                    completionSelectedOption === 'custom'
                      ? 'border-emerald-500 bg-emerald-50/50 dark:bg-emerald-950/20 shadow-sm'
                      : 'border-gray-200 dark:border-dark-border bg-white dark:bg-dark-bg'
                  }`}
                >
                  <div className="flex items-center justify-between w-full">
                    <span className="text-xs font-bold text-gray-900 dark:text-white">
                      Elegir otra hora específica
                    </span>
                    <div className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 ${
                      completionSelectedOption === 'custom'
                        ? 'border-emerald-500 bg-emerald-500 text-white'
                        : 'border-gray-300 dark:border-gray-600'
                    }`}>
                      {completionSelectedOption === 'custom' && <CheckCircle size={12} strokeWidth={3} />}
                    </div>
                  </div>
                  {completionSelectedOption === 'custom' && (
                    <div className="pt-1">
                      <input
                        type="time"
                        value={completionCustomTime}
                        onChange={(e) => setCompletionCustomTime(e.target.value)}
                        className="w-full rounded-xl border border-emerald-300 bg-white p-2.5 text-xs font-bold text-gray-800 dark:bg-dark-bg dark:text-white"
                      />
                    </div>
                  )}
                </button>
              </div>

              {/* Botón de Confirmación Principal 48px Touch Target con Club Glow */}
              <button
                type="button"
                onClick={handleConfirmFinish}
                disabled={isUpdatingStatus}
                className="w-full min-h-[48px] rounded-2xl bg-gradient-to-r from-emerald-600 via-emerald-600 to-emerald-500 hover:brightness-105 active:scale-98 text-white text-xs font-bold shadow-lg shadow-emerald-600/30 flex items-center justify-between px-4 transition-all mt-1"
              >
                <div className="flex items-center gap-2">
                  {isUpdatingStatus ? <Loader2 size={16} className="animate-spin" /> : <ThumbsUp size={16} />}
                  <span>Confirmar y Completar Cita</span>
                </div>
                <span className="flex items-center gap-1 px-2.5 py-1 rounded-full bg-black/30 border border-amber-300/40 text-[11px] font-extrabold text-[#f5d77f]">
                  <Sparkles size={12} className="text-[#f5d77f]" /> +1 Sello Glow ✨
                </span>
              </button>
            </div>
          );
        })()}
      </BottomSheet>

      {/* MODAL DE UPGRADE PRO CONTEXTUAL */}
      <ProUpgradeModal
        isOpen={isUpgradeModalOpen}
        onClose={() => setIsUpgradeModalOpen(false)}
        context={upgradeModalContext}
      />
    </div>
  );
};

export default CalendarPage;
