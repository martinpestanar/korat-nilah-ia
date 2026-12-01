import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight, CheckCircle2, Bot, Zap, Leaf, Sun, Moon, Star, Quote,
  MessageCircle, Calendar, Camera, Bell, Heart, BarChart3, Gift, Megaphone,
  ChevronDown, Shield, Phone, Clock, Users, Sparkles, X, Menu, Play, Info,
  FileText, Settings, Rocket, Package, Target, ShieldCheck, Wallet, Smartphone
} from 'lucide-react';
import { APP_NAME } from '../constants';
import { useTheme } from '../context/ThemeContext';
import { MorphingBlob, FloatingReactionBubbles, ParallaxTiltWrapper, NilahFlowDiagram, AnimatedCounter, NilahWhatsAppConvo, NilahWhatsAppPostVisita, NilahWhatsAppRetoque, NilahWhatsAppFestiva, ROISlotMachine, AgendaFillAnimation, DormantGridAwakening, MagneticCard, GradientText, NilahInboxMockup } from '../components/UI/AnimatedSVGs';
import { AudienceMarketplaceShowcase, LoyaltyEngineShowcase } from '../components/Landing/AudienceMarketplaceShowcase';
import AppDownloadSection from '../components/Landing/AppDownloadSection';
import { supabase } from '../services/supabase';
import { NilahLogo } from '../components/UI/NilahLogo';
import { NilahFlowSimulator } from '../components/Landing/NilahFlowSimulator';

const useIntersectionObserver = () => {
  // Disabled as per user request to remove animations
  const [visibleSections] = useState<Set<string>>(new Set());
  return visibleSections;
};

