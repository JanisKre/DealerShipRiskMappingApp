import { lazy, Suspense, useEffect } from "react";
import { HashRouter, Navigate, Route, Routes } from "react-router-dom";
import { useTranslation } from "react-i18next";
import i18n from "@renderer/i18n";
import { AppShell } from "@renderer/components/layout/AppShell";
import { WorkspacePage } from "@renderer/components/workspace/WorkspacePage";
import { UpdateNotifier } from "@renderer/components/settings/UpdateNotifier";
import { Toaster } from "@renderer/components/ui/sonner";

// The workspace (map) is the start page and stays in the main chunk; the
// other pages load on first visit, which keeps the startup script small.
const DashboardPage = lazy(() =>
  import("@renderer/components/dashboard/DashboardPage").then((m) => ({
    default: m.DashboardPage,
  })),
);
const ParametersPage = lazy(() =>
  import("@renderer/components/parameters/ParametersPage").then((m) => ({
    default: m.ParametersPage,
  })),
);
const SettingsPage = lazy(() =>
  import("@renderer/components/settings/SettingsPage").then((m) => ({
    default: m.SettingsPage,
  })),
);

/** A page chunk is a local file: it is there within a frame or two. */
function page(element: React.JSX.Element): React.JSX.Element {
  return <Suspense fallback={null}>{element}</Suspense>;
}

export function App(): React.JSX.Element {
  const { t } = useTranslation();
  // Apply the language from persisted settings at startup.
  useEffect(() => {
    window.api
      .getSettings()
      .then((s) => {
        if (s.language && s.language !== i18n.language)
          void i18n.changeLanguage(s.language);
      })
      .catch(() => {
        // Settings not loadable → keep default (de)
      });
  }, []);

  return (
    <HashRouter>
      <Routes>
        <Route element={<AppShell />}>
          {/* Index → Workspace (Addresses | Map | Chat) */}
          <Route index element={<WorkspacePage />} />
          {/* Catch legacy navigate("/map") calls → back to the workspace */}
          <Route path="map" element={<Navigate to="/" replace />} />
          <Route path="chat" element={<Navigate to="/" replace />} />
          <Route path="dashboard" element={page(<DashboardPage />)} />
          <Route path="parameters" element={page(<ParametersPage />)} />
          <Route path="settings" element={page(<SettingsPage />)} />
        </Route>
      </Routes>
      <UpdateNotifier />
      {/* Bottom left: at the bottom right the toasts covered the chat
          composer, at the top right the toolbar buttons, at the top centre
          the Locations header and dialog headers (SHL-06, MAP-22,
          DASH-19). Primary actions sit on the right everywhere (dialog
          footers, toolbars, composer), so the bottom left hides the least. */}
      <Toaster
        position="bottom-left"
        offset={{ bottom: 16, left: 16 }}
        closeLabel={t("common.close")}
      />
    </HashRouter>
  );
}
