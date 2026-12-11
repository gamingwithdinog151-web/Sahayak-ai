import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import AppShell from './components/AppShell.jsx';
import { AppProvider, useApp } from './context/AppContext.jsx';
import DashboardPage from './pages/DashboardPage.jsx';
import LandingPage from './pages/LandingPage.jsx';
import LoginPage from './pages/LoginPage.jsx';
import OnboardingView from './pages/OnboardingView.jsx';
import OrdersPage from './pages/OrdersPage.jsx';
import ProductsPage from './pages/ProductsPage.jsx';
import ReportsPage from './pages/ReportsPage.jsx';
import ScannerPage from './pages/ScannerPage.jsx';
import SettingsPage from './pages/SettingsPage.jsx';

function ProtectedWorkspace({ children }) {
  const { user, loading, shops } = useApp();
  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#09090b] text-sm text-[#99959f]">
        Loading Sahayak AI…
      </div>
    );
  }
  if (!user) return <Navigate to="/login" replace />;
  return <AppShell>{shops.length === 0 ? <OnboardingView /> : children}</AppShell>;
}

export default function App() {
  return (
    <BrowserRouter>
      <AppProvider>
        <Routes>
          <Route path="/" element={<LandingPage />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/app" element={<ProtectedWorkspace><DashboardPage /></ProtectedWorkspace>} />
          <Route path="/app/scan" element={<ProtectedWorkspace><ScannerPage /></ProtectedWorkspace>} />
          <Route path="/app/products" element={<ProtectedWorkspace><ProductsPage /></ProtectedWorkspace>} />
          <Route path="/app/reports" element={<ProtectedWorkspace><ReportsPage /></ProtectedWorkspace>} />
          <Route path="/app/orders" element={<ProtectedWorkspace><OrdersPage /></ProtectedWorkspace>} />
          <Route path="/app/settings" element={<ProtectedWorkspace><SettingsPage /></ProtectedWorkspace>} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </AppProvider>
    </BrowserRouter>
  );
}
