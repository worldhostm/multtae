import { createBrowserRouter, Navigate, RouterProvider } from 'react-router';
import { EmptyState } from '@multtae/ui';
import { AppShell, RequireAuth } from './components/shell';
import LoginPage from './pages/login';
import SelectBusinessPage from './pages/select-business';
import OnboardingPage from './pages/onboarding';
import TodayPage from './pages/today';
import BookingsPage from './pages/bookings';
import BookingDetailPage from './pages/booking-detail';
import CalendarPage from './pages/calendar';
import QuickBookingPage from './pages/quick-booking';
import DeparturePage from './pages/departure';
import ManifestPage from './pages/manifest';
import ProductsPage from './pages/products';
import ProductFormPage from './pages/products/form';
import SettingsPage from './pages/settings';
import MorePage from './pages/more';
import NotificationsPage from './pages/notifications';

const phase2 = (what: string) => <div className="card"><EmptyState reason={`${what}은(는) 2단계에서 제공됩니다`} /></div>;

const router = createBrowserRouter([
  { path: '/login', element: <LoginPage /> },
  { path: '/select-business', element: <RequireAuth><SelectBusinessPage /></RequireAuth> },
  { path: '/onboarding', element: <RequireAuth><OnboardingPage /></RequireAuth> },
  {
    element: <RequireAuth><AppShell /></RequireAuth>,
    children: [
      { path: '/', element: <Navigate to="/today" replace /> },
      { path: '/today', element: <TodayPage /> },
      { path: '/bookings', element: <BookingsPage /> },
      { path: '/bookings/:id', element: <BookingDetailPage /> },
      { path: '/calendar', element: <CalendarPage /> },
      { path: '/quick-booking', element: <QuickBookingPage /> },
      { path: '/departure/:scheduleId', element: <DeparturePage /> },
      { path: '/manifest/:scheduleId', element: <ManifestPage /> },
      { path: '/products', element: <ProductsPage /> },
      { path: '/products/new', element: <ProductFormPage /> },
      { path: '/products/:id', element: <ProductFormPage /> },
      { path: '/settings', element: <SettingsPage /> },
      { path: '/more', element: <MorePage /> },
      { path: '/notifications', element: <NotificationsPage /> },
      { path: '/customers', element: phase2('고객 관리') },
      { path: '/settlements', element: phase2('정산') },
      { path: '/posts/new', element: phase2('조황·공지') },
      { path: '/import', element: phase2('엑셀 이관') },
      { path: '*', element: <div className="card"><EmptyState reason="페이지를 찾을 수 없어요" /></div> },
    ],
  },
]);

export function AppRouter() {
  return <RouterProvider router={router} />;
}
