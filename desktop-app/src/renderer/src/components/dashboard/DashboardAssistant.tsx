import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { ChatView } from "@renderer/components/chat/ChatView";
import { useLlmReady } from "@renderer/lib/useLlmReady";
import { useAppStore } from "@renderer/store/appStore";
import { parseDashboardCommand } from "./dashboardTiles";

/**
 * The dashboard's side panel: the same {@link ChatView} as on the map, plus
 * the dashboard's tile commands ("Standorttabelle anzeigen") and their
 * example prompts. Locations open in the dashboard's detail dialog. It
 * has no close button of its own: the app header's assistant toggle opens
 * and closes it, as on the map.
 */
export function DashboardAssistant({
  onDashboardCommand,
  onOpenLocation,
  draft,
}: Readonly<{
  /** Tile commands of the standard dashboard; absent on an AI dashboard. */
  onDashboardCommand?: (prompt: string) => string | null;
  onOpenLocation: (id: string) => void;
  /** Sentence start offered in the composer ("new dashboard"). */
  draft?: { text: string; key: number };
}>): React.JSX.Element {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const llmReady = useLlmReady();
  return (
    <ChatView
      dashboardPage
      draft={draft}
      onCommand={onDashboardCommand}
      isCommand={(prompt) =>
        onDashboardCommand != null && parseDashboardCommand(prompt) !== null
      }
      onOpenLocation={onOpenLocation}
      onShowLocation={(id) => {
        useAppStore.getState().select(id);
        void navigate("/");
      }}
      // These need the AI: without a provider they are not offered under
      // "these commands also work without AI".
      extraPrompts={
        llmReady === false
          ? []
          : onDashboardCommand
            ? [
                t("chat.prompts.buildDashboard"),
                t("dashboard.examplePromptTable"),
              ]
            : [t("chat.prompts.editDashboard")]
      }
    />
  );
}
