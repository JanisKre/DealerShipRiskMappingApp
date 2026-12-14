import { useTranslation } from "react-i18next";
import { EDITOR_SHORT_NAME_MAX_LENGTH } from "@shared/constants";
import { Input } from "@renderer/components/ui/input";
import { markAutosaved } from "@renderer/lib/autosave";
import {
  saveEditorShortName,
  useEditorShortName,
} from "@renderer/lib/editorShortName";
import { notify } from "@renderer/lib/notify";
import { SettingRow } from "./SettingRow";

/**
 * The underwriter's short name ("Kürzel"). The same stored setting as the
 * field in the review section: it stamps review decisions and the change
 * history, and travels into exports only with the notes and history option.
 */
export function EditorShortNameRow(): React.JSX.Element {
  const { t } = useTranslation();
  const editor = useEditorShortName();
  return (
    <SettingRow
      label={t("settings.general.editor")}
      hint={t("settings.general.editorHint")}
      htmlFor="settings-editor-short-name"
    >
      <Input
        id="settings-editor-short-name"
        key={editor ?? ""}
        className="w-32"
        defaultValue={editor ?? ""}
        maxLength={EDITOR_SHORT_NAME_MAX_LENGTH}
        placeholder={t("workflow.review.editorPlaceholder")}
        onBlur={(e) => {
          if (e.target.value.trim() === (editor ?? "")) return;
          saveEditorShortName(e.target.value)
            .then(markAutosaved)
            .catch((error: unknown) =>
              notify.failed(error, t("common.saveFailed")),
            );
        }}
      />
    </SettingRow>
  );
}
