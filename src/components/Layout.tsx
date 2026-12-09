import {
  Bell,
  CalendarRange,
  ClipboardList,
  Coins,
  FileText,
  HandCoins,
  Info,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageCircle,
  PanelLeftClose,
  PanelLeftOpen,
  PawPrint,
  Plane,
  Settings,
  Upload,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { Fragment, ReactNode, useEffect, useState } from 'react';
import { matchPath, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { useGlobalChatPanel } from '../contexts/globalChatContext';
import { GlobalChatProvider } from '../contexts/GlobalChatProvider';
import { GoogleCalendarProvider } from '../contexts/GoogleCalendarProvider';
import { cn } from '../lib/utils';
import { DATA_CHANGED_EVENT } from '../services/chatService';
import { GlobalChatPanel } from './Chat/GlobalChatPanel';
import { GlobalImportProgress } from './Imports/GlobalImportProgress';
import { GoogleCalendarAccountButton } from './GoogleCalendarConnection';
import { ReminderBell } from './Reminders/ReminderBell';
import { ScrollButtons } from './ScrollButtons';
import { HelpMenu } from './Tour/HelpMenu';

interface LayoutProps {
  children: ReactNode;
}

const navItems = [
  { path: 'dashboard', activePaths: ['dashboard'], label: 'Dashboard', icon: LayoutDashboard, activeClass: 'bg-indigo-600 text-white' },
  { path: 'ledger', activePaths: ['ledger', 'monthly'], label: 'Mes', icon: ClipboardList, activeClass: 'bg-sky-600 text-white' },
  { path: 'plan', activePaths: ['plan'], label: 'Plan de gastos', icon: CalendarRange, activeClass: 'bg-emerald-600 text-white' },
  { path: 'imports', activePaths: ['imports'], label: 'Importar', icon: Upload, activeClass: 'bg-cyan-600 text-white' },
  { path: 'loans', activePaths: ['loans'], label: 'Préstamos', icon: Coins, activeClass: 'bg-amber-600 text-white' },
  { path: 'pasanaco', activePaths: ['pasanaco'], label: 'Pasanaco', icon: Users, activeClass: 'bg-orange-600 text-white' },
  { path: 'settlements', activePaths: ['settlements'], label: 'Liquidaciones', icon: HandCoins, activeClass: 'bg-teal-600 text-white' },
  { path: 'reminders', activePaths: ['reminders'], label: 'Recordatorios', icon: Bell, activeClass: 'bg-rose-600 text-white' },
  { path: 'zeus', activePaths: ['zeus'], label: 'Zeus', icon: PawPrint, activeClass: 'bg-teal-700 text-white' },
  { path: 'trips', activePaths: ['trips'], label: 'Viajes', icon: Plane, activeClass: 'bg-sky-700 text-white' },
    { path: 'contracts', activePaths: ['contracts'], label: 'Contratos', icon: FileText, activeClass: 'bg-stone-700 text-white' },
  { path: 'assistant', activePaths: ['assistant'], label: 'Asistente', icon: MessageCircle, activeClass: 'bg-fuchsia-600 text-white' },
  { path: 'settings', activePaths: ['settings'], label: 'Configuración', icon: Settings, activeClass: 'bg-slate-700 text-white' },
  { path: 'ayuda', activePaths: ['ayuda'], label: 'Cómo usar la app', icon: Info, activeClass: 'bg-violet-600 text-white' },
];

// Screens with wide tables get extra room; the rest keep a readable width.
const wideContentPaths = ['imports', 'movements', 'ledger', 'monthly', 'plan'];

// Not re-mounted when data changes: the chat pages would lose their conversation, and «Mes» reloads itself
// so its search, folds and scroll position survive.
const keepMountedOnDataChangePaths = ['/assistant', '/imports', '/ledger'];

const SIDEBAR_COLLAPSED_KEY = 'sidebar-collapsed';

export function Layout({ children }: LayoutProps) {
  return (
    <GoogleCalendarProvider>
      <GlobalChatProvider>
        <LayoutShell>{children}</LayoutShell>
      </GlobalChatProvider>
    </GoogleCalendarProvider>
  );
}

function LayoutShell({ children }: LayoutProps) {
  const { signOut } = useAuth();
  const { view: chatView, hidden: chatHidden, minimizePanel: minimizeChat } = useGlobalChatPanel();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === 'true');
  // Changing it re-mounts only the routed page so it refetches; the assistant and the rest of the layout keep their state.
  const [pageKey, setPageKey] = useState(0);
  const navigate = useNavigate();
  const location = useLocation();

  const currentPath = location.pathname.replace('/', '') || 'dashboard';
  const keepPageMounted = keepMountedOnDataChangePaths.some((path) => matchPath(path, location.pathname) !== null);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [location.pathname]);

  // An action confirmed in the assistant changed data: refresh the page on screen.
  useEffect(() => {
    if (keepPageMounted) return;
    const remountPage = () => setPageKey((key) => key + 1);
    window.addEventListener(DATA_CHANGED_EVENT, remountPage);
    return () => window.removeEventListener(DATA_CHANGED_EVENT, remountPage);
  }, [keepPageMounted]);

  const handleSignOut = async () => {
    await signOut();
    navigate('/login');
  };

  const onNavigate = (path: string) => {
    setMobileMenuOpen(false);
    navigate(`/${path}`);
  };

  const toggleSidebar = () => {
    setSidebarCollapsed((collapsed) => {
      localStorage.setItem(SIDEBAR_COLLAPSED_KEY, String(!collapsed));
      return !collapsed;
    });
  };

  const NavLinks = ({ compact = false }: { compact?: boolean }) => (
    <nav className={cn('flex-1 space-y-0.5', compact ? 'px-2' : 'px-3')} data-tour="nav">
      {navItems.map((item) => {
        const Icon = item.icon;
        const active = item.activePaths.includes(currentPath);
        return (
          <button
            key={item.path}
            data-tour={`nav-${item.path}`}
            onClick={() => onNavigate(item.path)}
            aria-current={active ? 'page' : undefined}
            aria-label={compact ? item.label : undefined}
            title={compact ? item.label : undefined}
            className={cn(
              'flex w-full items-center gap-3 rounded-md py-2 text-sm transition-colors',
              compact ? 'justify-center px-0' : 'px-3',
              active
                ? `${item.activeClass} font-medium shadow-sm`
                : 'text-muted-foreground hover:bg-accent hover:text-accent-foreground',
            )}
          >
            <Icon className="h-4 w-4 shrink-0" />
            {!compact && item.label}
          </button>
        );
      })}
    </nav>
  );

  const sidebarButtonClass = cn(
    'flex w-full items-center gap-3 rounded-md py-2 text-sm text-muted-foreground transition-colors hover:bg-accent',
    sidebarCollapsed ? 'justify-center px-0' : 'px-3',
  );

  return (
    <div className="min-h-screen bg-background md:flex">
      {/* Sidebar (desktop) */}
      <aside
        className={cn(
          'hidden shrink-0 flex-col border-r bg-card transition-[width] md:sticky md:top-0 md:flex md:h-screen',
          sidebarCollapsed ? 'w-16' : 'w-64',
        )}
      >
        <div className={cn('flex h-16 shrink-0 items-center gap-2 border-b', sidebarCollapsed ? 'justify-center px-2' : 'px-5')}>
          <div className="rounded-md bg-primary p-1.5">
            <Wallet className="h-4 w-4 text-primary-foreground" />
          </div>
          {!sidebarCollapsed && (
            <>
              <span className="text-base font-semibold tracking-tight">Mi Finanzas</span>
              <div className="ml-auto">
                <HelpMenu align="left" />
              </div>
            </>
          )}
        </div>
        <div className={cn('flex shrink-0 border-b py-2', sidebarCollapsed ? 'justify-center px-2' : 'px-3')}>
          <ReminderBell variant={sidebarCollapsed ? 'topbar' : 'sidebar'} />
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto py-4">
          <NavLinks compact={sidebarCollapsed} />
        </div>
        <div className={cn('shrink-0 space-y-0.5 border-t', sidebarCollapsed ? 'p-2' : 'p-3')}>
          <button
            onClick={toggleSidebar}
            aria-label={sidebarCollapsed ? 'Expandir menú' : 'Contraer menú'}
            title={sidebarCollapsed ? 'Expandir menú' : 'Contraer menú'}
            className={cn(sidebarButtonClass, 'hover:text-accent-foreground')}
          >
            {sidebarCollapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
            {!sidebarCollapsed && 'Contraer menú'}
          </button>
          <button
            onClick={() => void handleSignOut()}
            aria-label="Salir"
            title={sidebarCollapsed ? 'Salir' : undefined}
            className={cn(sidebarButtonClass, 'hover:text-negative')}
          >
            <LogOut className="h-4 w-4" />
            {!sidebarCollapsed && 'Salir'}
          </button>
        </div>
      </aside>

      {/* Mobile top bar */}
      <div className="flex h-14 items-center justify-between border-b bg-card px-4 md:hidden">
        <div className="flex items-center gap-2">
          <div className="rounded-md bg-primary p-1.5">
            <Wallet className="h-4 w-4 text-primary-foreground" />
          </div>
          <span className="font-semibold tracking-tight">Mi Finanzas</span>
        </div>
        <div className="flex items-center gap-1">
          <ReminderBell variant="topbar" />
          <HelpMenu compact align="right" />
          <button
            data-tour="mobile-menu-button"
            onClick={() => {
              // The open assistant would cover the lower part of the menu.
              if (!mobileMenuOpen && chatView === 'open') minimizeChat();
              setMobileMenuOpen(!mobileMenuOpen);
            }}
            className="rounded-md p-2 hover:bg-accent"
            aria-label={mobileMenuOpen ? 'Cerrar menú' : 'Abrir menú'}
          >
            {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {/* Mobile menu */}
      {mobileMenuOpen && (
        <div className="flex flex-col border-b bg-card md:hidden">
          <NavLinks />
          <div className="border-t p-3">
            <button
              onClick={() => { setMobileMenuOpen(false); void handleSignOut(); }}
              className="flex w-full items-center gap-3 rounded-md px-3 py-2 text-sm text-negative hover:bg-accent"
            >
              <LogOut className="h-4 w-4" />
              Salir
            </button>
          </div>
        </div>
      )}

      {/* overflow-x-clip (not hidden) so main doesn't become a scroll container and sticky headers keep working. */}
      <main className="min-w-0 flex-1 overflow-x-clip">
        <div className="border-b bg-card px-4 py-2 sm:px-6 lg:px-8">
          <GoogleCalendarAccountButton />
        </div>
        <div
          className={cn(
            'mx-auto px-4 py-5 sm:px-6 lg:px-8',
            wideContentPaths.includes(currentPath) ? 'max-w-[1500px]' : 'max-w-6xl',
            // On small screens the assistant sits over the bottom of the page: leave room to scroll past it.
            !chatHidden && chatView === 'open' && 'pb-[65vh] lg:pb-5',
            !chatHidden && chatView === 'minimized' && 'pb-16 lg:pb-5',
          )}
        >
          <Fragment key={pageKey}>{children}</Fragment>
        </div>
      </main>
      {/* On large screens it docks as a column to the right of main. */}
      <GlobalChatPanel />
      <ScrollButtons />
      <GlobalImportProgress />
    </div>
  );
}