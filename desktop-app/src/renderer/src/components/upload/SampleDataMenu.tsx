import { useTranslation } from "react-i18next";
import { notify } from "@renderer/lib/notify";
import {
  SAMPLE_SIZES,
  loadSampleDataset,
  type SampleSize,
} from "@renderer/lib/sampleDatasets";
import { Button } from "@renderer/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@renderer/components/ui/dropdown-menu";

/**
 * "No portfolio at hand? Sample data": a menu of the bundled sample
 * portfolios, imported through the same path as a picked file. Used by the
 * empty states of the Locations panel and the Dashboard.
 */
export function SampleDataMenu({
  onUploadFile,
}: Readonly<{
  onUploadFile: (file: File) => void | Promise<void>;
}>): React.JSX.Element {
  const { t } = useTranslation();

  async function importSample(size: SampleSize): Promise<void> {
    let file: File;
    try {
      file = await loadSampleDataset(size);
    } catch (error) {
      notify.error(t("map.locationsPanel.sampleDataFailed"), { cause: error });
      return;
    }
    await onUploadFile(file);
  }

  // `inline` takes the size of its surroundings: set them to the empty
  // state's description size, so the link does not outweigh the buttons.
  return (
    <DropdownMenu>
      <div className="w-full text-sm">
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="link"
            size="inline"
            className="w-full whitespace-normal"
          >
            {t("map.locationsPanel.sampleData")}
          </Button>
        </DropdownMenuTrigger>
      </div>
      <DropdownMenuContent align="center">
        <DropdownMenuLabel className="text-xs font-medium text-muted-foreground">
          {t("map.locationsPanel.sampleDataSource")}
        </DropdownMenuLabel>
        {SAMPLE_SIZES.map((size) => (
          <DropdownMenuItem key={size} onSelect={() => void importSample(size)}>
            {t("map.locationsPanel.sampleDataSize", { count: size })}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