const LandingPage: React.FC = () => {
  const { theme, toggleTheme } = useTheme();
  const [openFaq, setOpenFaq] = useState<number | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [activeEngineFilter, setActiveEngineFilter] = useState<'all' | 'glow' | 'pro'>('all');
  const [activeCreativeTab, setActiveCreativeTab] = useState<'magic' | 'retouch' | 'free' | 'gallery'>('magic');

  // Mapping for Nilah Creative images
  const creativeImages = {
    magic: ['/creative/lashes-flyer.jpg', '/creative/nails-flyer.jpg'],
    retouch: '/creative/retouch-demo.jpg',
    free: '/creative/free-style-flyer.jpg',
    gallery: [
      { id: 1, src: 'https://images.unsplash.com/photo-1560869713-7d0a29430803?auto=format&fit=crop&w=400&q=80', tags: ['Balayage', 'Tendencia'] },
      { id: 2, src: 'https://images.unsplash.com/photo-1632345033845-814ca8883652?auto=format&fit=crop&w=400&q=80', tags: ['Acrílicas'] },
      { id: 3, src: 'https://images.unsplash.com/photo-1522337660859-02fbefca4702?auto=format&fit=crop&w=400&q=80', tags: ['Maquillaje'] },
      { id: 4, src: 'https://images.unsplash.com/photo-1580618672591-eb180b1a973f?auto=format&fit=crop&w=400&q=80', tags: ['Corte', 'Diseño'] },
      { id: 5, src: 'https://images.unsplash.com/photo-1559599101-f09722fb4948?auto=format&fit=crop&w=400&q=80', tags: ['Pestañas'] },
      { id: 6, src: 'https://images.unsplash.com/photo-1620331307312-74b880293d24?auto=format&fit=crop&w=400&q=80', tags: ['Tratamiento'] },
    ]
  };
  const [magicImageIndex, setMagicImageIndex] = useState(0);

  // Auto-carousel for magic tab
  useEffect(() => {
    if (activeCreativeTab !== 'magic') return;
    
    const interval = setInterval(() => {
      setMagicImageIndex((prev) => (prev + 1) % creativeImages.magic.length);
    }, 3000);
    
    return () => clearInterval(interval);
  }, [activeCreativeTab, creativeImages.magic.length]);
  const [planPrices, setPlanPrices] = useState({
    basico: 89, basico_pen: 329, basico_reg: 149, basico_reg_pen: 549,
    pro: 119, pro_pen: 449, pro_reg: 199, pro_reg_pen: 749,
    copilot: 179, copilot_pen: 659, copilot_reg: 299, copilot_reg_pen: 1099,
    setup: 89, setup_pen: 335, setup_reg: 150, setup_reg_pen: 560
  });
  const [isPricingLoading, setIsPricingLoading] = useState(true);
  const [showMoreBenefits, setShowMoreBenefits] = useState<Record<string, boolean>>({ glow: false, pro: false, elite: false });

  const visibleSections = useIntersectionObserver();

  // Animación de entrada
  const getAnimationClass = (sectionId: string, baseAnimation: string = '') => {
    // Disabled animations globally
    return '';
  };

  useEffect(() => {
    const handleScroll = () => setScrolled(window.scrollY > 20);
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  useEffect(() => {
    const loadPlanPrices = async () => {
      setIsPricingLoading(true);
      try {
        const { data, error } = await supabase
          .from('precios_suscripcion')
          .select('id, precio, precio_pen, precio_regular, precio_regular_pen')
          .in('id', [
            'glow',
            'glow_pro',
            'glow_elite',
            'plan_setup_inicial'
          ]);

        if (error) throw error;
        const prices = Object.fromEntries((data || []).map((item: any) => [item.id, item]));
        
        setPlanPrices({
          basico: Number(prices.glow?.precio ?? 89),
          basico_pen: Number(prices.glow?.precio_pen ?? 329),
          basico_reg: Number(prices.glow?.precio_regular ?? 149),
          basico_reg_pen: Number(prices.glow?.precio_regular_pen ?? 549),
          
          pro: Number(prices.glow_pro?.precio ?? 119),
          pro_pen: Number(prices.glow_pro?.precio_pen ?? 449),
          pro_reg: Number(prices.glow_pro?.precio_regular ?? 199),
          pro_reg_pen: Number(prices.glow_pro?.precio_regular_pen ?? 749),
          
          copilot: Number(prices.glow_elite?.precio ?? 179),
          copilot_pen: Number(prices.glow_elite?.precio_pen ?? 659),
          copilot_reg: Number(prices.glow_elite?.precio_regular ?? 299),
          copilot_reg_pen: Number(prices.glow_elite?.precio_regular_pen ?? 1099),
          
          setup: Number(prices.plan_setup_inicial?.precio ?? 89),
          setup_pen: Number(prices.plan_setup_inicial?.precio_pen ?? 335),
          setup_reg: Number(prices.plan_setup_inicial?.precio_regular ?? 150),
          setup_reg_pen: Number(prices.plan_setup_inicial?.precio_regular_pen ?? 560)
        });
      } catch (err) {
        console.warn('Could not load landing prices from Supabase:', err);
      } finally {
        setIsPricingLoading(false);
      }
    };

    loadPlanPrices();
  }, []);

  const scrollToSection = (id: string) => {
    setMobileMenuOpen(false);
    setTimeout(() => {
      document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' });
    }, 150);
  };

  // GLOW PRO ULTRA EDITION: CSS ANIMATIONS
  const ultraStyles = (
    <style>{`
      @keyframes neon-rotate {
        0% { transform: rotate(0deg); }
        100% { transform: rotate(360deg); }
      }
      .neon-border-glow {
        position: absolute;
        top: -50%;
        left: -50%;
        width: 200%;
        height: 200%;
        background: conic-gradient(
          transparent,
          rgba(139, 92, 246, 0.4),
          rgba(236, 72, 153, 0.4),
          transparent 30%
        );
        animation: neon-rotate 5s linear infinite;
        z-index: 0;
      }
      .glass-widget {
        background: rgba(255, 255, 255, 0.03);
        backdrop-filter: blur(12px);
        -webkit-backdrop-filter: blur(12px);
        border: 1px solid rgba(255, 255, 255, 0.1);
      }
      .dark .glass-widget {
        background: rgba(255, 255, 255, 0.02);
        border: 1px solid rgba(255, 255, 255, 0.05);
      }
      .ultra-card-shadow {
        box-shadow: 0 0 40px rgba(139, 92, 246, 0.15);
      }
      .ultra-card-shadow-emerald {
        box-shadow: 0 0 40px rgba(16, 185, 129, 0.15);
      }
      .ultra-card-shadow-cyan {
        box-shadow: 0 0 40px rgba(6, 182, 212, 0.15);
      }
      .neon-border-glow-emerald {
        position: absolute;
        top: -50%;
        left: -50%;
        width: 200%;
        height: 200%;
        background: conic-gradient(
          transparent,
          rgba(16, 185, 129, 0.4),
          rgba(6, 182, 212, 0.4),
          transparent 30%
        );
        animation: neon-rotate 5s linear infinite;
        z-index: 0;
      }
      .neon-border-glow-cyan {
        position: absolute;
        top: -50%;
        left: -50%;
        width: 200%;
        height: 200%;
        background: conic-gradient(
          transparent,
          rgba(6, 182, 212, 0.4),
          rgba(59, 130, 246, 0.4),
          transparent 30%
        );
        animation: neon-rotate 5s linear infinite;
        z-index: 0;
      }
    `}</style>
  );

  return (
    <>
      {ultraStyles}
    <div className="force-hardcoded-violet relative min-h-screen bg-gradient-to-b from-white via-violet-50/20 to-white text-gray-900 font-sans dark:from-[#0A0A0A] dark:via-[#0E0E0E] dark:to-[#0A0A0A] dark:text-white">

      {/* === SECCIÓN 0 - NAV === */}
      <nav className={`fixed top-0 left-0 right-0 z-50 transition-all duration-300 ${scrolled
        ? 'border-b border-gray-100 bg-white/90 backdrop-blur-md shadow-sm dark:border-white/5 dark:bg-[#0A0A0A]/90'
        : 'bg-transparent'
        }`}>
        <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3 md:px-6 md:py-4">
          <Link to="/" className="flex items-center shrink-0">
            <NilahLogo variant="full" size="sm" interactive />
          </Link>

          {/* Desktop Nav */}
          <div className="hidden items-center gap-8 md:flex">
            <button onClick={() => scrollToSection('como-funciona')} className="text-sm font-medium text-gray-600 hover:text-violet-500 transition-colors dark:text-gray-300 dark:hover:text-violet-400">Cómo Funciona</button>
            <button onClick={() => scrollToSection('marketing')} className="text-sm font-bold text-violet-600 hover:text-violet-700 transition-colors dark:text-violet-400 dark:hover:text-violet-300 flex items-center gap-1">
              <Megaphone size={16}/> Nilah Marketing
            </button>
            <button onClick={() => scrollToSection('fidelidad')} className="text-sm font-medium text-amber-600 hover:text-amber-700 transition-colors dark:text-amber-400 dark:hover:text-amber-300 flex items-center gap-1">
              <Star size={14}/> Fidelidad
            </button>
            <button onClick={() => scrollToSection('precios')} className="text-sm font-medium text-gray-600 hover:text-violet-500 transition-colors dark:text-gray-300 dark:hover:text-violet-400">Planes</button>
            <button onClick={() => scrollToSection('faq')} className="text-sm font-medium text-gray-600 hover:text-violet-500 transition-colors dark:text-gray-300 dark:hover:text-violet-400">FAQ</button>
          </div>

          <div className="flex items-center gap-2 md:gap-3">
            <button
              onClick={toggleTheme}
              className="rounded-full p-2 text-gray-500 hover:bg-gray-100 hover:text-violet-500 transition-all dark:hover:bg-white/10 dark:hover:text-violet-400"
            >
              {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
            </button>

            {/* Auth CTA — Desktop */}
            <Link 
              to="/nilah/login" 
              className="hidden md:flex items-center gap-2 rounded-full relative p-[1.5px] overflow-hidden group shadow-sm hover:shadow-violet-500/20 transition-all hover:scale-[1.02]"
            >
              <span className="absolute inset-0 bg-gradient-to-r from-violet-500 via-fuchsia-500 to-pink-500 rounded-full group-hover:opacity-90 transition-opacity"></span>
              <span className="relative bg-white dark:bg-[#0A0A0A] rounded-full px-5 py-2 text-sm font-bold transition-all group-hover:bg-transparent">
                <span className="bg-gradient-to-r from-violet-600 to-pink-500 group-hover:text-white bg-clip-text text-transparent group-hover:bg-none transition-all">
                  Iniciar Sesión
                </span>
              </span>
            </Link>

            {/* Auth CTA — Mobile (compact, always visible) */}
            <Link
              to="/nilah/login"
              className="md:hidden flex items-center gap-1.5 rounded-full bg-gradient-to-r from-violet-500 to-fuchsia-500 px-3 py-1.5 text-xs font-bold text-white shadow-md shadow-violet-500/25 active:scale-95 transition-transform"
            >
              <span>Entrar</span>
            </Link>
            
            {/* CTA Demo — Desktop */}
            <a
              href="https://wa.me/51926285289?text=Hola!%20Quiero%20una%20demo%20de%20Nilah%20IA"
              target="_blank"
              rel="noopener noreferrer"
              className="hidden md:flex items-center gap-2 rounded-full bg-gray-900 dark:bg-white px-5 py-2.5 text-sm font-bold text-white dark:text-gray-900 shadow-md hover:shadow-lg transition-transform hover:scale-[1.02]"
            >
              <MessageCircle size={18} />
              Quiero una demo →
            </a>

            <button onClick={() => setMobileMenuOpen(!mobileMenuOpen)} className="p-2 hover:bg-gray-100 dark:hover:bg-white/10 rounded-lg transition-colors md:hidden">
              {mobileMenuOpen ? <X size={22} /> : <Menu size={22} />}
            </button>
          </div>
        </div>

        {/* Mobile Menu Overlay */}
        <div className={`md:hidden absolute top-full left-0 right-0 bg-white dark:bg-[#0A0A0A] border-b border-gray-100 dark:border-white/5 shadow-2xl transition-[opacity,transform] duration-300 ease-out origin-top ${mobileMenuOpen ? 'opacity-100 translate-y-0 pointer-events-auto' : 'opacity-0 -translate-y-4 pointer-events-none'
          }`}>
          <div className="p-4 space-y-2">
            <button onClick={() => scrollToSection('como-funciona')} className="block w-full text-left py-3.5 px-4 rounded-xl font-semibold text-gray-800 dark:text-gray-200 hover:bg-violet-50 dark:hover:bg-white/5">Cómo Funciona</button>
            <button onClick={() => scrollToSection('marketing')} className="block w-full text-left py-3.5 px-4 rounded-xl font-bold text-violet-600 dark:text-violet-400 hover:bg-violet-50 dark:hover:bg-violet-500/10 flex items-center gap-2"><Megaphone size={18}/> Nilah Marketing</button>
            <button onClick={() => scrollToSection('fidelidad')} className="block w-full text-left py-3.5 px-4 rounded-xl font-bold text-amber-600 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-500/10 flex items-center gap-2"><Star size={18}/> Fidelidad & Calidad</button>
            <button onClick={() => scrollToSection('precios')} className="block w-full text-left py-3.5 px-4 rounded-xl font-semibold text-gray-800 dark:text-gray-200 hover:bg-violet-50 dark:hover:bg-white/5">Planes</button>
            <button onClick={() => scrollToSection('faq')} className="block w-full text-left py-3.5 px-4 rounded-xl font-semibold text-gray-800 dark:text-gray-200 hover:bg-violet-50 dark:hover:bg-white/5">FAQ</button>
            <button onClick={() => scrollToSection('descargar-app')} className="block w-full text-left py-3.5 px-4 rounded-xl font-bold text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-500/10 flex items-center gap-2"><Smartphone size={18}/> Descargar App</button>
            
            <div className="pt-4 pb-2 space-y-3">
               <Link 
                to="/nilah/login" 
                className="flex items-center justify-center gap-2 w-full py-3.5 px-4 rounded-xl font-bold bg-gradient-to-r from-violet-500/10 to-fuchsia-500/10 border border-violet-500/30 text-violet-700 dark:text-violet-300 hover:bg-violet-500/20 transition-colors"
               >
                 Iniciar Sesión
               </Link>
               <a
                href="https://wa.me/51926285289?text=Hola!%20Quiero%20una%20demo%20de%20Nilah%20IA"
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-center gap-2 w-full py-3.5 px-4 rounded-xl font-bold bg-gray-900 dark:bg-white text-white dark:text-gray-900 shadow-md"
              >
                <MessageCircle size={20} />
                Quiero una demo →
              </a>
            </div>
          </div>
        </div>
      </nav>

      {/* === SECCIÓN 1 - HERO === */}
      <section className="relative min-h-[75vh] md:min-h-[90vh] flex flex-col items-center justify-center px-4 pt-24 md:pt-32 pb-6 md:pb-16 text-center overflow-hidden">
        <MorphingBlob className="top-1/4 -left-32 opacity-20" colors="from-gray-300 via-violet-100 to-transparent dark:from-white/5 dark:via-violet-500/5" size="h-[500px] w-[500px]" />
        <MorphingBlob className="bottom-1/4 -right-32 opacity-20" colors="from-transparent via-violet-100 to-gray-200 dark:from-transparent dark:via-violet-500/5" size="h-[400px] w-[400px]" />
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 h-[300px] w-[300px] rounded-full bg-violet-500/5 blur-[100px]" />

        <div className="relative z-10 max-w-4xl space-y-8 animate-fade-in-up">
          {/* Badge */}
          <div className="inline-flex items-center gap-2 rounded-full border border-violet-200/50 bg-violet-50/80 backdrop-blur-sm px-4 py-2 text-xs md:text-sm font-medium text-violet-700 dark:border-violet-500/30 dark:bg-violet-500/10 dark:text-violet-400 shadow-sm animate-fade-in">
            <Sparkles size={14} className="animate-pulse" />
            La asistente de belleza para tu salón · Diseñada para Latinoamérica
          </div>

          {/* Headline */}
          <h2 className="text-3xl font-extrabold leading-tight tracking-tight sm:text-4xl md:text-5xl lg:text-6xl text-gray-900 dark:text-white">
            Cada clienta que cruza tu puerta <br className="hidden md:block"/>
            debería volver sola <br className="hidden md:block"/>
            <span className="inline-block text-transparent bg-clip-text [-webkit-background-clip:text] bg-gradient-to-r from-violet-600 to-pink-500">y recomendar tu salón.</span>
          </h2>
          <h2 className="text-2xl md:text-4xl font-bold text-gray-500 dark:text-gray-400 mt-2">
            No te falta publicidad. Te falta fidelizar.
          </h2>

          {/* Subheadline */}
          <p className="mx-auto max-w-2xl text-base md:text-xl text-gray-600 dark:text-gray-300 leading-relaxed font-medium">
            Nilah IA convierte cada visita en <span className="text-violet-600 dark:text-violet-400 font-bold">clientas recurrentes</span> por <span className="whatsapp-highlight">WhatsApp</span>: <span className="font-bold text-gray-900 dark:text-white">sellos digitales VIP</span>, <span className="font-bold text-gray-900 dark:text-white">escudo de reputación 1–5⭐</span>, <span className="font-bold text-gray-900 dark:text-white">recordatorios anti no-show</span> y <span className="font-bold text-gray-900 dark:text-white">campañas segmentadas</span> — <span className="text-emerald-600 dark:text-emerald-400 font-bold">todo en piloto automático</span>, sin apps ni cartones.
          </p>

          {/* CTA Buttons */}
          <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-6">
            <button
              onClick={() => scrollToSection('fidelidad')}
              className="w-full sm:w-auto rounded-full bg-gradient-to-r from-violet-600 to-fuchsia-600 px-8 py-4 text-base font-bold text-white shadow-xl shadow-violet-500/30 flex items-center justify-center gap-2 transition-all hover:scale-105 hover:shadow-violet-500/50 active:scale-95 cursor-pointer"
            >
              <Sparkles size={18} /> Ver cómo funciona →
            </button>
            <a
              href="https://wa.me/51926285289?text=Hola!%20Quiero%20ver%20c%C3%B3mo%20funciona%20Nilah%20IA"
              target="_blank"
              rel="noopener noreferrer"
              className="w-full sm:w-auto rounded-full bg-white dark:bg-[#111] border border-gray-200 dark:border-white/10 px-8 py-4 text-base font-semibold text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-white/5 flex items-center justify-center gap-2 transition-colors"
            >
              <MessageCircle size={18} /> Quiero una demo →
            </a>
          </div>
          <p className="text-xs text-gray-400 dark:text-gray-500 mt-3 flex items-center justify-center gap-1.5">
            <CheckCircle2 size={13} className="text-emerald-500" />
            Sin descargar apps · Activación en 24h · Soporte personalizado
          </p>
          {/* Hero login micro-link — for existing clients on any device */}
          <p className="mt-4 text-xs text-gray-400 dark:text-gray-500">
            ¿Ya eres parte de Nilah?{' '}
            <Link
              to="/nilah/login"
              className="font-semibold text-violet-500 hover:text-violet-600 dark:text-violet-400 dark:hover:text-violet-300 underline underline-offset-2 transition-colors"
            >
              Inicia sesión aquí →
            </Link>
          </p>

          {/* Metrics Inline */}
          <div className="pt-8 mt-8 md:pt-12 grid grid-cols-2 md:grid-cols-4 gap-4 md:gap-4 max-w-3xl mx-auto border-t border-gray-100 dark:border-white/5">
            <div className="text-center group p-2 rounded-2xl bg-white/50 md:bg-transparent dark:bg-white/[0.02] md:dark:bg-transparent">
              <p className="text-2xl sm:text-3xl font-black text-gray-900 dark:text-white group-hover:text-violet-500 transition-colors">30–60m</p>
              <p className="text-xs text-gray-500 mt-1 font-medium leading-tight">Escudo post-cita 1–5⭐<br/>en piloto automático</p>
            </div>
            <div className="text-center group p-2 rounded-2xl bg-white/50 md:bg-transparent dark:bg-white/[0.02] md:dark:bg-transparent">
              <p className="text-2xl sm:text-3xl font-black text-gray-900 dark:text-white group-hover:text-pink-500 transition-colors">24h / 3h</p>
              <p className="text-xs text-gray-500 mt-1 font-medium leading-tight">Guardián Anti No-Show<br/>+ ubicación GPS</p>
            </div>
            <div className="text-center group p-2 rounded-2xl bg-white/50 md:bg-transparent dark:bg-white/[0.02] md:dark:bg-transparent">
              <p className="text-2xl sm:text-3xl font-black text-gray-900 dark:text-white group-hover:text-emerald-500 transition-colors">18–21d</p>
              <p className="text-xs text-gray-500 mt-1 font-medium leading-tight">Radar de retoques y<br/>rescate con sellos</p>
            </div>
            <div className="text-center group p-2 rounded-2xl bg-white/50 md:bg-transparent dark:bg-white/[0.02] md:dark:bg-transparent flex flex-col items-center">
              <p className="text-2xl sm:text-3xl font-black text-gray-900 dark:text-white flex items-center gap-1"><span className="text-emerald-500 font-bold">2</span></p>
              <p className="text-xs text-gray-500 mt-1 font-medium leading-tight">Clientas rescatadas/mes<br/>y el sistema se paga solo</p>
            </div>
          </div>
        </div>
      </section>

      {/* === SECCIÓN 2 - EL PROBLEMA === */}
      <section id="problema" data-animate className="py-16 md:py-24 bg-gray-50 dark:bg-[#0E0E0E]">
        <div className={`mx-auto max-w-5xl px-4 ${getAnimationClass('problema')}`}>
          <div className="text-center mb-10 md:mb-16">
            <div className="inline-flex items-center gap-2 mb-4 rounded-full border border-gray-200 dark:border-white/10 bg-white dark:bg-[#141414] px-4 py-1.5 text-xs font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400">
              El problema que nadie nombra
            </div>
            <h2 className="text-2xl sm:text-3xl md:text-5xl font-extrabold leading-tight text-gray-900 dark:text-white max-w-3xl mx-auto">
              Tienes cientos de clientas en tu <span className="whatsapp-highlight">WhatsApp</span>. Y un mes flojo.
            </h2>
            <h3 className="text-xl md:text-3xl font-medium text-gray-500 dark:text-gray-400 mt-3 md:mt-4">
              Esas dos cosas no deberían coexistir.
            </h3>
            <p className="mt-6 text-base md:text-lg text-gray-600 dark:text-gray-300 max-w-2xl mx-auto leading-relaxed">
              Cuando el mes va lento, la primera reacción es grabar más Reels o pagar anuncios. Pero conseguir una clienta nueva cuesta <span className="font-bold text-rose-500 dark:text-rose-400">5 veces más</span> que retener a la que ya confía en ti.
              <br/><br/>
              <b>El balde está roto:</b> atraes 5 clientas nuevas mientras pierdes 10 por falta de seguimiento.
            </p>
          </div>

          {/* 4 Dolores Específicos */}
          <div className="grid md:grid-cols-2 gap-4 md:gap-6 max-w-4xl mx-auto">
            {[
              { 
                emoji: '😶‍🌫️', 
                title: 'El "Efecto Abandono" post-cita.', 
                desc: <>Al salir del salón, la clienta siente que ya solo querían su dinero. Si algo no le gustó, por vergüenza te dice <span className="italic">"sí, quedó lindo"</span>, paga y <b className="text-gray-900 dark:text-gray-100">nunca más vuelve</b>.</>
              },
              { 
                emoji: '🪪', 
                title: 'La traición del cartón de sellos.', 
                desc: <>El <span className="text-rose-500 font-bold">73% pierde su tarjeta física</span> en la cartera o la lavadora. Pierden el cartón, se desmotivan y tú pierdes la recompra.</>
              },
              { 
                emoji: '🫧', 
                title: 'Olvidan los cuidados y culpan al salón.', 
                desc: <>La estilista da indicaciones verbales, pero la clienta olvida el 80% al salir. Si el alisado se arruina o las pestañas se caen, <b className="text-gray-900 dark:text-gray-100">culpa a tu servicio</b>.</>
              },
              { 
                emoji: '👻', 
                title: 'Sillones vacíos por no-shows y retoques.', 
                desc: <>Citas fantasma que no avisan a tiempo, y clientas que pasaron los 21 días sin que nadie les recuerde su mantenimiento en <span className="whatsapp-highlight">WhatsApp</span>.</>
              }
            ].map((item, i) => (
              <MagneticCard key={i} className="group flex flex-row md:flex-col items-start gap-4 md:gap-0 bg-white dark:bg-[#141414] p-5 md:p-6 rounded-2xl md:rounded-3xl shadow-sm border border-gray-100 dark:border-white/5 hover:border-violet-200 dark:hover:border-violet-500/30 transition-all hover:shadow-xl hover:-translate-y-1" glowColor="rgba(139, 92, 246, 0.15)">
                <span className="text-2xl md:text-4xl md:mb-4 bg-gray-50 dark:bg-white/5 w-12 h-12 md:w-16 md:h-16 rounded-xl md:rounded-2xl flex items-center justify-center shrink-0 group-hover:scale-110 transition-transform">{item.emoji}</span>
                <p className="text-gray-600 dark:text-gray-300 text-sm md:text-base leading-relaxed">
                  <strong className="text-gray-900 dark:text-white block mb-1 md:mb-2 text-base">{item.title}</strong>
                  {item.desc}
                </p>
              </MagneticCard>
            ))}
          </div>

          {/* CAJA DE IMPACTO */}
          <div className="mt-12 md:mt-16 max-w-3xl mx-auto">
            <div className="relative rounded-2xl md:rounded-3xl bg-white dark:bg-[#111] overflow-hidden shadow-2xl shadow-rose-500/10 border border-rose-100 dark:border-rose-900/30 group">
              <div className="absolute top-0 left-0 w-1.5 md:w-2 h-full bg-rose-500" />
              <div className="p-5 sm:p-8 md:p-10">
                <h4 className="font-bold text-gray-900 dark:text-white text-xl mb-6">
                  💸 Lo que pierde el salón promedio cada mes por no mover a sus contactos:
                </h4>
                
                <div className="space-y-4 mb-8 font-mono text-sm md:text-base">
                  <div className="text-xs font-sans text-gray-500 mb-4 bg-gray-50 dark:bg-white/5 p-3 rounded-xl border border-gray-100 dark:border-white/10">
                    <span className="font-bold">✨ Baseline Mínimo Realista:</span> Calculado con un salón pequeño y un ticket promedio bajo ($15 USD / S/ 50).
                  </div>

                  <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center text-gray-600 dark:text-gray-300 border-b border-gray-100 dark:border-white/5 pb-3 gap-1 sm:gap-0">
                    <span>Clientas inactivas sin rescate (15/mes)</span>
                    <div className="sm:text-right flex justify-between sm:block">
                      <span className="text-gray-400 sm:hidden">Pérdida:</span>
                      <span className="text-rose-500 font-bold block">-$200 USD <span className="text-xs font-normal text-rose-400">/ S/ 750</span></span>
                    </div>
                  </div>
                  <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center text-gray-600 dark:text-gray-300 border-b border-gray-100 dark:border-white/5 pb-3 gap-1 sm:gap-0">
                    <span>No-shows (Citas fantasma) (8/mes)</span>
                    <div className="sm:text-right flex justify-between sm:block">
                      <span className="text-gray-400 sm:hidden">Pérdida:</span>
                      <span className="text-rose-500 font-bold block">-$105 USD <span className="text-xs font-normal text-rose-400">/ S/ 400</span></span>
                    </div>
                  </div>
                  <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center text-gray-600 dark:text-gray-300 border-b border-gray-100 dark:border-white/5 pb-3 gap-1 sm:gap-0">
                    <span>Mantenimientos sin seguimiento (7/mes)</span>
                    <div className="sm:text-right flex justify-between sm:block">
                      <span className="text-gray-400 sm:hidden">Pérdida:</span>
                      <span className="text-rose-500 font-bold block">-$90 USD <span className="text-xs font-normal text-rose-400">/ S/ 350</span></span>
                    </div>
                  </div>
                  <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center text-gray-600 dark:text-gray-300 border-b border-gray-100 dark:border-white/5 pb-3 gap-1 sm:gap-0">
                    <span>Clientas fugadas a la competencia (4/mes)</span>
                    <div className="sm:text-right flex justify-between sm:block">
                      <span className="text-gray-400 sm:hidden">Pérdida:</span>
                      <span className="text-rose-500 font-bold block">-$55 USD <span className="text-xs font-normal text-rose-400">/ S/ 200</span></span>
                    </div>
                  </div>
                  
                  <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center bg-rose-50 dark:bg-rose-500/10 p-4 rounded-xl mt-6 gap-2 sm:gap-0 border border-rose-100 dark:border-rose-900/30">
                    <span className="font-bold text-rose-700 dark:text-rose-400 uppercase tracking-wider text-sm">Pérdida Mensual (Mínima)</span>
                    <div className="sm:text-right flex items-baseline justify-between sm:block">
                      <ROISlotMachine targetAmount={450} color="red" prefix="-$" suffix=" USD" className="items-end text-xl sm:text-2xl" />
                      <span className="text-xs font-semibold text-rose-700/60 dark:text-rose-400/60 block mt-0.5">S/ 1,700 / mes · -$5,400 USD al año</span>
                    </div>
                  </div>
                </div>

                <div className="text-center bg-gray-50 dark:bg-white/5 rounded-2xl p-6 border border-gray-100 dark:border-white/5">
                  <p className="text-lg text-gray-700 dark:text-gray-200 font-medium">
                    El dinero para recuperar ese mes lento ya está en tu lista de contactos.
                    <br/><span className="font-bold text-violet-600 dark:text-violet-400">Solo necesita que alguien lo despierte.</span>
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>
      
      {/* SE REQUIERE EL RESTO DE LA PANTALLA AQUI LUEGO - NO ELIMINAR ESTE COMENTARIO */}
      {/* FINAL_DE_LA_PARTE_1 */}

      {/* CONTINUACIÓN DESDE LA PARTE 1 */}
      {/* === SECCIÓN 3 - LA SOLUCIÓN === */}
      <section id="marketing" data-animate className="py-16 md:py-24 bg-white dark:bg-[#0A0A0A]">
        <div className={`mx-auto max-w-5xl px-4 ${getAnimationClass('marketing')}`}>
          <div className="text-center mb-10 md:mb-16">
            <div className="inline-flex items-center gap-2 mb-4 rounded-full border border-violet-200 dark:border-violet-500/30 bg-violet-50 dark:bg-violet-500/10 px-4 py-1.5 text-xs font-bold uppercase tracking-wider text-violet-600 dark:text-violet-400">
              La Solución
            </div>
            <h2 className="text-2xl sm:text-3xl md:text-5xl font-extrabold leading-tight text-gray-900 dark:text-white max-w-3xl mx-auto mb-4 md:mb-6">
              Nilah IA no es un bot frío de respuestas genéricas.
            </h2>
            <p className="text-lg md:text-2xl font-semibold text-violet-600 dark:text-violet-400">
              Es un sistema integral de fidelización y blindaje por <span className="whatsapp-highlight">WhatsApp</span>.
            </p>
            <p className="mt-4 md:mt-6 text-base md:text-lg text-gray-600 dark:text-gray-300 max-w-2xl mx-auto">
              Conecta la experiencia en tu salón con <span className="font-medium text-gray-900 dark:text-white">seguimiento humano en el momento exacto</span>: sin apps pesadas que descargar y sin parecer spam.
            </p>
          </div>

          <div className="space-y-6">
            {/* BLOQUE 1 - NILAH MARKETING & MARKETPLACE */}
            <div className="relative rounded-[2rem] md:rounded-[3rem] bg-white dark:bg-[#07060f] overflow-hidden border border-gray-100 dark:border-white/5 shadow-xl md:shadow-2xl">
              {/* Premium Background Gradients */}
              <div className="absolute inset-0 bg-gradient-to-br from-violet-600/5 via-transparent to-fuchsia-600/5 dark:from-violet-600/10 dark:via-transparent dark:to-fuchsia-600/10 pointer-events-none" />
              <div className="absolute top-[-10%] left-[-10%] w-[50%] h-[50%] bg-violet-500/10 dark:bg-violet-500/20 rounded-full blur-[120px] pointer-events-none" />
              <div className="absolute bottom-[-10%] right-[-10%] w-[50%] h-[50%] bg-fuchsia-500/10 dark:bg-fuchsia-500/20 rounded-full blur-[120px] pointer-events-none" />
              <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-full h-full bg-[radial-gradient(circle_at_center,rgba(139,92,246,0.03),transparent_70%)] pointer-events-none" />

              <div className="p-4 sm:p-8 md:p-16 relative z-10">
                {/* Header Section - Centered for better desktop flow */}
                <div className="max-w-3xl mx-auto text-center mb-8 md:mb-16 pt-3 md:pt-0">
                  <div className="inline-flex items-center gap-2 rounded-full bg-violet-100 dark:bg-violet-500/20 px-3 md:px-4 py-1.5 md:py-2 text-[11px] md:text-sm font-bold text-violet-700 dark:text-violet-300 mb-4 md:mb-6 uppercase tracking-widest">
                    <Target size={16} /> Segmentación + Micro-Campañas
                  </div>
                  <h3 className="text-2xl sm:text-3xl md:text-5xl font-black mb-4 md:mb-6 leading-[1.15] md:leading-[1.1]">
                    No le escribas a todas igual.<br className="hidden sm:block"/>{' '}
                    <span className="bg-gradient-to-r from-violet-600 to-fuchsia-600 dark:from-violet-400 dark:to-fuchsia-400 bg-clip-text text-transparent">Nilah sabe a quién escribirle (y a quién no).</span>
                  </h3>
                  <p className="text-gray-600 dark:text-gray-400 text-[15px] md:text-xl leading-relaxed">
                    Nilah agrupa tus clientas por comportamiento y servicio. Para fechas clave —San Valentín, Día de la Madre, Navidad— arranca <span className="text-violet-600 dark:text-violet-400 font-bold">10 a 14 días antes</span> y envía en <span className="text-violet-600 dark:text-violet-400 font-bold">goteo humano</span>: solo a las clientas correctas, en tandas pequeñas. Agenda llena, cero alertas de Meta.
                  </p>
                </div>

                {/* Showcase Area - Sin doble caja en móvil */}
                <div className="relative">
                  <div className="md:bg-white/40 md:dark:bg-white/5 md:backdrop-blur-md md:rounded-[2.5rem] md:p-10 md:border md:border-white/40 md:dark:border-white/10 md:shadow-xl md:overflow-hidden">
                    <div className="absolute inset-0 bg-gradient-to-br from-violet-500/5 to-fuchsia-500/5 pointer-events-none hidden md:block" />
                    <div className="relative z-10">
                      <AudienceMarketplaceShowcase />
                    </div>
                  </div>
                </div>

                {/* Bottom Feature List - Horizontal on desktop */}
                <div className="mt-8 md:mt-16 grid grid-cols-1 md:grid-cols-3 gap-3 md:gap-8">
                  {[
                    { title: 'Copys con IA', icon: <Sparkles className="text-violet-500" />, desc: 'Nilah redacta cada mensaje con el tono de tu salón y según el servicio de la clienta.' },
                    { title: 'Goteo humano', icon: <Target className="text-fuchsia-500" />, desc: '5 a 12 mensajes diarios con pausas aleatorias de 25–55 s. Tu recepción no colapsa.' },
                    { title: 'Cero spam', icon: <ShieldCheck className="text-emerald-500" />, desc: 'Tope de 25–30 envíos automáticos al día y nunca a números fríos de más de 45 días.' }
                  ].map((feat, i) => (
                    <div key={i} className="flex gap-4 items-start p-4 rounded-2xl bg-white/70 md:bg-transparent dark:bg-white/[0.03] md:dark:bg-transparent border border-gray-100 md:border-transparent dark:border-white/5 hover:bg-white dark:hover:bg-white/5 transition-colors">
                      <div className="h-10 w-10 rounded-xl bg-gray-100 dark:bg-white/5 flex items-center justify-center shrink-0">
                        {feat.icon}
                      </div>
                      <div>
                        <h4 className="font-bold text-gray-900 dark:text-white mb-1">{feat.title}</h4>
                        <p className="text-sm text-gray-500 dark:text-gray-400 leading-relaxed">{feat.desc}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

                </div>
        </div>
      </section>

      {/* ============================================================ */}
      {/* === NUEVA SECCIÓN: FIDELIDAD & CALIDAD 360° === */}
      {/* ============================================================ */}
      <section id="fidelidad" className="py-20 md:py-28 bg-white dark:bg-[#0A0A0A] relative overflow-hidden transition-colors duration-500">
        {/* Background Decorations - Light Mode */}
        <div className="absolute inset-0 bg-gradient-to-b from-amber-50/20 via-transparent to-emerald-50/20 dark:hidden pointer-events-none" />
        
        {/* Background Decorations - Dark Mode */}
        <div className="absolute inset-0 bg-gradient-to-b from-[#0A0A0A] via-[#0D0A14] to-[#0A0A0A] hidden dark:block pointer-events-none" />

        {/* Ambient blobs */}
        <div className="absolute top-0 left-0 w-[600px] h-[600px] bg-amber-500/[0.03] dark:bg-amber-500/5 rounded-full blur-[120px] -translate-x-1/2 -translate-y-1/2 pointer-events-none" />
        <div className="absolute bottom-0 right-0 w-[400px] h-[400px] bg-emerald-500/[0.03] dark:bg-emerald-500/5 rounded-full blur-[100px] translate-x-1/3 translate-y-1/3 pointer-events-none" />

        <div className="relative mx-auto max-w-5xl px-4">
          <LoyaltyEngineShowcase />

          {/* CTA strip */}
          <div className="mt-10 md:mt-12 text-center">
            <a
              href="https://wa.me/51926285289?text=Hola!%20Quiero%20ver%20el%20sistema%20de%20sellos%20de%20Nilah%20IA"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 rounded-full bg-amber-500 hover:bg-amber-400 px-7 sm:px-8 py-3.5 sm:py-4 text-sm sm:text-base font-bold text-white shadow-xl shadow-amber-500/30 transition-all hover:scale-105 active:scale-95"
            >
              <Gift size={18} /> Quiero fidelizar a mis clientas →
            </a>
            <p className="mt-3 text-xs text-gray-500">Las clientas que canjean premios gastan un <span className="text-emerald-600 dark:text-emerald-400 font-bold">40% más</span> que las que no.</p>
          </div>
        </div>
      </section>

      {/* ============================================================ */}
      {/* === SECCIÓN: ESCUDO DE REPUTACIÓN 1-5⭐ & AUDITORÍA STAFF === */}
      {/* ============================================================ */}
      <section id="como-funciona" className="py-16 md:py-24 bg-gradient-to-b from-emerald-50/50 via-white to-teal-50/30 dark:from-[#07120E] dark:via-[#0A0A0A] dark:to-[#0A0A0A] relative overflow-hidden">
        <div className="mx-auto max-w-5xl px-4 relative z-10">
          <div className="text-center max-w-3xl mx-auto mb-10 md:mb-14">
            <div className="inline-flex items-center gap-2 mb-4 rounded-full border border-emerald-200 dark:border-emerald-500/30 bg-emerald-50 dark:bg-emerald-500/10 px-4 py-1.5 text-xs font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
              <ShieldCheck size={14} /> Escudo de Reputación · 30–60 min post-cita
            </div>
            <h2 className="text-2xl sm:text-3xl md:text-5xl font-extrabold text-gray-900 dark:text-white leading-tight">
              Frena el "Efecto Abandono" y{' '}
              <span className="text-transparent bg-clip-text bg-gradient-to-r from-emerald-600 to-teal-500">
                blinda tu reputación en Google.
              </span>
            </h2>
            <p className="mt-4 text-sm sm:text-base md:text-lg text-gray-600 dark:text-gray-400 leading-relaxed">
              Por vergüenza, casi ninguna clienta te dice en la cara que algo no le gustó: dice <i>"sí, lindo gracias"</i>, paga y no vuelve. A los 30–60 minutos de salir, Nilah le pregunta por WhatsApp cómo se sintió y filtra la respuesta en dos rutas:
            </p>
          </div>

          <div className="grid md:grid-cols-2 gap-5 md:gap-6">
            {/* Ruta 4-5 estrellas */}
            <div className="rounded-3xl bg-white dark:bg-[#0D1612] border border-emerald-200/80 dark:border-emerald-500/20 p-6 sm:p-8 shadow-lg shadow-emerald-500/5">
              <div className="flex items-center justify-between gap-3 mb-5">
                <span className="px-3 py-1 rounded-full bg-emerald-100 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 text-xs font-black uppercase tracking-wider">
                  Ruta 4 a 5 ⭐ · Clienta Feliz
                </span>
                <span className="text-2xl">🎉</span>
              </div>
              <div className="space-y-3 text-sm sm:text-base text-gray-600 dark:text-gray-300">
                <div className="flex items-start gap-3">
                  <CheckCircle2 size={18} className="text-emerald-500 shrink-0 mt-0.5" />
                  <span>Agradecimiento inmediato y automático por WhatsApp.</span>
                </div>
                <div className="flex items-start gap-3">
                  <CheckCircle2 size={18} className="text-emerald-500 shrink-0 mt-0.5" />
                  <span>Acreditación de sellos + <b>animación de confeti</b> en su tarjeta digital.</span>
                </div>
                <div className="flex items-start gap-3">
                  <CheckCircle2 size={18} className="text-emerald-500 shrink-0 mt-0.5" />
                  <span>Invitación directa a dejar reseña pública en <b>Google Maps</b>.</span>
                </div>
              </div>
            </div>

            {/* Ruta 1-3 estrellas */}
            <div className="rounded-3xl bg-white dark:bg-[#170D10] border border-rose-200/80 dark:border-rose-500/20 p-6 sm:p-8 shadow-lg shadow-rose-500/5">
              <div className="flex items-center justify-between gap-3 mb-5">
                <span className="px-3 py-1 rounded-full bg-rose-100 dark:bg-rose-500/20 text-rose-700 dark:text-rose-300 text-xs font-black uppercase tracking-wider">
                  Ruta 1 a 3 ⭐ · Alerta Roja Privada
                </span>
                <span className="text-2xl">🛡️</span>
              </div>
              <div className="space-y-3 text-sm sm:text-base text-gray-600 dark:text-gray-300">
                <div className="flex items-start gap-3">
                  <Shield size={18} className="text-rose-500 shrink-0 mt-0.5" />
                  <span><b>Filtro estricto:</b> NO se envía enlace público de Google Maps.</span>
                </div>
                <div className="flex items-start gap-3">
                  <Shield size={18} className="text-rose-500 shrink-0 mt-0.5" />
                  <span>Canal empático para que se desahogue en privado + <b>alerta en caliente</b> a la dueña.</span>
                </div>
                <div className="flex items-start gap-3">
                  <Shield size={18} className="text-rose-500 shrink-0 mt-0.5" />
                  <span><b>Sellos diferidos 24h</b> para no mezclar la fricción con el regalo.</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ============================================================ */}
      {/* === SECCIÓN: CUMPLEAÑOS VIP EN 2 TIEMPOS === */}
      {/* ============================================================ */}
      <section id="cumpleanos" className="py-16 md:py-24 bg-gradient-to-b from-rose-50/50 via-pink-50/30 to-white dark:from-[#160A12] dark:via-[#0D0A0E] dark:to-[#0A0A0A] relative overflow-hidden">
        <div className="mx-auto max-w-5xl px-4 relative z-10">
          <div className="text-center max-w-3xl mx-auto mb-10 md:mb-14">
            <div className="inline-flex items-center gap-2 mb-4 rounded-full border border-pink-200 dark:border-pink-500/30 bg-pink-50 dark:bg-pink-500/10 px-4 py-1.5 text-xs font-bold uppercase tracking-wider text-pink-700 dark:text-pink-400">
              <Gift size={14} /> Cumpleaños VIP en 2 Tiempos
            </div>
            <h2 className="text-2xl sm:text-3xl md:text-5xl font-extrabold text-gray-900 dark:text-white leading-tight">
              No la felicites cuando ya está de fiesta.{' '}
              <span className="text-transparent bg-clip-text bg-gradient-to-r from-pink-600 to-rose-500">
                Haz que venga 7 días antes.
              </span>
            </h2>
            <p className="mt-4 text-sm sm:text-base md:text-lg text-gray-600 dark:text-gray-400 leading-relaxed">
              El día de su cumpleaños está con su familia o saliendo. Nilah activa una secuencia en <b>2 tiempos</b> diseñada para que agende su arreglo durante su semana previa.
            </p>
          </div>

          <div className="grid md:grid-cols-2 gap-5 md:gap-6">
            <div className="rounded-3xl bg-white dark:bg-[#140E13] border border-pink-200/80 dark:border-pink-500/20 p-6 sm:p-8 shadow-sm">
              <span className="inline-block px-3 py-1 rounded-full bg-pink-100 dark:bg-pink-500/20 text-pink-700 dark:text-pink-300 text-xs font-black uppercase tracking-wider mb-4">
                Tiempo 1 · 7 Días Antes
              </span>
              <h3 className="text-xl font-extrabold text-gray-900 dark:text-white mb-2">Regalo de Sellos VIP</h3>
              <p className="text-sm text-gray-600 dark:text-gray-400 leading-relaxed mb-4">
                El sistema revisa cuántos sellos tiene y le regala los justos para dejarla a <b>1 solo sello</b> de su premio (o le envía un pase VIP si no usa sellos).
              </p>
              <div className="rounded-2xl rounded-tl-sm bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-100 dark:border-emerald-500/20 p-3.5 text-xs sm:text-sm text-gray-700 dark:text-gray-200">
                💬 <i>"¡Se viene tu semana de cumple! 🎂 Te regalamos 2 sellos en Club Glow: quedas a <b>solo 1 sello</b> de tu premio. ¿Agendamos esta semana?"</i>
              </div>
            </div>

            <div className="rounded-3xl bg-white dark:bg-[#140E13] border border-rose-200/80 dark:border-rose-500/20 p-6 sm:p-8 shadow-sm">
              <span className="inline-block px-3 py-1 rounded-full bg-rose-100 dark:bg-rose-500/20 text-rose-700 dark:text-rose-300 text-xs font-black uppercase tracking-wider mb-4">
                Tiempo 2 · El Día Exacto
              </span>
              <h3 className="text-xl font-extrabold text-gray-900 dark:text-white mb-2">Felicitación Afectiva Pura</h3>
              <p className="text-sm text-gray-600 dark:text-gray-400 leading-relaxed mb-4">
                El día de su cumpleaños recibe un mensaje cálido y genuino de tu salón, sin presión comercial ni ofertas agresivas. Construye vínculo emocional real.
              </p>
              <div className="rounded-2xl rounded-tl-sm bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-100 dark:border-emerald-500/20 p-3.5 text-xs sm:text-sm text-gray-700 dark:text-gray-200">
                💬 <i>"¡Feliz cumpleaños, Sofía! 🎉 Todo el equipo te desea un día increíble. Gracias por dejarnos ser parte de tu estilo 💜"</i>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ============================================================ */}
      {/* === SECCIÓN: GUARDIÁN ANTI NO-SHOW (24H / 3H + GPS) === */}
      {/* ============================================================ */}
      <section id="anti-noshow" className="py-16 md:py-24 bg-gradient-to-b from-indigo-50/50 via-white to-violet-50/30 dark:from-[#0B0A18] dark:via-[#0A0A0A] dark:to-[#0A0A0A] relative overflow-hidden">
        <div className="mx-auto max-w-5xl px-4 relative z-10">
          <div className="text-center max-w-3xl mx-auto mb-10 md:mb-14">
            <div className="inline-flex items-center gap-2 mb-4 rounded-full border border-indigo-200 dark:border-indigo-500/30 bg-indigo-50 dark:bg-indigo-500/10 px-4 py-1.5 text-xs font-bold uppercase tracking-wider text-indigo-700 dark:text-indigo-400">
              <Bell size={14} /> Guardián Anti No-Show · Plan Nilah Pro
            </div>
            <h2 className="text-2xl sm:text-3xl md:text-5xl font-extrabold text-gray-900 dark:text-white leading-tight">
              Cero sillones vacíos por{' '}
              <span className="text-transparent bg-clip-text bg-gradient-to-r from-indigo-600 to-violet-600">
                citas fantasma.
              </span>
            </h2>
            <p className="mt-4 text-sm sm:text-base md:text-lg text-gray-600 dark:text-gray-400 leading-relaxed">
              Un recordatorio aburrido se ignora. Nilah protege tu agenda en dos momentos clave para confirmar asistencia o liberar el espacio a tiempo.
            </p>
          </div>

          <div className="grid md:grid-cols-2 gap-5 md:gap-6">
            <div className="rounded-3xl bg-white dark:bg-[#10101A] border border-indigo-200/80 dark:border-indigo-500/20 p-6 sm:p-8 shadow-sm">
              <div className="flex items-center gap-3 mb-4">
                <div className="w-11 h-11 rounded-2xl bg-indigo-600 text-white flex items-center justify-center font-black text-sm shadow-md shadow-indigo-500/25">24h</div>
                <div>
                  <h3 className="text-lg font-extrabold text-gray-900 dark:text-white">24 Horas Antes</h3>
                  <p className="text-xs text-indigo-600 dark:text-indigo-400 font-bold">Confirmación o Reprogramación</p>
                </div>
              </div>
              <p className="text-sm text-gray-600 dark:text-gray-400 leading-relaxed">
                Confirma su asistencia con un toque o le permite reprogramar con anticipación para que puedas llenar ese sillón con otra clienta.
              </p>
            </div>

            <div className="rounded-3xl bg-white dark:bg-[#10101A] border border-violet-200/80 dark:border-violet-500/20 p-6 sm:p-8 shadow-sm">
              <div className="flex items-center gap-3 mb-4">
                <div className="w-11 h-11 rounded-2xl bg-violet-600 text-white flex items-center justify-center font-black text-sm shadow-md shadow-violet-500/25">3h</div>
                <div>
                  <h3 className="text-lg font-extrabold text-gray-900 dark:text-white">3 Horas Antes + GPS</h3>
                  <p className="text-xs text-violet-600 dark:text-violet-400 font-bold">Cuenta Regresiva & Ubicación</p>
                </div>
              </div>
              <p className="text-sm text-gray-600 dark:text-gray-400 leading-relaxed">
                Envía el recordatorio final con la <b>ubicación GPS exacta</b> de tu salón, tiempo estimado y recomendaciones previas a la cita.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* ============================================================ */}
      {/* === SECCIÓN: GUÍA DE CUIDADOS POST-CITA (24H Y DÍA 7-10) === */}
      {/* ============================================================ */}
      <section id="cuidados" className="py-16 md:py-24 bg-gradient-to-b from-sky-50/50 via-white to-cyan-50/30 dark:from-[#071118] dark:via-[#0A0A0A] dark:to-[#0A0A0A] relative overflow-hidden">
        <div className="mx-auto max-w-5xl px-4 relative z-10">
          <div className="text-center max-w-3xl mx-auto mb-10 md:mb-14">
            <div className="inline-flex items-center gap-2 mb-4 rounded-full border border-sky-200 dark:border-sky-500/30 bg-sky-50 dark:bg-sky-500/10 px-4 py-1.5 text-xs font-bold uppercase tracking-wider text-sky-700 dark:text-sky-400">
              <Sparkles size={14} /> Blindaje Técnico · Plan Nilah Pro
            </div>
            <h2 className="text-2xl sm:text-3xl md:text-5xl font-extrabold text-gray-900 dark:text-white leading-tight">
              Tu clienta olvida el 80% de los cuidados.{' '}
              <span className="text-transparent bg-clip-text bg-gradient-to-r from-sky-600 to-cyan-500">
                Nilah se los recuerda por ti.
              </span>
            </h2>
            <p className="mt-4 text-sm sm:text-base md:text-lg text-gray-600 dark:text-gray-400 leading-relaxed">
              Si el alisado se arruina o las pestañas se caen por mal cuidado en casa, la clienta culpa al salón. Nilah protege tu trabajo en <b>2 tiempos exactos</b> (sin saturar el chat):
            </p>
          </div>

          <div className="grid md:grid-cols-2 gap-5 md:gap-6">
            <div className="rounded-3xl bg-white dark:bg-[#0B141A] border border-sky-200/80 dark:border-sky-500/20 p-6 sm:p-8 shadow-sm">
              <span className="inline-block px-3 py-1 rounded-full bg-sky-100 dark:bg-sky-500/20 text-sky-700 dark:text-sky-300 text-xs font-black uppercase tracking-wider mb-3">
                Tiempo 1 · A las 24 Horas
              </span>
              <h3 className="text-xl font-extrabold text-gray-900 dark:text-white mb-2">Cuidados Críticos Inmediatos</h3>
              <p className="text-sm text-gray-600 dark:text-gray-400 leading-relaxed">
                Guía específica según el servicio: no lavar el cabello las primeras 48h tras keratina, no mojar extensiones de pestañas las primeras 24h o hidratar cutículas.
              </p>
            </div>

            <div className="rounded-3xl bg-white dark:bg-[#0B141A] border border-cyan-200/80 dark:border-cyan-500/20 p-6 sm:p-8 shadow-sm">
              <span className="inline-block px-3 py-1 rounded-full bg-cyan-100 dark:bg-cyan-500/20 text-cyan-700 dark:text-cyan-300 text-xs font-black uppercase tracking-wider mb-3">
                Tiempo 2 · Día 7 a 10
              </span>
              <h3 className="text-xl font-extrabold text-gray-900 dark:text-white mb-2">Mantenimiento & Protección</h3>
              <p className="text-sm text-gray-600 dark:text-gray-400 leading-relaxed">
                Tips para prolongar la duración en casa (shampoo sin sal, protector térmico, cepillado) y prepara el terreno para su próximo retoque.
              </p>
            </div>
          </div>

          <div className="mt-6 max-w-3xl mx-auto rounded-2xl bg-sky-50/80 dark:bg-sky-500/10 border border-sky-200/70 dark:border-sky-500/20 px-5 py-3.5 text-center text-xs sm:text-sm text-sky-800 dark:text-sky-300 font-medium">
            🧠 <b>Sincronización inteligente:</b> Si la clienta calificó 1–3⭐ en el Escudo de Reputación, este flujo se omite o adapta automáticamente para no generar fricción.
          </div>
        </div>
      </section>

      {/* ============================================================ */}
      {/* === SECCIÓN: RADAR DE RETOQUES & RESCATE CÁLIDO === */}
      {/* ============================================================ */}
      <section id="retoques" className="py-16 md:py-24 bg-gradient-to-b from-amber-50/50 via-white to-orange-50/30 dark:from-[#140E06] dark:via-[#0A0A0A] dark:to-[#0A0A0A] relative overflow-hidden">
        <div className="mx-auto max-w-5xl px-4 relative z-10">
          <div className="text-center max-w-3xl mx-auto mb-10 md:mb-14">
            <div className="inline-flex items-center gap-2 mb-4 rounded-full border border-amber-200 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/10 px-4 py-1.5 text-xs font-bold uppercase tracking-wider text-amber-700 dark:text-amber-400">
              <Clock size={14} /> Radar de Recompra · Plan Nilah Pro
            </div>
            <h2 className="text-2xl sm:text-3xl md:text-5xl font-extrabold text-gray-900 dark:text-white leading-tight">
              Recupera a tus clientas{' '}
              <span className="text-transparent bg-clip-text bg-gradient-to-r from-amber-600 to-orange-500">
                antes de que se enfríen.
              </span>
            </h2>
            <p className="mt-4 text-sm sm:text-base md:text-lg text-gray-600 dark:text-gray-400 leading-relaxed">
              Olvídate de los mensajes fríos a los 60 o 120 días (que disparan bloqueos en WhatsApp). Nilah actúa en el ciclo real del servicio y usa sus sellos para que vuelva feliz.
            </p>
          </div>

          <div className="grid md:grid-cols-2 gap-5 md:gap-6">
            <div className="rounded-3xl bg-white dark:bg-[#14100A] border border-amber-200/80 dark:border-amber-500/20 p-6 sm:p-8 shadow-sm">
              <span className="inline-block px-3 py-1 rounded-full bg-amber-100 dark:bg-amber-500/20 text-amber-700 dark:text-amber-300 text-xs font-black uppercase tracking-wider mb-3">
                Tiempo 1 · Día 18 a 21
              </span>
              <h3 className="text-xl font-extrabold text-gray-900 dark:text-white mb-2">Retoque Natural por Servicio</h3>
              <p className="text-sm text-gray-600 dark:text-gray-400 leading-relaxed">
                Tono de asesoría profesional según su último servicio (uñas acrílicas, tinte, pestañas) para cuidar su base natural antes de que se quiebre o crezca de más.
              </p>
            </div>

            <div className="rounded-3xl bg-white dark:bg-[#14100A] border border-orange-200/80 dark:border-orange-500/20 p-6 sm:p-8 shadow-sm">
              <span className="inline-block px-3 py-1 rounded-full bg-orange-100 dark:bg-orange-500/20 text-orange-700 dark:text-orange-300 text-xs font-black uppercase tracking-wider mb-3">
                Tiempo 2 · Día 35 a 40
              </span>
              <h3 className="text-xl font-extrabold text-gray-900 dark:text-white mb-2">Rescate Cálido con Club Glow</h3>
              <p className="text-sm text-gray-600 dark:text-gray-400 leading-relaxed mb-3">
                Si no agendó en el Día 18–21, Nilah la rescata desde sus beneficios acumulados. Cero sensación de spam: lo percibe como un aviso de sus propios puntos.
              </p>
              <div className="rounded-2xl rounded-tl-sm bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-100 dark:border-emerald-500/20 p-3 text-xs sm:text-sm text-gray-700 dark:text-gray-200">
                💬 <i>"Tus sellos de Club Glow siguen activos y estás a un paso de tu premio. ¿Te gustaría aprovecharlo esta semana?"</i>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* === SECCIÓN 4 - EL CHATBOT PHILOSOPHY === */}
      <section id="inbox" data-animate className="py-24 bg-gradient-to-br from-violet-50 via-fuchsia-50 to-white dark:from-[#110B1A] dark:via-[#160A10] dark:to-[#0A0A0A] relative overflow-hidden">
        {/* Background blobs */}
        <div className="absolute top-0 right-0 w-96 h-96 bg-violet-500/10 rounded-full blur-3xl opacity-50" />
        <div className="absolute bottom-0 left-0 w-96 h-96 bg-pink-500/10 rounded-full blur-3xl opacity-50" />
        
        <div className={`relative mx-auto max-w-6xl px-4 ${getAnimationClass('inbox', 'animate-fade-in-up')}`}>
          <div className="text-center mb-16 max-w-3xl mx-auto">
            <div className="inline-flex items-center justify-center gap-2 mb-4 rounded-full border border-violet-200 dark:border-violet-500/30 bg-white/50 dark:bg-violet-500/10 backdrop-blur-sm px-4 py-1.5 text-xs font-bold uppercase tracking-wider text-violet-700 dark:text-violet-400 shadow-sm">
              <span className="relative flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-violet-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2 w-2 bg-violet-500"></span>
              </span>
              El Centro de Control
            </div>
            <h2 className="text-3xl md:text-5xl font-extrabold leading-tight text-gray-900 dark:text-white mb-6">
              Antes de responder un solo mensaje,
              <span className="block text-transparent bg-clip-text bg-gradient-to-r from-violet-600 to-fuchsia-500">ya sabes exactamente quién es esa clienta y cuánto vale.</span>
            </h2>
            <p className="text-lg text-gray-600 dark:text-gray-300">
              Nilah Inbox 2.0. Un panel de 3 columnas diseñado específicamente para salones y barberías. No solo chateas, operas tu negocio.
            </p>
          </div>

          {/* The visual Mockup */}
          <div className="mb-20">
            <NilahInboxMockup />
          </div>

          {/* Features columns */}
          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6 md:gap-8 relative z-10">
            
            {/* Feature 1: Bandeja Inteligente & Carpetas */}
            <div className="bg-white/60 dark:bg-white/5 backdrop-blur-md p-6 rounded-[2rem] border border-gray-100 dark:border-white/10 hover:shadow-xl hover:-translate-y-1 transition-all duration-300 relative overflow-hidden group">
              <div className="absolute top-0 right-0 w-32 h-32 bg-cyan-500/10 rounded-full blur-2xl group-hover:bg-cyan-500/20 transition-all" />
              <div className="w-12 h-12 bg-gradient-to-br from-cyan-100 to-blue-100 dark:from-cyan-500/20 dark:to-blue-500/20 rounded-xl border border-cyan-200 dark:border-cyan-500/30 shadow-sm flex items-center justify-center text-xl mb-4 relative z-10">
                📂
              </div>
              <h3 className="text-xl font-bold text-gray-900 dark:text-white mb-2 flex flex-wrap items-center gap-2">
                Carpetas Inteligentes <span className="bg-gradient-to-r from-cyan-500 to-blue-500 text-white text-[10px] px-2 py-0.5 rounded-full tracking-wider uppercase font-bold shadow-sm">Elite</span>
              </h3>
              <p className="text-gray-600 dark:text-gray-400 leading-relaxed text-sm relative z-10 mb-4">
                Organiza chats por etiquetas de colores. Separa Clientas VIP, Casos de Atención Inmediata o Seguimientos, filtrando el ruido para enfocarte en lo que genera ingresos.
              </p>
              <div className="flex flex-wrap gap-2 relative z-10">
                <span className="text-[10px] bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-400 px-2 py-1 rounded-md font-bold shadow-sm border border-amber-200 dark:border-amber-700/50">⏱️ Atención</span>
                <span className="text-[10px] bg-gradient-to-r from-pink-500 to-rose-500 text-white px-2 py-1 rounded-md font-bold shadow-sm">VIP</span>
                <span className="text-[10px] bg-gradient-to-r from-indigo-500 to-blue-500 text-white px-2 py-1 rounded-md font-bold shadow-sm">💳 Cotización</span>
              </div>
            </div>
            
            {/* Feature 2: Perfil Completo y LTV */}
            <div className="bg-white/60 dark:bg-white/5 backdrop-blur-md p-6 rounded-[2rem] border border-gray-100 dark:border-white/10 hover:shadow-xl hover:-translate-y-1 transition-all duration-300 relative overflow-hidden group">
              <div className="absolute top-0 right-0 w-32 h-32 bg-violet-500/10 rounded-full blur-2xl group-hover:bg-violet-500/20 transition-all" />
              <div className="w-12 h-12 bg-gradient-to-br from-violet-100 to-fuchsia-100 dark:from-violet-500/20 dark:to-fuchsia-500/20 rounded-xl border border-violet-200 dark:border-violet-500/30 shadow-sm flex items-center justify-center text-xl mb-4 relative z-10">
                💎
              </div>
              <h3 className="text-xl font-bold text-gray-900 dark:text-white mb-2 flex items-center gap-2">
                Perfil Deep AI <span className="bg-gradient-to-r from-violet-500 to-fuchsia-500 text-white text-[10px] px-2 py-0.5 rounded-full tracking-wider uppercase font-bold shadow-sm">Elite</span>
              </h3>
              <p className="text-gray-600 dark:text-gray-400 leading-relaxed text-sm relative z-10 mb-4">
                Mientras chateas, Nilah te muestra el LTV (Gasto Histórico), Score de Fiabilidad y Nivel de Riesgo de la clienta al instante. Sabes a quién tienes enfrente.
              </p>
              <div className="flex flex-col gap-2 relative z-10">
                <div className="flex justify-between items-center bg-gray-50/50 dark:bg-black/20 px-3 py-2 rounded-lg border border-gray-100 dark:border-white/5 shadow-inner">
                  <span className="text-[11px] text-gray-600 dark:text-gray-400 font-medium">Score de Fiabilidad</span>
                  <span className="text-[11px] font-black text-emerald-500 bg-emerald-100/50 dark:bg-emerald-500/10 px-2 py-0.5 rounded">95/100</span>
                </div>
                <div className="flex justify-between items-center bg-gray-50/50 dark:bg-black/20 px-3 py-2 rounded-lg border border-gray-100 dark:border-white/5 shadow-inner">
                   <span className="text-[11px] text-gray-600 dark:text-gray-400 font-medium">Nivel de Riesgo</span>
                   <span className="text-[11px] font-black text-red-500 bg-red-100/50 dark:bg-red-500/10 px-2 py-0.5 rounded">Alto Riesgo ⚠</span>
                </div>
              </div>
            </div>

            {/* Feature 3: Notas Ocultas y Colaboración */}
            <div className="bg-white/60 dark:bg-white/5 backdrop-blur-md p-6 rounded-[2rem] border border-gray-100 dark:border-white/10 hover:shadow-xl hover:-translate-y-1 transition-all duration-300 relative overflow-hidden group">
              <div className="absolute top-0 right-0 w-32 h-32 bg-amber-500/10 rounded-full blur-2xl group-hover:bg-amber-500/20 transition-all" />
              <div className="w-12 h-12 bg-gradient-to-br from-yellow-100 to-amber-100 dark:from-yellow-500/20 dark:to-amber-500/20 rounded-xl border border-yellow-200 dark:border-yellow-500/30 shadow-sm flex items-center justify-center text-xl mb-4 relative z-10">
                🤫
              </div>
              <h3 className="text-xl font-bold text-gray-900 dark:text-white mb-2 flex flex-wrap items-center gap-2">
                Notas "Whisper" <span className="bg-gradient-to-r from-amber-400 to-orange-500 text-white text-[10px] px-2 py-0.5 rounded-full tracking-wider uppercase font-bold shadow-sm">Elite</span>
              </h3>
              <p className="text-gray-600 dark:text-gray-400 leading-relaxed text-sm relative z-10 mb-4">
                Deja notas internas amarillas intercaladas en la conversación. Tu equipo coordina seguimientos y alertas directo en el chat sin que la clienta lo vea.
              </p>
              <div className="bg-gradient-to-r from-yellow-50 to-amber-50 dark:from-yellow-900/20 dark:to-amber-900/20 border border-yellow-200 dark:border-yellow-700/40 p-3 rounded-xl relative z-10 shadow-sm">
                 <p className="text-[10px] font-extrabold text-yellow-600 dark:text-yellow-400 uppercase tracking-wider mb-1 flex items-center gap-1">
                   <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M7 8h10M7 12h4m1 8l-4-4H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-3l-4 4z"></path></svg>
                   Nota Interna
                 </p>
                 <p className="text-xs text-yellow-800 dark:text-yellow-300 font-medium">Cuidado, canceló 3 veces. Pedir depósito 100%.</p>
              </div>
            </div>

                      </div>
        </div>
      </section>

      {/* === SECCIÓN 5 - DIFERENCIADORES === */}
      
      {/* ============================================================ */}
      {/* === SECCIÓN: SIMULADOR INTERACTIVO EN VIVO (CELULAR + FLUJOS) === */}
      {/* ============================================================ */}
      <section id="simulador" className="py-20 md:py-28 bg-gradient-to-br from-violet-50/60 via-fuchsia-50/40 to-white dark:from-[#0E0A16] dark:via-[#0A0A0A] dark:to-[#0A0A0A] relative overflow-hidden">
        <div className="relative mx-auto max-w-7xl px-4">
          <div className="text-center max-w-3xl mx-auto mb-12">
            <span className="inline-flex items-center gap-2 rounded-full bg-violet-100 border border-violet-200 px-4 py-1.5 text-xs font-bold uppercase tracking-wider text-violet-700 mb-4">
              📱 Pruébalo en Vivo
            </span>
            <h2 className="text-3xl md:text-5xl font-black text-gray-900 dark:text-white leading-tight">
              Mira cómo funciona todo <span className="text-violet-600">en el celular de tu clienta</span>
            </h2>
            <p className="text-gray-600 dark:text-gray-400 text-base md:text-lg mt-4">
              Elige entre Plan Nilah Glow y Plan Nilah Pro y haz clic en los pasos para ver la magia en tiempo real.
            </p>
          </div>
          <NilahFlowSimulator />
        </div>
      </section>

      <section id="precios" data-animate className="py-16 md:py-24 bg-white dark:bg-[#0A0A0A]">
        <div className={`mx-auto max-w-5xl px-4 ${getAnimationClass('precios')}`}>
          <div className="text-center mb-10 md:mb-16">
            <div className="inline-flex items-center gap-2 mb-4 rounded-full border border-pink-200 dark:border-pink-500/30 bg-pink-50 dark:bg-pink-500/10 px-4 py-1.5 text-xs font-bold uppercase tracking-wider text-pink-600 dark:text-pink-400">
              Inversión
            </div>
            <h2 className="text-3xl md:text-5xl font-extrabold mb-3 md:mb-4">Un sistema integral. Dos planes.</h2>
            <p className="text-base md:text-lg text-gray-500 dark:text-gray-400">Precios en USD · Equivalencia referencial en Soles para Perú.</p>
            {/* Urgency banner */}
            <div className="mt-5 inline-flex items-center gap-2 bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 px-4 sm:px-5 py-2 rounded-full">
              <span className="relative flex h-2 w-2 shrink-0">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2 w-2 bg-amber-500"></span>
              </span>
              <p className="text-xs sm:text-sm font-bold text-amber-700 dark:text-amber-400">Con que el sistema rescate 2 clientas al mes, se paga solo.</p>
            </div>
          </div>

          {/* Pricing Grid: Nilah Glow ($69) & Nilah Pro ($109) */}
          <div className="grid lg:grid-cols-2 gap-8 mb-12 max-w-5xl mx-auto">

            {/* PLAN NILAH GLOW ($69) */}
            <div className="h-full relative">
              <ParallaxTiltWrapper className="h-full">
                <div className="neon-border-container relative bg-white dark:bg-[#040f0a] rounded-[2rem] p-0.5 shadow-xl ultra-card-shadow-emerald h-full overflow-hidden group hover:shadow-emerald-500/30 transition-shadow">
                  <div className="neon-border-glow-emerald" />

                  <div className="relative z-10 bg-white dark:bg-[#040f0a] rounded-[1.95rem] p-6 lg:p-8 flex flex-col h-full">
                    <div className="absolute top-0 right-0 w-64 h-64 bg-emerald-500/10 rounded-full blur-3xl pointer-events-none" />

                    <div className="relative z-10 flex flex-col h-full">
                      <div className="flex justify-between items-start mb-5">
                        <div>
                          <h3 className="text-2xl md:text-3xl font-bold text-gray-900 dark:text-white tracking-tight">Nilah Glow</h3>
                          <p className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400 uppercase tracking-widest mt-1">Entrada · Rápido ROI · 3 Motores</p>
                        </div>
                        <div className="w-10 h-10 rounded-xl bg-emerald-600 flex items-center justify-center shadow-lg shadow-emerald-500/30 shrink-0">
                          <Gift size={20} className="text-white" />
                        </div>
                      </div>

                      <div className="mb-6">
                        <div className="flex items-baseline gap-1.5 mb-1">
                          <span className="text-4xl md:text-5xl font-extrabold text-gray-900 dark:text-white tracking-tighter">$69</span>
                          <span className="text-gray-500 font-semibold text-xs">USD / mes</span>
                        </div>
                        <p className="text-sm text-emerald-600 dark:text-emerald-400 font-bold">~S/ 249 / mes · Fidelización & Blindaje</p>
                      </div>

                      <div className="space-y-2.5 mb-6">
                        {[
                          {
                            icon: <Star size={17} className="text-white" />,
                            bg: 'bg-amber-500 shadow-amber-500/20',
                            border: 'border-amber-500/20',
                            title: 'Club Glow (Sellos VIP en WhatsApp)',
                            desc: 'Billetera digital sin apps (hitos 4, 8 y 12) + Wizard de margen 10–15% y filtro anti-fraude.'
                          },
                          {
                            icon: <ShieldCheck size={17} className="text-white" />,
                            bg: 'bg-emerald-600 shadow-emerald-500/20',
                            border: 'border-emerald-500/20',
                            title: 'Escudo de Reputación 1–5⭐',
                            desc: '30–60 min post-cita: 4–5⭐ van a Google Maps + confeti; 1–3⭐ alertan en privado a la dueña.'
                          },
                          {
                            icon: <Heart size={17} className="text-white" />,
                            bg: 'bg-pink-500 shadow-pink-500/20',
                            border: 'border-pink-500/20',
                            title: 'Cumpleaños VIP en 2 Tiempos',
                            desc: '7 días antes con regalo de sellos (a 1 sello del premio) + felicitación el día exacto.'
                          },
                          {
                            icon: <BarChart3 size={17} className="text-white" />,
                            bg: 'bg-cyan-600 shadow-cyan-500/20',
                            border: 'border-cyan-500/20',
                            title: 'Auditoría de Staff & Ficha de Clienta',
                            desc: 'Termómetro de calidad por estilista, agenda e historial completo en tiempo real.'
                          },
                        ].map((feat, i) => (
                          <div key={i} className={`flex items-start gap-3 p-3 rounded-xl glass-widget border ${feat.border} shadow-sm`}>
                            <div className={`w-8 h-8 rounded-lg ${feat.bg} shadow-lg flex items-center justify-center shrink-0 mt-0.5`}>
                              {feat.icon}
                            </div>
                            <div>
                              <p className="text-sm font-semibold text-gray-900 dark:text-white leading-tight">{feat.title}</p>
                              <p className="text-xs text-gray-500 dark:text-gray-400 leading-snug mt-0.5">{feat.desc}</p>
                            </div>
                          </div>
                        ))}
                      </div>

                      <div className="mt-auto">
                        <a
                          href="https://wa.me/51926285289?text=Hola!%20Quiero%20activar%20el%20Plan%20Nilah%20Glow%20(%2469%20USD)"
                          target="_blank"
                          rel="noopener noreferrer"
                          className="w-full flex items-center justify-center gap-2 py-4 px-6 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-base shadow-xl shadow-emerald-500/25 hover:scale-[1.02] active:scale-95 transition-all relative z-10"
                        >
                          Activar Nilah Glow
                          <ArrowRight size={20} />
                        </a>
                      </div>
                    </div>
                  </div>
                </div>
              </ParallaxTiltWrapper>
            </div>

            {/* PLAN NILAH PRO ($109) */}
            <div className="h-full relative mt-4 lg:mt-0">
              <div className="absolute -top-4 left-1/2 -translate-x-1/2 bg-gradient-to-r from-violet-600 to-fuchsia-600 text-white text-[10px] font-black px-4 py-1.5 rounded-full shadow-lg whitespace-nowrap z-50 tracking-widest animate-pulse border border-white/20">
                MÁS VENDIDO — RETENCIÓN 360°
              </div>

              <ParallaxTiltWrapper className="h-full">
                <div className="neon-border-container relative bg-white dark:bg-[#06040f] rounded-[2rem] p-0.5 shadow-2xl ultra-card-shadow h-full overflow-hidden group">
                  <div className="neon-border-glow" />

                  <div className="relative z-10 bg-white dark:bg-[#06040f] rounded-[1.95rem] p-6 lg:p-8 flex flex-col h-full">
                    <div className="absolute top-0 right-0 w-64 h-64 bg-violet-500/10 rounded-full blur-3xl pointer-events-none" />

                    <div className="relative z-10 flex flex-col h-full">
                      <div className="flex justify-between items-start mb-5">
                        <div>
                          <h3 className="text-2xl md:text-3xl font-bold text-gray-900 dark:text-white tracking-tight">Nilah Pro</h3>
                          <p className="text-[10px] font-bold text-violet-500 uppercase tracking-widest mt-1">Todo Nilah Glow + Operación 360°</p>
                        </div>
                        <div className="w-10 h-10 rounded-xl bg-violet-600 flex items-center justify-center shadow-lg shadow-violet-500/30 shrink-0">
                          <Rocket size={20} className="text-white" />
                        </div>
                      </div>

                      <div className="mb-6">
                        <div className="flex items-baseline gap-1.5 mb-1">
                          <span className="text-4xl md:text-5xl font-extrabold text-gray-900 dark:text-white tracking-tighter">$109</span>
                          <span className="text-gray-500 font-semibold text-xs">USD / mes</span>
                        </div>
                        <p className="text-sm font-bold text-violet-600 dark:text-violet-400">~S/ 390 / mes · Circuito completo</p>
                      </div>

                      <div className="space-y-2.5 mb-6">
                        {[
                          {
                            icon: <CheckCircle2 size={17} className="text-white" />,
                            bg: 'bg-emerald-600 shadow-emerald-500/20',
                            border: 'border-emerald-500/20',
                            title: 'Todo lo incluido en Nilah Glow',
                            desc: 'Club Glow VIP, Escudo 1–5⭐, Auditoría de Staff y Cumpleaños VIP en 2 tiempos.'
                          },
                          {
                            icon: <Bell size={17} className="text-white" />,
                            bg: 'bg-violet-600 shadow-violet-500/20',
                            border: 'border-violet-500/20',
                            title: 'Guardián Anti No-Show (24h / 3h + GPS)',
                            desc: 'Confirmación/reprogramación 24h antes y cuenta regresiva 3h antes con ubicación GPS.'
                          },
                          {
                            icon: <Sparkles size={17} className="text-white" />,
                            bg: 'bg-fuchsia-600 shadow-fuchsia-500/20',
                            border: 'border-fuchsia-500/20',
                            title: 'Guía de Cuidados Post-Cita (24h y Día 7–10)',
                            desc: 'Blindaje técnico según servicio (alisado, pestañas, uñas). Se adapta si calificó 1–3⭐.'
                          },
                          {
                            icon: <Clock size={17} className="text-white" />,
                            bg: 'bg-amber-500 shadow-amber-500/20',
                            border: 'border-amber-500/20',
                            title: 'Radar de Retoque (18–21d) & Rescate (35–40d)',
                            desc: 'Invita a retoque técnico y rescata desde sus sellos acumulados, cero spam.'
                          },
                          {
                            icon: <Megaphone size={17} className="text-white" />,
                            bg: 'bg-cyan-600 shadow-cyan-500/20',
                            border: 'border-cyan-500/20',
                            title: 'Micro-Campañas Festivas + Inbox 2.0',
                            desc: 'Goteo humano 10–14 días antes (5–12/día, tope 25–30/día) + Inbox con Perfil LTV.'
                          },
                        ].map((feat, i) => (
                          <div key={i} className={`flex items-start gap-3 p-3 rounded-xl glass-widget border ${feat.border} shadow-sm`}>
                            <div className={`w-8 h-8 rounded-lg ${feat.bg} shadow-lg flex items-center justify-center shrink-0 mt-0.5`}>
                              {feat.icon}
                            </div>
                            <div>
                              <p className="text-sm font-semibold text-gray-900 dark:text-white leading-tight">{feat.title}</p>
                              <p className="text-xs text-gray-500 dark:text-gray-400 leading-snug mt-0.5">{feat.desc}</p>
                            </div>
                          </div>
                        ))}
                      </div>

                      <div className="mt-auto">
                        <a
                          href="https://wa.me/51926285289?text=Hola!%20Quiero%20activar%20el%20Plan%20Nilah%20Pro%20(%24109%20USD)"
                          target="_blank"
                          rel="noopener noreferrer"
                          className="w-full flex items-center justify-center gap-2 py-4 px-6 rounded-2xl bg-gradient-to-r from-violet-600 to-fuchsia-600 text-white font-bold text-base shadow-xl shadow-violet-500/30 hover:shadow-violet-500/50 hover:scale-[1.02] active:scale-95 transition-all relative z-10"
                        >
                          Activar Nilah Pro
                          <ArrowRight size={20} />
                        </a>
                      </div>
                    </div>
                  </div>
                </div>
              </ParallaxTiltWrapper>
            </div>

          </div>

          {/* ROI Calculator Nota */}
          <div className="max-w-3xl mx-auto mb-10 text-center bg-violet-50 dark:bg-violet-500/10 rounded-2xl p-5 sm:p-6 border border-violet-100 dark:border-violet-500/20">
            <h4 className="font-bold text-base sm:text-lg mb-2 text-violet-700 dark:text-violet-300 flex items-center justify-center gap-2">
              <BarChart3 size={20}/> Matemática simple de retorno
            </h4>
            <p className="text-sm md:text-base text-gray-600 dark:text-gray-300 leading-relaxed font-medium">
              El Plan <span className="font-bold text-emerald-600 dark:text-emerald-400">Nilah Glow cuesta $69 USD</span> y <span className="font-bold text-violet-600 dark:text-violet-400">Nilah Pro $109 USD</span>.{' '}
              Con que el circuito te rescate <span className="font-bold text-gray-900 dark:text-white">2 clientas al mes</span> (o frene 1 queja antes de que se vaya), <strong className="text-gray-900 dark:text-white">la mensualidad se paga sola.</strong>
            </p>
          </div>

          {/* CAJA SEPARADA: SETUP */}
          <div className="max-w-3xl mx-auto relative rounded-3xl bg-gray-900 text-white p-8 md:p-12 shadow-2xl overflow-hidden group">
             <div className="absolute top-0 right-0 w-64 h-64 bg-violet-500/20 rounded-full blur-3xl opacity-50 group-hover:opacity-100 transition-opacity duration-700" />
            
            <div className="md:flex gap-8 relative z-10">
              <div className="md:w-1/3 mb-6 md:mb-0">
                <div className="inline-flex items-center justify-center h-16 w-16 bg-white/10 rounded-2xl mb-4 text-violet-400 backdrop-blur-sm">
                  <Zap size={32} />
                </div>
                <h4 className="text-2xl font-bold mb-2">Setup Inicial</h4>
                <p className="text-xs font-bold text-amber-400 uppercase tracking-wider mb-3">Pago único · No mensual</p>
                <div className="flex items-baseline gap-2 mb-1">
                  <span className="text-3xl font-bold text-white">${planPrices.setup}</span>
                  <span className="text-gray-400 text-sm">USD</span>
                  <span className="text-gray-500 text-sm line-through">${planPrices.setup_reg}</span>
                </div>
                <div className="flex items-center gap-2 mb-4">
                  <span className="text-sm font-semibold text-violet-300">S/ {planPrices.setup_pen}</span>
                  <span className="text-xs text-gray-500 line-through">S/ {planPrices.setup_reg_pen}</span>
                </div>
                <p className="text-sm text-gray-400 leading-relaxed">
                  El setup no es un trámite técnico. Es la diferencia entre un sistema que funciona desde el día 1 y uno que nunca arranca.
                </p>
              </div>
              <div className="md:w-2/3">
                <p className="text-xs font-bold uppercase tracking-wider text-gray-500 mb-4 bg-white/5 inline-block px-3 py-1 rounded-lg">QUÉ HACEMOS NOSOTROS:</p>
                <div className="grid sm:grid-cols-2 gap-3 text-sm">
                  <div className="flex gap-2"><CheckCircle2 size={16} className="text-emerald-400 shrink-0" /> Personalización con tu nombre y estilo</div>
                  <div className="flex gap-2"><CheckCircle2 size={16} className="text-emerald-400 shrink-0" /> Conexión con tu <span className="whatsapp-highlight">WhatsApp</span> Business</div>
                  <div className="flex gap-2"><CheckCircle2 size={16} className="text-emerald-400 shrink-0" /> Carga de servicios, precios y equipo</div>
                  <div className="flex gap-2"><CheckCircle2 size={16} className="text-emerald-400 shrink-0" /> Configuramos si cobras o no depósito, y en qué casos</div>
                  <div className="flex gap-2"><CheckCircle2 size={16} className="text-emerald-400 shrink-0" /> Mensajes de rescate listos para tu salón</div>
                  <div className="flex gap-2"><CheckCircle2 size={16} className="text-emerald-400 shrink-0" /> Capacitación en vivo para tu equipo</div>
                </div>
                
                {/* Garantía Destacada */}
                <div className="mt-6 bg-emerald-500/10 border border-emerald-500/30 rounded-xl p-4 flex gap-3 text-emerald-500 items-start">
                  <Shield size={24} className="shrink-0" />
                  <div>
                    <strong className="block text-emerald-400 mb-1">Garantía 100% libre de riesgo:</strong>
                    <p className="text-sm text-emerald-100/70">Si al día 7 el sistema no funciona como prometimos, te devolvemos el setup completo. Sin preguntas.</p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* === SECCIÓN 8 - SOCIAL PROOF (Escasez Real) === */}
      <section id="social-proof" data-animate className="py-20 bg-violet-600 dark:bg-[#111] overflow-hidden relative">
         <div className="absolute inset-0 bg-[url('data:image/svg+xml;base64,PHN2ZyB3aWR0aD0iMjAiIGhlaWdodD0iMjAiIHhtbG5zPSJodHRwOi8vd3d3LnczLm9yZy8yMDAwL3N2ZyI+PGNpcmNsZSBjeD0iMSIgY3k9IjEiIHI9IjEiIGZpbGw9InJnYmEoMjU1LDI1NSwyNTUsMC4wNSkiLz48L3N2Zz4=')] absolute opacity-50" />
        <div className={`relative mx-auto max-w-4xl px-4 text-center ${getAnimationClass('social-proof')}`}>
          <h2 className="text-3xl md:text-5xl font-extrabold text-white mb-8 max-w-2xl mx-auto">
            Los primeros salones que probaron el sistema no volvieron atrás.
          </h2>
          
          <div className="bg-white/10 dark:bg-white/5 backdrop-blur-md border border-white/20 rounded-3xl p-8 md:p-10 text-left md:text-center text-white/90">
            <span className="bg-rose-500 text-white text-xs font-bold uppercase tracking-widest px-3 py-1 rounded-full mb-6 inline-block">Nota Honesta</span>
            <p className="text-lg md:text-xl font-medium mb-4 leading-relaxed">
              Nilah IA está en etapa de lanzamiento exclusivo. Estamos incorporando a los <strong className="text-white">primeros 20 salones</strong> con acompañamiento directo del equipo fundador.
            </p>
            <p className="text-white/70 mb-8">
              El precio de lanzamiento está activo ahora. Cuando lleguemos a 20 clientes, la suscripción sube.
            </p>
            <div className="flex justify-center">
              <a href="https://wa.me/51926285289?text=Hola!%20Quiero%20ser%20de%20los%20primeros%2020%20con%20Nilah%20IA" target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 bg-white text-violet-600 dark:bg-violet-500 dark:text-white dark:border-violet-400 font-bold px-8 py-4 rounded-full shadow-2xl hover:scale-105 transition-transform">
                <MessageCircle size={20} /> Quiero ser de los primeros 20 →
              </a>
            </div>
          </div>
        </div>
      </section>

      {/* === SECCIÓN 9 - FAQ === */}
      <section id="faq" data-animate className="py-16 md:py-24 bg-gray-50 dark:bg-[#0E0E0E]">
        <div className={`mx-auto max-w-3xl px-4 ${getAnimationClass('faq')}`}>
          <h2 className="text-2xl sm:text-3xl font-bold text-center mb-8 md:mb-12 md:text-4xl lg:text-5xl text-gray-900 dark:text-white">
            Preguntas que probablemente ya tienes
          </h2>
          <div className="space-y-3 md:space-y-4">
            {[
              {
                q: <>¿Me van a bloquear el número de <span className="whatsapp-highlight">WhatsApp</span> por enviar estos mensajes?</>,
                a: <>NO. Nilah no hace spam masivo ni dispara a números fríos de más de 45 días. Tiene un kill-switch estricto de 25 a 30 mensajes automáticos diarios como tope y pausas humanas aleatorias de 25 a 55 segundos entre envíos.</>
              },
              {
                q: '¿Mis clientas tienen que descargar una app o recordar contraseñas?',
                a: 'Para nada. Su tarjeta de sellos Club Glow vive dentro de su propio WhatsApp mediante un enlace web responsive. Cero descargas, cero fricción.'
              },
              {
                q: '¿Qué pasa si una clienta califica mal (1 a 3 estrellas)?',
                a: 'Se activa el Escudo de Reputación: NO se le envía el enlace de Google Maps. Se abre un canal empático privado, llega una alerta en caliente a la dueña para resolverlo en privado y los sellos se difieren 24 horas.'
              },
              {
                q: '¿Regalar premios en Club Glow no afecta mi margen de ganancia?',
                a: 'No, porque el Wizard Glow calcula tus hitos 4, 8 y 12 para que el costo real en insumos nunca supere el 10%–15% del gasto acumulado de la clienta, además de exigir un ticket mínimo por sello.'
              },
              {
                q: '¿Puedo contratar solo el módulo de sellos o solo recordatorios?',
                a: 'No vendemos módulos sueltos. Si pones sellos sin el escudo que frena quejas o sin cumpleaños VIP que las hace volver, se vuelve otro cartón olvidado. Vendemos el circuito completo porque es lo que garantiza retorno.'
              },
              {
                q: '¿Necesito saber algo técnico o tengo permanencia?',
                a: 'Nada técnico: nosotros conectamos tu WhatsApp, cargamos tu catálogo y activamos todo por ti. Además, no hay contratos de permanencia: puedes cancelar cuando quieras.'
              }
            ].map((item, i) => (
              <div key={i} className="rounded-2xl bg-white dark:bg-[#141414] border border-gray-100 dark:border-white/5 overflow-hidden hover:border-violet-200 dark:hover:border-violet-500/30 transition-all shadow-sm">
                <button
                  onClick={() => setOpenFaq(openFaq === i ? null : i)}
                  className="w-full flex items-center justify-between p-4 sm:p-6 text-left font-bold text-gray-800 dark:text-gray-100 text-base sm:text-lg hover:bg-gray-50 dark:hover:bg-white/5 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
                >
                  <span className="pr-4">{item.q}</span>
                  <div className={`shrink-0 h-8 w-8 rounded-full flex items-center justify-center transition-all duration-300 ${openFaq === i ? 'bg-violet-100 dark:bg-violet-500/20 text-violet-600 dark:text-violet-400 rotate-180' : 'bg-gray-100 dark:bg-white/10 text-gray-400'}`}>
                    <ChevronDown size={18} />
                  </div>
                </button>
                <div className={`overflow-hidden transition-all duration-300 ${openFaq === i ? 'max-h-96 opacity-100' : 'max-h-0 opacity-0'}`}>
                  <div className="px-4 sm:px-6 pb-5 pt-2 text-sm sm:text-base text-gray-600 dark:text-gray-400 leading-relaxed border-t border-gray-50 dark:border-white/5 mt-1">
                    {item.a}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* === SECCIÓN 10 - CTA FINAL === */}
      <section id="cta-final" className="py-16 md:py-24 bg-gradient-to-br from-gray-900 to-black relative overflow-hidden text-center text-white">
        <MorphingBlob className="top-0 right-0" colors="from-violet-500/20 via-pink-500/10 to-transparent" size="h-[600px] w-[600px]" />
        
        <div className="mx-auto max-w-4xl px-4 relative z-10">
          <h2 className="text-2xl sm:text-3xl md:text-5xl font-extrabold mb-6 leading-tight">
            En este momento hay clientas en tu <span className="whatsapp-highlight">WhatsApp</span> que no han vuelto en semanas.
          </h2>
          <p className="text-lg md:text-2xl font-medium text-gray-400 mb-8 max-w-2xl mx-auto leading-relaxed">
            Mañana pueden seguir ahí dormidas. <span className="text-white block mt-2">O puedes activar el circuito que las hace volver solas.</span>
          </p>

          <div className="bg-white/5 border border-white/10 rounded-2xl p-5 sm:p-6 max-w-lg mx-auto mb-8 md:mb-10 backdrop-blur-sm">
            <p className="text-xs sm:text-sm font-medium mb-3 opacity-80 uppercase tracking-widest">Resumen de lanzamiento</p>
            <ul className="text-left text-sm sm:text-base space-y-2">
              <li className="flex items-center gap-2"><CheckCircle2 size={16} className="text-emerald-500 shrink-0"/> Activación asistida en 24 horas.</li>
              <li className="flex items-center gap-2"><CheckCircle2 size={16} className="text-emerald-500 shrink-0"/> Sin descargas para tus clientas.</li>
              <li className="flex items-center gap-2"><CheckCircle2 size={16} className="text-emerald-500 shrink-0"/> Desde <span className="text-emerald-400 font-bold">$69 USD/mes</span> (se paga con 2 clientas).</li>
            </ul>
          </div>

          <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
            <button
              onClick={() => scrollToSection('precios')}
              className="w-full sm:w-auto rounded-full bg-gradient-to-r from-violet-600 to-fuchsia-600 px-8 sm:px-10 py-4 sm:py-5 text-base sm:text-lg font-bold text-white shadow-xl shadow-violet-500/30 flex items-center justify-center gap-2 transition-all hover:scale-105 hover:shadow-violet-500/50 active:scale-95 cursor-pointer"
            >
              <Sparkles size={22} /> Ver Planes Glow & Pro →
            </button>
            <a
              href="https://wa.me/51926285289?text=Hola!%20Quiero%20una%20demo%20de%20Nilah%20IA"
              target="_blank"
              rel="noopener noreferrer"
              className="w-full sm:w-auto rounded-full bg-white/10 border-2 border-white/20 hover:border-white/50 px-8 sm:px-10 py-4 sm:py-5 text-base sm:text-lg font-semibold hover:bg-white/20 transition-all flex items-center justify-center gap-2"
            >
              <MessageCircle size={20} /> Hablar con asesor
            </a>
          </div>

          <div className="mt-12 flex items-center justify-center gap-3 text-sm text-gray-400">
            <Shield size={20} className="text-emerald-500"/>
            Garantía de 7 días en el setup. Si no funciona, te devolvemos todo.
          </div>
        </div>
      </section>

      {/* === DESCARGA LA APP === */}
      <AppDownloadSection />

      {/* === FOOTER === */}
      <footer className="bg-white dark:bg-[#050505] border-t border-gray-100 dark:border-white/5 py-12">
        <div className="mx-auto max-w-6xl px-4 flex flex-col md:flex-row items-center justify-between gap-6">
          <div className="flex items-center gap-2">
            <Leaf className="text-violet-500" size={24} />
            <span className="text-xl font-bold dark:text-white">Korat Flow</span>
          </div>
          
          <div className="flex gap-6 text-sm font-medium text-gray-500 dark:text-gray-400">
            <a href="https://instagram.com" target="_blank" rel="noopener noreferrer" className="hover:text-violet-500 transition-colors">Instagram</a>
            <a href="https://tiktok.com" target="_blank" rel="noopener noreferrer" className="hover:text-violet-500 transition-colors">TikTok</a>
            <Link to="/nilah/login" className="hover:text-violet-500 transition-colors">Login Clientes</Link>
          </div>

          <p className="text-sm text-gray-400 text-center md:text-right">
            © {new Date().getFullYear()} Nilah IA by Korat Flow.<br/>Hecho con 💜 en Perú para Latinoamérica.
          </p>
        </div>
      </footer>
    </div>
    </>
  );
};

export default LandingPage;
