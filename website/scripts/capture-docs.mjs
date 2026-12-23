// Takes the real app screenshots of the docs pages, one per language, and
// writes them with the positions of their numbered markers to
// src/assets/docs (<shot>-<lang>.webp, marks.json; read by docs-figure.tsx).
//
// The script attaches to a running, built app over the DevTools protocol:
//
// 1. Build the app (desktop-app/: npm run build) and start it on a demo
//    profile, never on your own, with Esri imagery blocked (its terms do not
//    cover publishing it). In desktop-app/:
//
//      DRM_E2E_USER_DATA=/path/to/demo-profile npx electron out/main/index.cjs \
//        --remote-debugging-port=9481 \
//        --host-resolver-rules="MAP *.arcgisonline.com ~NOTFOUND, MAP *.arcgis.com ~NOTFOUND"
//
//    The portfolios are in datasets/docs-screenshots/ (see the README there).
//    The profile needs the vehicle model and three analysed portfolios, with
//    neutral site names: the main one (DRM_DOCS_PORTFOLIO, default
//    "musterportfolio_24") with the sites named in SITES below, and one of
//    neighbouring sites (DRM_DOCS_CLUSTER, default "Portfolio München"), and
//    a small one (DRM_DOCS_ADDED, default "Portfolio Neuzugänge") with two
//    sites next to each other, "Autohaus Haar B" and the new business
//    "Autohaus Vaterstetten E" within 10 km, and a row whose address does
//    not exist, imported without coordinates. The address check needs the
//    network.
// 2. In website/:
//
//      node scripts/capture-docs.mjs                        all shots, en de fr
//      node scripts/capture-docs.mjs map-legend site-summary    only these
//      DRM_DOCS_LANGS=de node scripts/capture-docs.mjs map-legend
//
// Environment: DRM_CDP_PORT (default 9481), DRM_DOCS_LANGS (default en,de,fr),
// DRM_DOCS_OUT (default src/assets/docs), DRM_DOCS_DEBUG (folder for a picture
// of the window when a shot fails).
//
// Elements are found by the app's own texts (its translations) or by their
// role, so one definition serves every language. The script leaves
// the portfolios as they were (the one boundary it moves is undone at once);
// it changes the app's language and its remembered map view and puts both
// back at the end. It stops when a map shot credits Esri.
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const APP = path.join(HERE, "../../desktop-app");
// Playwright and sharp are dependencies of the desktop app, not of the site.
const appRequire = createRequire(path.join(APP, "package.json"));
const { chromium } = appRequire("@playwright/test");
const sharp = appRequire("sharp");

const PORT = process.env.DRM_CDP_PORT || "9481";
const OUT = process.env.DRM_DOCS_OUT || path.join(HERE, "../src/assets/docs");
const LANGS = (process.env.DRM_DOCS_LANGS || "en,de,fr").split(",");
const PORTFOLIO = process.env.DRM_DOCS_PORTFOLIO || "musterportfolio_24";
const CLUSTER = process.env.DRM_DOCS_CLUSTER || "Portfolio München";
const ADDED = process.env.DRM_DOCS_ADDED || "Portfolio Neuzugänge";
const SITES = {
  /** Clear outline and count, zone 4. */
  lot: "Autohaus Friedrichshafen",
  /** Has a limit and a deductible that both cut the loss. */
  contract: "Autohaus Weinheim",
  /** In the portfolio of additions: has neighbours within the radius. */
  neighbour: "Autohaus Haar B",
  /** In the portfolio of neighbouring sites. */
  relocate: "Autohaus Höhenkirchen-Siegertsbrunn A",
};

const MAX_WIDTH = 1600;
const WINDOW = { width: 1280, height: 800 };
/** Width of the text column a figure is shown in, and a marker's radius there. */
const COLUMN = 768;
const MARK_RADIUS = 12;

const DEFAULT_LAYERS = {
  satellite: true,
  boundaries: true,
  detections: true,
  nearbyInsured: false,
  accumulationClusters: false,
  hailZones: false,
  parcels: false,
  buildings: false,
  usedArea: false,
};
const BOXES = {
  shape: "box",
  color: "blue",
  dotSize: "small",
  boxFill: false,
  onlySelected: false,
};
/** basemap.de: open data, and Germany only, so it fits every overview. */
const STREET_MAP = "official";

// ---------------------------------------------------------------- shots

const DETAIL = "dashboard.detailDialog";
const LAYERS = "map.layerPanel";

/** A tall window shows a dialog or page without scrolling. */
const TALL = { height: 1800 };

/** A file with the usual gaps, to show what the import preview points out. */
function sampleFile(lang) {
  const headers = {
    en: "Name;Street;House number;Postcode;City;Sum insured;Vehicle value;Number of vehicles;Indemnity limit;Deductible;Business type;Hail protection",
    de: "Name;Straße;Hausnummer;PLZ;Ort;Versicherungssumme;Fahrzeugwert;Anzahl Fahrzeuge;Höchstentschädigung;Selbstbehalt;Geschäftsart;Hagelschutz",
    fr: "Nom;Rue;Numéro de rue;Code postal;Ville;Somme assurée;Valeur par véhicule;Nombre de véhicules;Plafond;Franchise;Type d'affaire;Protection grêle",
  }[lang];
  const [existing, fresh, percent, net] = {
    en: ["existing", "new", "10 %, min. 2,500 €", "partly"],
    de: ["Bestand", "Neu", "10 %, min. 2.500 €", "teilweise"],
    fr: ["existant", "nouveau", "10 %, min. 2 500 €", "partielle"],
  }[lang];
  const rows = [
    `Autohaus Günzburg;Robert-Koch-Straße;4;89312;Günzburg;3456000;32000;108;1000000;2500;${existing};${net}`,
    `Autohaus Simmerath;Schmiedstraße;6;52152;Simmerath;2688000;28000;96;500000;${percent};${existing};`,
    `Autohaus Trier;Herzogenbuscher Straße;91;;Trier;2088000;24000;87;;1000;${fresh};`,
    `Autohaus Hanau;Hanauer Vorstadt;8;63450;Hanau;5472000;32000;171;2000000;2500;${fresh};`,
    `Autohaus Hanau;Hanauer Vorstadt;8;63450;Hanau;5472000;32000;171;2000000;2500;${fresh};`,
  ];
  const name = { en: "sample", de: "beispiel", fr: "exemple" }[lang];
  return {
    name: `${name}.csv`,
    mimeType: "text/csv",
    buffer: Buffer.from([`\uFEFF${headers}`, ...rows].join("\n")),
  };
}

/** Opens the import dialog with a file; nothing is imported. */
async function openImport(app, file = sampleFile(app.lang)) {
  await app.switcher.click();
  await app.settle();
  await app.text("shell.portfolioSwitcher.newPortfolio").click();
  await app.settle(1000);
  await app.choose(app.button("ui.importPortfolio"), file);
}

/** Addresses the check finds, finds only in part, and does not find. */
function addressFile() {
  return {
    name: "2027.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(
      [
        "\uFEFFName;Straße;Hausnummer;PLZ;Ort;Versicherungssumme",
        "Autohaus Günzburg;Schlossplatz;1;89312;Günzburg;3456000",
        "Autohaus Simmerath;Schmiedstraße;600;52152;Simmerath;2688000",
        "Autohaus Weinheim;Hauptstraße;47;69471;Weinheim;5040000",
        "Autohaus Musterstadt;Unbekannter Weg;99;99999;Musterstadt;1200000",
      ].join("\n"),
    ),
  };
}

/** Next year's file: two sites with new terms, one unchanged, one new. */
function renewalFile() {
  return {
    name: "2027.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(
      [
        "\uFEFFName;Straße;Hausnummer;PLZ;Ort;Versicherungssumme;Höchstentschädigung;Selbstbehalt",
        "Autohaus Petershagen;Dingbreite;5;32469;Petershagen;3237600;500000;5000",
        "Autohaus Weinheim;Lorscher Straße;7;69469;Weinheim;6048000;2000000;2500",
        "Autohaus Günzburg;Robert-Koch-Straße;4;89312;Günzburg;3456000;1000000;2500",
        "Autohaus Dorsten;Hervester Straße;130;46286;Dorsten;4416000;500000;2500",
      ].join("\n"),
    ),
  };
}

/** Part of a map card with this title: legend, layers, hail event. */
const legendCard = (app) => app.card("map.legend.title");
const layerCard = (app) => app.card(`${LAYERS}.title`);
const map = (app) => app.css(".leaflet-container");

const siteTab = (tab, name = SITES.lot) => ({
  route: "/dashboard",
  window: TALL,
  setup: (app) => app.openSite(name, `${DETAIL}.${tab}`),
});

/**
 * One entry per figure:
 * - portfolio, route, window, layers, basemap: the state the app starts in
 * - list: false folds the location list; notice: true keeps the review
 *   notice on the map
 * - setup(app): the clicks that lead to the picture
 * - cleanup(app): takes back what setup changed in the portfolio
 * - crop(app): a locator, or a list of locators whose common box is taken;
 *   `pad` adds room around it (a number, or {top, right, bottom, left})
 * - marks(app): [locator, side] per marker, in the order of the legend;
 *   side is where the marker sits on the element (see markPoint)
 * - quality: WebP quality, lower for large aerial or map pictures
 * - map: true checks the visible map credit and keeps it readable
 */
const SHOTS = {
  "window-overview": {
    map: true,
    basemap: STREET_MAP,
    notice: true,
    setup: (app) => app.tiles(),
    marks: (app) => [
      [app.css('[data-sidebar="menu"]'), "inside-right+0,64"],
      [app.switcher, "below+12,-9"],
      [app.row("Autohaus Berlin 2"), "top-right"],
      [map(app), "center+230,60"],
      [app.alert("review.openPoints"), "bottom-right"],
      [layerCard(app), "top-left"],
      [legendCard(app), "top-right"],
      [app.css("header kbd"), "left+-26,0"],
    ],
  },

  "import-columns": {
    route: "/dashboard",
    window: TALL,
    setup: async (app) => {
      await openImport(app);
      await app.text("portfolioImport.assign.title").click();
      await app.settle();
    },
    crop: (app) => [
      app.dialog.getByRole("heading").first(),
      app.text("portfolioImport.detectedColumns", app.dialog).locator(".."),
      app.text("portfolioImport.assign.applyHint", app.dialog),
    ],
    pad: { top: 24, right: 24, bottom: 18, left: 24 },
    marks: (app) => [
      [app.text("portfolioImport.summary", app.dialog), "text-right"],
      [app.text("portfolioImport.detectedColumns", app.dialog), "text-right"],
      [app.text("portfolioImport.assign.title", app.dialog), "text-right"],
      [app.dialog.getByRole("combobox").first(), "left"],
    ],
  },

  "import-preview": {
    route: "/dashboard",
    window: TALL,
    setup: openImport,
    crop: (app) => [
      app.text("importPreview.selected", app.dialog).locator(".."),
      app.dialog.getByRole("table").locator(".."),
    ],
    pad: { top: 20, right: 28, bottom: 12, left: 28 },
    marks: (app) => [
      [app.text("importPreview.selected", app.dialog), "text-right"],
      [app.button("importPreview.onlyFlagged", app.dialog), "left"],
      [app.button("importPreview.checkAddresses", app.dialog), "top-right"],
      [app.text("importPreview.skippedRows", app.dialog), "text-right"],
      [
        app.text("portfolioImport.issue.deductibleText", app.dialog),
        "text-left",
      ],
      [app.text("importPreview.willGeocode", app.dialog), "text-right"],
    ],
  },

  "address-check": {
    route: "/dashboard",
    window: TALL,
    setup: async (app) => {
      await openImport(app, addressFile());
      await app.button("importPreview.checkAddresses", app.dialog).click();
      await app
        .part("importPreview.notFound", app.dialog)
        .waitFor({ timeout: 60_000 });
      await app
        .part("importPreview.checking", app.dialog)
        .waitFor({ state: "detached", timeout: 60_000 });
      await app.settle();
    },
    crop: (app) => [
      app.text("importPreview.selected", app.dialog).locator(".."),
      app.dialog.getByRole("table").locator(".."),
    ],
    pad: { top: 20, right: 28, bottom: 12, left: 28 },
    marks: (app) => {
      const row = (name) =>
        app.dialog.getByRole("row").filter({ hasText: name }).last();
      return ["Günzburg", "Simmerath", "Weinheim", "Musterstadt"].map(
        (town) => [row(`Autohaus ${town}`).locator("td").nth(1), "center"],
      );
    },
  },

  "import-unlocated": {
    map: true,
    portfolio: ADDED,
    basemap: STREET_MAP,
    window: { width: 1000, height: 480 },
    notice: true,
    setup: (app) => app.tiles(),
    crop: (app) => [app.css('[data-testid="unlocated-row"]'), map(app)],
    marks: (app) => {
      const row = app.css('[data-testid="unlocated-row"]');
      return [
        [app.text("map.locationsPanel.unlocatedTitle"), "text-right"],
        [
          app.part("map.locationsPanel.unlocatedFailed", row),
          "text-below+64,-10",
        ],
        [app.button("map.locationsPanel.unlocatedLocate"), "below"],
        [app.button("map.locationsPanel.unlocatedDiscard"), "below"],
      ];
    },
  },

  "renewal-preview": {
    window: TALL,
    setup: async (app) => {
      await app.css("header kbd").click();
      await app.dialog.waitFor();
      await app.choose(
        app.dialog.getByRole("option", {
          name: app.t("command.importPortfolio"),
        }),
        renewalFile(),
      );
      await app.page.locator("#portfolio-import-target-renew").click();
      await app.settle(800);
    },
    crop: (app) => [
      app.text("importPreview.selected", app.dialog).locator(".."),
      app.dialog.getByText("Autohaus Simmerath"),
      app.dialog.getByRole("table").locator(".."),
    ],
    pad: { top: 20, right: 28, bottom: 20, left: 28 },
    marks: (app) => {
      const row = (name) =>
        app.dialog.getByRole("row").filter({ hasText: name }).last();
      return [
        [row("Autohaus Weinheim").locator("td").nth(1), "center"],
        [row("Autohaus Günzburg").locator("td").nth(1), "center"],
        [row("Autohaus Dorsten").locator("td").nth(1), "center"],
        [app.text("workflow.renewal.missingTitle", app.dialog), "text-right"],
      ];
    },
  },

  "location-list": {
    window: { height: 1000 },
    crop: (app) => [
      app.row("Autohaus Radevormwald"),
      app.row("Autohaus Oberhaching"),
    ],
    pad: { left: 28 },
    marks: (app) => {
      const row = app.row("Autohaus Oberhaching");
      return [
        [row.getByText("Autohaus Oberhaching"), "text-right"],
        [row.getByText(app.t("dashboard.zoneShort")).last(), "left"],
        [
          row.getByText(app.t("map.locationsPanel.ealValue")).last(),
          "text-right",
        ],
        [row.getByText("Muster-Gruppe Nord"), "text-right"],
        [row.getByText(app.t("map.locationsPanel.insuredChip")), "text-right"],
        [row.getByRole("button").last().locator("svg"), "below"],
      ];
    },
  },

  "map-markers": {
    map: true,
    quality: 70,
    portfolio: ADDED,
    basemap: STREET_MAP,
    window: { width: 1000, height: 640 },
    setup: async (app) => {
      await app
        .alert("map.page.analysisErrors")
        .getByRole("button")
        .last()
        .click();
      await app.row(SITES.neighbour).getByRole("button").first().click();
      await app.settle(1500);
      for (let i = 0; i < 4; i++) {
        await app.button("map.page.zoomOut").click();
        await app.settle(700);
      }
      await app.tiles();
    },
    crop: (app) => [app.row(SITES.neighbour), map(app)],
    marks: (app) => [
      [app.page.getByTitle(SITES.neighbour), "left"],
      [app.page.getByTitle("Autohaus Vaterstetten E"), "right+6,0"],
      [app.pin(/^2$/), "left"],
      [app.text("map.locationsPanel.neighborSummary.other"), "text-right"],
      [app.text("map.locationsPanel.inRadiusDistanceChip"), "text-right+4,0"],
    ],
  },

  "map-legend": {
    map: true,
    window: { height: 1000 },
    setup: async (app) => {
      await app.zoomTo(SITES.lot, 3);
      await legendCard(app).getByRole("button").first().click();
      await app.settle();
    },
    crop: legendCard,
    marks: (app) => {
      const card = legendCard(app);
      return [
        [app.text("map.legend.risk", card), "text-right"],
        [app.text("map.legend.business", card), "text-right"],
        [app.text("map.legend.boundarySource", card), "text-right"],
        [app.text("common.vehicles", card), "text-right"],
        [app.text("map.legend.imageryTitle", card), "text-right"],
      ];
    },
  },

  "map-layers": {
    map: true,
    window: { height: 1300 },
    setup: async (app) => {
      await app.zoomTo(SITES.lot, 3);
      await layerCard(app).getByRole("button").first().click();
      await app.settle();
    },
    crop: layerCard,
    marks: (app) => {
      const card = layerCard(app);
      return [
        [app.text(`${LAYERS}.basemapSectionTitle`, card), "text-right"],
        [app.text(`${LAYERS}.overlayGroupAnalysis`, card), "text-right"],
        [app.text(`${LAYERS}.overlayGroupRisk`, card), "text-right"],
        [app.text(`${LAYERS}.overlayGroupOfficial`, card), "text-right"],
        [app.text(`${LAYERS}.editSectionTitle`, card), "text-right"],
        [app.text("hailReplay.title", card), "text-right"],
        [app.button(`${LAYERS}.saveMapTitle`, card), "text-right+-3,0"],
      ];
    },
  },

  "lot-outline-vehicles": {
    quality: 62,
    map: true,
    window: { height: 760 },
    setup: async (app) => {
      await app.zoomTo(SITES.lot, 4);
      await app.button("shell.toggleLocationsDock").click();
      await app.tiles();
      await app.pan(130, 124);
    },
    crop: map,
    marks: (app) => [
      [map(app), "center+275,-105"],
      [map(app), "center+-85,-186"],
      [app.css(".leaflet-marker-pane .leaflet-marker-icon"), "right"],
      [app.css(".leaflet-control-attribution"), "inside-top-left+-20,-24"],
    ],
  },

  "boundary-confidence": {
    ...siteTab("tabSite", SITES.contract),
    crop: (app) => [
      app.text(`${DETAIL}.boundaryTitle`, app.dialog),
      app.css(".leaflet-container", app.dialog),
      app.button(`${DETAIL}.boundaryAdopt`, app.dialog).locator("../.."),
    ],
    pad: { top: 20, right: 28, bottom: 18, left: 36 },
    marks: (app) => {
      const d = app.dialog;
      return [
        [app.text(`${DETAIL}.boundaryTitle`, d), "text-left"],
        [app.css(".leaflet-container", d), "inside-top-left"],
        [app.button(`${DETAIL}.boundaryConfidenceLabel`, d), "right"],
        [app.button(`${DETAIL}.boundaryEditOnMap`, d), "right"],
        [app.text(`${DETAIL}.boundaryAlternativesCount`, d), "text-right"],
        [app.button(`${DETAIL}.boundaryAdopt`, d), "right+-2,0"],
      ];
    },
  },

  "boundary-editor": {
    map: true,
    quality: 57,
    route: "/dashboard",
    window: { width: 1100, height: 900 },
    setup: async (app) => {
      await app.openSite(SITES.lot, `${DETAIL}.tabSite`);
      await app.button(`${DETAIL}.boundaryEditOnMap`, app.dialog).click();
      await app.tiles();
      await app.button("shell.toggleLocationsDock").click();
      await app.button("map.page.zoomIn").click();
      await app.tiles();
      await app.pan(420, 250);
      // One corner moved: only then the card to save or undo appears.
      const { x, y } = await app.eastCorner();
      await app.page.mouse.move(x, y);
      await app.page.mouse.down();
      await app.page.mouse.move(x + 45, y - 10, { steps: 6 });
      await app.page.mouse.up();
      await app.button("map.page.undoBoundaryEdit").waitFor();
      await app.settle(1500);
    },
    // The changed outline is stored at once: take it back.
    cleanup: async (app) => {
      const undo = app.button("map.page.undoBoundaryEdit");
      if (await undo.isVisible()) {
        await undo.click();
        await undo.waitFor({ state: "detached" });
      }
      await app.settle(1000);
    },
    crop: map,
    marks: async (app) => {
      const { x, y } = await app.eastCorner();
      const origin = await map(app).boundingBox();
      return [
        [
          app.page.getByLabel(app.t("map.boundaryTools.toolLabel")).first(),
          "left",
        ],
        [
          map(app),
          `top-left+${Math.round(x - origin.x) + 22},${Math.round(y - origin.y)}`,
        ],
        [app.button("map.page.saveBoundaryEdit"), "left"],
        [app.button("map.page.undoBoundaryEdit"), "below+0,-2"],
        [app.button("map.page.revertBoundaryDefault"), "right+-4,0"],
        [app.button("map.page.editingDone"), "right"],
      ];
    },
  },

  "count-correction": {
    ...siteTab("tabSite", SITES.contract),
    setup: async (app) => {
      await app.openSite(SITES.contract, `${DETAIL}.tabSite`);
      await app.button(`${DETAIL}.vehiclesAdjust`, app.dialog).click();
      await app.dialog.getByRole("spinbutton").fill("284");
      await app.settle();
    },
    crop: (app) => [
      app.text(`${DETAIL}.machineVehicleCount`, app.dialog).locator("../.."),
      app.css("form", app.dialog),
    ],
    pad: { top: 14, right: 28, bottom: 14, left: 36 },
    marks: (app) => {
      const d = app.dialog;
      return [
        [app.text(`${DETAIL}.machineVehicleCount`, d), "text-right"],
        [app.text(`${DETAIL}.manualVehicleCount`, d), "text-right"],
        [app.button(`${DETAIL}.vehicleCountSave`, d), "above+0,2"],
        [app.button(`${DETAIL}.websiteCancel`, d), "above+0,2"],
      ];
    },
  },

  "relocate-site": {
    ...siteTab("tabOverview", SITES.relocate),
    portfolio: CLUSTER,
    setup: async (app) => {
      await app.openSite(SITES.relocate, `${DETAIL}.tabOverview`);
      await app.page
        .getByRole("button", { name: app.t(`${DETAIL}.moreActions`) })
        .last()
        .click();
      await app.page
        .getByRole("menuitem", { name: app.t(`${DETAIL}.relocate.menu`) })
        .click();
      // Coordinates need no search service: the picture stays the same.
      await app.page
        .getByRole("combobox", { name: app.t(`${DETAIL}.relocate.search`) })
        .fill("48.02010, 11.70600");
      await app.page.getByRole("option").first().click();
      await app.settle();
    },
    crop: (app) => [app.page.getByRole("dialog").last()],
    pad: { top: 0, right: 0, bottom: 0, left: 0 },
    marks: (app) => {
      const d = app.page.getByRole("dialog").last();
      return [
        [app.text(`${DETAIL}.relocate.position`, d), "text-right"],
        [app.text(`${DETAIL}.relocate.address`, d), "text-right"],
        [app.alert(`${DETAIL}.relocate.otherLotTitle`, d), "top-right"],
        [app.button(`${DETAIL}.relocate.apply`, d), "above+0,2"],
      ];
    },
  },

  "vehicle-count": {
    ...siteTab("tabSite", SITES.contract),
    crop: (app) => [
      app.button(`${DETAIL}.vehiclesAdjust`, app.dialog).locator("../.."),
      app.text(`${DETAIL}.imageryCountedOn`, app.dialog).locator(".."),
    ],
    pad: { top: 12, right: 28, bottom: 14, left: 36 },
    marks: (app) => {
      const d = app.dialog;
      return [
        [app.text(`${DETAIL}.machineVehicleCount`, d), "text-right"],
        [app.text(`${DETAIL}.imageryCountedOn`, d), "text-left"],
        [app.button(`${DETAIL}.vehiclesAdjust`, d), "left"],
      ];
    },
  },

  "site-summary": {
    ...siteTab("tabOverview", SITES.contract),
    crop: (app) => [
      app.dialog.getByRole("heading").first(),
      app.dialog.getByRole("tablist"),
    ],
    pad: { top: 28, right: 14, bottom: 8, left: 36 },
    marks: (app) => {
      const d = app.dialog;
      return [
        [d.getByRole("heading").first(), "left"],
        [app.button("ui.confirmBoundary", d), "left"],
        [app.button(`${DETAIL}.report`, d), "below+0,-2"],
        [app.text(`${DETAIL}.kpiHailEal`, d).locator(".."), "top-left"],
        [app.alert("underwriting.limit.breachTitle", d), "bottom-right"],
        [d.getByRole("tablist"), "left"],
      ];
    },
  },

  "eal-breakdown": {
    ...siteTab("tabOverview", SITES.contract),
    setup: async (app) => {
      await app.openSite(SITES.contract, `${DETAIL}.tabOverview`);
      await app
        .button("dashboard.hailEalDetail.inputsToggle", app.dialog)
        .click();
      await app.settle();
    },
    crop: (app) => [
      app.text("dashboard.hailEalDetail.title", app.dialog).locator(".."),
    ],
    pad: { top: 8, right: 28, bottom: 20, left: 32 },
    marks: (app) => {
      const d = app.dialog;
      return [
        [app.text("dashboard.hailEalDetail.formula", d), "text-left"],
        [
          app
            .text("dashboard.hailEalDetail.net.scenario", d)
            .locator("xpath=preceding-sibling::*[1]"),
          "text-left",
        ],
        [app.text("dashboard.hailEalDetail.net.scenario", d), "text-right+4,5"],
        [app.text("dashboard.hailEalDetail.inputsToggle", d), "text-right"],
      ];
    },
  },

  "contract-net": {
    ...siteTab("tabContract", SITES.contract),
    crop: (app) => [
      app.text(`${DETAIL}.businessTypeLabel`, app.dialog),
      app.dialog.getByText(app.t(`${DETAIL}.businessExisting`)).last(),
      app.text(`${DETAIL}.countedVsDeclared.note`, app.dialog).locator(".."),
    ],
    pad: { top: 14, right: 28, bottom: 8, left: 36 },
    marks: (app) => {
      const d = app.dialog;
      return [
        [app.text(`${DETAIL}.businessTypeLabel`, d), "text-right"],
        [app.text(`${DETAIL}.declaredValueLabel`, d), "text-right"],
        [app.text(`${DETAIL}.vehicleValueLabel`, d), "text-right"],
        [app.text(`${DETAIL}.productLimitLabel`, d), "text-right"],
        [app.text(`${DETAIL}.deductibleLabel`, d), "text-right"],
        [app.text(`${DETAIL}.declaredVehiclesLabel`, d), "text-right"],
        [app.text(`${DETAIL}.countedVsDeclared.note`, d).locator(".."), "left"],
      ];
    },
  },

  "dashboard-tiles": {
    route: "/dashboard",
    crop: (app) => [
      app.alert("dashboard.completeness.provisional"),
      app.kpi("dashboard.locations"),
      app.kpi("dashboard.kpi.elevatedZones"),
    ],
    pad: 20,
    marks: (app) => [
      [app.alert("dashboard.completeness.provisional"), "top-left"],
      [app.kpi("common.vehicles"), "top-left"],
      [app.kpi("dashboard.totalExposure"), "top-left"],
      [app.kpi("dashboard.kpi.hailEalPerYear"), "top-left"],
      [app.kpi("dashboard.kpi.largestAccumulation"), "top-left"],
      [app.kpi("dashboard.kpi.elevatedZones"), "top-left"],
    ],
  },

  "review-queue": {
    route: "/dashboard",
    window: TALL,
    setup: async (app) => {
      await app.button("review.startCount").click();
      await app.dialog.waitFor();
      await app.settle();
      // The second site has a boundary to decide on.
      await app.button("review.skip", app.dialog).click();
      await app.settle(1500);
    },
    crop: (app) => [
      app.dialog.getByRole("heading").first(),
      app.button("review.skip", app.dialog).locator("../.."),
    ],
    pad: { top: 28, right: 14, bottom: 12, left: 28 },
    marks: (app) => {
      const d = app.dialog;
      const strip = app.button("review.skip", d).locator("../..");
      return [
        [app.text("review.progress", d), "text-above+0,4"],
        [app.text(`${DETAIL}.boundaryReviewLabel`, strip), "text-right"],
        [app.text("review.recommendation", d), "text-left"],
        [app.button("review.correctBoundary", d), "below+0,-10"],
        [app.button("review.confirmBoundaryAndNext", d), "below+0,-10"],
        [app.button("review.skip", d), "left"],
      ];
    },
  },

  "accumulation-map": {
    quality: 68,
    map: true,
    list: false,
    window: { width: 1000, height: 640 },
    portfolio: CLUSTER,
    basemap: STREET_MAP,
    layers: { accumulationClusters: true },
    setup: (app) => app.tiles(),
    crop: map,
    marks: (app) => [
      [app.css("path.leaflet-interactive"), "below+0,-16"],
      [app.pin("Z6"), "right"],
      [app.pin(/^2$/), "left"],
      [layerCard(app), "top-left"],
    ],
  },

  "accumulation-table": {
    route: "/dashboard",
    portfolio: CLUSTER,
    window: { width: 1400, height: 1800 },
    setup: async (app) => {
      await app.button("dashboard.accumulations.expand").click();
      await app.settle();
    },
    crop: (app) => {
      const card = app.card("dashboard.accumulations.title");
      return [
        app.text("dashboard.accumulations.title", card),
        card.getByRole("row").filter({ hasText: "Autohaus Oberhaching C" }),
      ];
    },
    pad: { top: 16, right: 8, left: 20 },
    marks: (app) => {
      const card = app.card("dashboard.accumulations.title");
      return [
        [app.text("dashboard.accumulations.title", card), "text-right+28,0"],
        [app.text("dashboard.accumulations.extent", card), "text-below+0,2"],
        [app.text("dashboard.accumulations.capacity", card), "text-above+0,2"],
        [app.text("dashboard.hailEal", card), "text-above+0,2"],
        [app.text("dashboard.accumulations.scenario", card), "text-above+0,2"],
        [card.getByText("Autohaus Haar B"), "text-left"],
      ];
    },
  },

  "hail-scenario": {
    quality: 55,
    map: true,
    list: false,
    portfolio: CLUSTER,
    basemap: STREET_MAP,
    window: { width: 1100, height: 900 },
    setup: async (app) => {
      await layerCard(app).getByRole("button").first().click();
      await app.settle();
      await app.button("hailReplay.title", layerCard(app)).click();
      await app.settle();
      await app.button("hailReplay.simWorst").click();
      await app.settle(1500);
      // The end of the track, with every site it reached.
      await app.timeline.press("End");
      await app.tiles();
    },
    crop: map,
    marks: (app) => [
      [app.css('[id="storm-path"]', layerCard(app)), "top-right"],
      [app.css('[id="storm-strength"]', layerCard(app)), "top-right"],
      [app.button("hailReplay.simWorst", layerCard(app)), "left"],
      [app.timeline, "right"],
      [app.text("hailReplay.figureReached"), "text-right+-12,28"],
      [map(app), "center+75,-173"],
    ],
  },

  "hail-zones": {
    map: true,
    list: false,
    basemap: STREET_MAP,
    layers: { hailZones: true },
    window: { width: 1100, height: 900 },
    setup: async (app) => {
      await app.settle(4000);
      await legendCard(app).getByRole("button").first().click();
      await app.tiles();
      await app.pan(110, 0);
    },
    crop: map,
    marks: (app) => [
      [app.pin("Z4").or(app.pin(/^4$/)).first(), "right"],
      [app.text("map.legend.risk", legendCard(app)), "text-right"],
    ],
  },

  "parameters-eal": {
    route: "/parameters",
    window: TALL,
    crop: (app) => app.card("parameters.groups.risk.title"),
    marks: (app) => {
      const card = app.card("parameters.groups.risk.title");
      return [
        [card.getByText(/^EAL = /), "text-right"],
        [app.text("parameters.hailEal.calibration.title", card), "text-right"],
        [app.part("parameters.hailEal.frequency", card), "text-right"],
        [app.part("parameters.hailEal.probability", card), "text-right"],
        [app.part("parameters.hailEal.severity", card), "text-right"],
      ];
    },
  },

  "settings-vehicle-detection": {
    route: "/settings?section=data",
    window: TALL,
    setup: async (app) => {
      await app.page
        .getByRole("tab", { name: app.t("settings.tabs.data") })
        .click();
      await app.button("settings.detectionModel.title").click();
      await app.settle();
    },
    crop: (app) => app.card("settings.detectionModel.title"),
    pad: 12,
    marks: (app) => {
      const card = app.card("settings.detectionModel.title");
      return [
        [
          app.text("settings.detectionModel.badgeInstalled", card),
          "text-left+-8,0",
        ],
        [app.button("settings.detectionModel.manage", card), "right"],
      ];
    },
  },

  "model-choice": {
    route: "/settings?section=data",
    window: TALL,
    setup: async (app) => {
      await app.page
        .getByRole("tab", { name: app.t("settings.tabs.data") })
        .click();
      await app.button("settings.detectionModel.title").click();
      await app.button("settings.detectionModel.manage").click();
      await app.dialog.waitFor();
      await app.settle(1500);
    },
    crop: (app) => app.dialog,
    marks: (app) => [
      [app.dialog.getByRole("radio").nth(0), "above+0,4"],
      [app.dialog.getByRole("radio").nth(1), "above+0,4"],
      [app.dialog.getByRole("button").first(), "right"],
    ],
  },

  "export-menu": {
    route: "/dashboard",
    setup: async (app) => {
      await app.button("common.export").click();
      await app.settle();
    },
    crop: (app) => [app.text("common.export"), app.css('[role="menu"]')],
    pad: { top: 14, right: 14, bottom: 14, left: 28 },
    marks: (app) => [
      [app.part("dashboard.exportPrecheck.marked"), "left+-22,0"],
      [app.text("workflow.export.includeNotes"), "left+2,0"],
      [app.text("ui.pdfReport"), "text-right"],
      [app.text("ui.excelReport"), "text-right"],
      [app.text("ui.csvReport"), "text-right"],
      [app.text("ui.readonlyView"), "text-right"],
      [app.text("ui.portfolioFile"), "text-right"],
    ],
  },

  "command-menu": {
    basemap: STREET_MAP,
    setup: async (app) => {
      await app.css("header kbd").click();
      await app.dialog.waitFor();
      await app.dialog
        .getByRole("combobox")
        .fill({ en: "hail", de: "hagel", fr: "grêle" }[app.lang]);
      await app.settle();
    },
    crop: (app) => app.dialog,
    marks: (app) => [
      [app.dialog.getByRole("combobox"), "inside-right"],
      [app.text("command.navigation", app.dialog), "text-right"],
      [app.text("command.layers", app.dialog), "text-right"],
    ],
  },
};

// ------------------------------------------------------------- app driver

class App {
  constructor(page, lang, locale) {
    this.page = page;
    this.lang = lang;
    this.locale = locale;
  }

  /** The app's own text: a string, or a pattern for placeholders and plurals. */
  t(key) {
    const lookup = (k) =>
      k.split(".").reduce((node, part) => node?.[part], this.locale);
    const texts = [key, `${key}_one`, `${key}_many`, `${key}_other`]
      .map(lookup)
      .filter((text) => typeof text === "string");
    if (texts.length === 0) throw new Error(`No text "${key}" in ${this.lang}`);
    if (texts.length === 1 && !texts[0].includes("{{")) return texts[0];
    const patterns = texts.map((text) =>
      text
        .split(/\{\{[^}]+\}\}/)
        .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
        .join(".+?"),
    );
    return new RegExp(patterns.join("|"));
  }

  text(key, scope = this.page) {
    const value = this.t(key);
    return scope
      .getByText(value, { exact: typeof value === "string" })
      .filter({ visible: true })
      .first();
  }

  /** The element that has this text among others. */
  part(key, scope = this.page) {
    return scope.getByText(this.t(key)).filter({ visible: true }).first();
  }

  button(key, scope = this.page) {
    return scope.getByRole("button", { name: this.t(key) }).first();
  }

  css(selector, scope = this.page) {
    return scope.locator(selector).filter({ visible: true }).first();
  }

  /** The portfolio switcher in the header. */
  get switcher() {
    return this.page.locator("header").getByRole("button", {
      name: this.portfolio,
    });
  }

  get dialog() {
    return this.page.locator('[role="dialog"]').last();
  }

  /** A card (dashboard tile, map card, settings card) by its title. */
  card(key) {
    return this.page
      .locator('[data-slot="card"]')
      .filter({ has: this.page.getByText(this.t(key), { exact: true }) })
      .last();
  }

  /** A dashboard key figure by its label. */
  kpi(key) {
    return this.page
      .locator('[data-slot="card"]')
      .filter({ has: this.page.getByText(this.t(key)) })
      .first();
  }

  /** A pin or group on the map by its label. */
  pin(label) {
    return this.page
      .locator(".leaflet-marker-icon")
      .filter({ hasText: label })
      .first();
  }

  /** The easternmost corner handle in view of the outline being edited. */
  async eastCorner() {
    const corners = await this.page
      .locator(".leaflet-marker-icon.marker-icon:not(.marker-icon-middle)")
      .evaluateAll((handles) =>
        handles
          .map((handle) => handle.getBoundingClientRect())
          .filter(
            (b) => b.x > 0 && b.x < innerWidth && b.y > 60 && b.y < innerHeight,
          )
          .map((b) => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 })),
      );
    return corners.sort((a, b) => b.x - a.x)[0];
  }

  /** The timeline of the hail event on the map. */
  get timeline() {
    const name = this.t("hailReplay.timeline");
    return this.page.getByRole("slider", { name }).first();
  }

  alert(key, scope = this.page) {
    return scope
      .locator('[data-slot="alert"]')
      .filter({ has: this.page.getByText(this.t(key)) })
      .first();
  }

  /** Clicks what opens the file dialog and gives it this file. */
  async choose(opener, file) {
    const [chooser] = await Promise.all([
      this.page.waitForEvent("filechooser"),
      opener.click(),
    ]);
    await chooser.setFiles(file);
    await this.text("portfolioImport.detectedColumns").waitFor();
    await this.settle(1000);
  }

  /** Drags the map by this many pixels. */
  async pan(dx, dy) {
    const box = await this.css(".leaflet-container").boundingBox();
    const x = box.x + box.width / 2 - 200;
    const y = box.y + box.height / 2 + 200;
    await this.page.mouse.move(x, y);
    await this.page.mouse.down();
    await this.page.mouse.move(x + dx, y + dy, { steps: 8 });
    // Held still: a release in motion would let the map glide on.
    await this.settle(400);
    await this.page.mouse.up();
    await this.tiles();
  }

  /** The app as after a start, with a known portfolio, map and window. */
  async start(shot) {
    const { page } = this;
    this.portfolio = shot.portfolio ?? PORTFOLIO;
    // Before the stored state is written: crossing the app's narrow width
    // makes the running app write its own.
    const { width, height } = { ...WINDOW, ...shot.window };
    await this.cdp.send("Emulation.setDeviceMetricsOverride", {
      width,
      height,
      deviceScaleFactor: 2,
      mobile: false,
    });
    await this.settle(300);
    await page.goto(`app://bundle/index.html#${shot.route ?? "/"}`);
    await page.evaluate(
      async ({ lang, portfolio, layers, basemap, display, list }) => {
        const sessions = await window.api.listSessions();
        const session = sessions.find((s) => s.name === portfolio);
        if (!session)
          throw new Error(`The demo profile has no portfolio "${portfolio}"`);
        await window.api.setSettings({ language: lang });
        localStorage.setItem("drm-last-open-portfolio", session.id);
        // Default panel widths, no dismissed notices.
        for (const key of Object.keys(localStorage))
          if (/^(react-resizable-panels|drm-dismissed-hint)/.test(key))
            localStorage.removeItem(key);
        const stored = JSON.parse(localStorage.getItem("drm-map-ui") ?? "{}");
        localStorage.setItem(
          "drm-map-ui",
          JSON.stringify({
            version: stored.version ?? 0,
            state: {
              ...stored.state,
              layers,
              basemap,
              detectionDisplay: display,
              filter: { query: "", riskLevels: [], minVehicles: 0 },
              locationsPanelOpen: list,
              chatPanelOpen: false,
            },
          }),
        );
      },
      {
        lang: this.lang,
        portfolio: this.portfolio,
        layers: { ...DEFAULT_LAYERS, ...shot.layers },
        basemap: shot.basemap ?? "satellite",
        display: shot.display ?? BOXES,
        list: shot.list ?? true,
      },
    );
    await page.reload();
    // Hidden windows freeze transitions half way; toasts never belong in a
    // picture; the map credit is shown in full instead of cut off.
    await page.addStyleTag({
      content: `*,*::before,*::after{transition:none!important;animation:none!important;caret-color:transparent!important}
        [data-sonner-toaster]{display:none!important}
        .leaflet-container .leaflet-control-attribution{max-width:none;overflow:visible}`,
    });
    await page
      .getByText(this.portfolio)
      .or(page.getByRole("heading", { name: this.t("nav.settings") }))
      .first()
      .waitFor();
    await this.settle(1200);
  }

  /** Closes the notice about open review points over the map. */
  async closeNotice() {
    const notice = this.alert("review.openPoints");
    await notice.waitFor();
    await notice.getByRole("button").last().click();
    await this.settle(200);
  }

  /** Waits until requests and the layout have calmed down. */
  async settle(ms = 500) {
    await this.page.waitForTimeout(ms);
  }

  /** Every map tile in view loaded. */
  async tiles() {
    await this.settle(1500);
    await this.page
      .waitForFunction(
        () => {
          const tiles = [...document.querySelectorAll("img.leaflet-tile")];
          return tiles.length > 0 && tiles.every((t) => t.complete);
        },
        undefined,
        { timeout: 45_000 },
      )
      .catch(() => {
        throw new Error("The map tiles did not load");
      });
    await this.settle(1200);
  }

  row(name) {
    return this.page.locator("li[data-row-id]").filter({ hasText: name });
  }

  /** Selects a site in the list and zooms in on it. */
  async zoomTo(name, steps) {
    await this.row(name).getByRole("button").first().click();
    await this.settle(1500);
    for (let i = 0; i < steps; i++) {
      await this.button("map.page.zoomIn").click();
      await this.settle(700);
    }
    await this.tiles();
  }

  /** Opens a site's details from the dashboard table, on one of its tabs. */
  async openSite(name, tabKey) {
    await this.page
      .getByRole("row")
      .filter({ hasText: name })
      .first()
      .getByText(name)
      .click();
    await this.dialog.waitFor();
    if (tabKey)
      await this.dialog.getByRole("tab", { name: this.t(tabKey) }).click();
    await this.settle(800);
  }

  /** Nothing pointed at, nothing focused, no tooltip. */
  async calm() {
    await this.page.mouse.move(2, 2);
    await this.page.evaluate(() => {
      if (document.activeElement instanceof HTMLElement)
        document.activeElement.blur();
      getSelection()?.removeAllRanges();
    });
    await this.settle(400);
  }

  /** The map credits in the picture; Esri must not be among them. */
  async credit(name) {
    const credits = await this.page
      .locator(".leaflet-control-attribution")
      .allInnerTexts();
    const credit = credits.join(" ").replace(/\s+/g, " ").trim();
    if (/esri|google/i.test(credit))
      throw new Error(
        `${name} (${this.lang}): the map credits "${credit}". Esri and Google imagery must not be published; pick another base map, zoom or site.`,
      );
    // The preview in a site's details shows no credit; its tiles tell.
    const foreign = await this.page.evaluate(() =>
      [...document.querySelectorAll("img.leaflet-tile")]
        .map((img) => img.src)
        .find((src) => /arcgis|google/i.test(src)),
    );
    if (foreign)
      throw new Error(`${name} (${this.lang}): Esri tiles in the picture`);
    return credit.replace(/^Leaflet \| /, "");
  }
}

// --------------------------------------------------------------- capture

async function boxOf(locator, what, textOnly = false) {
  const box = textOnly
    ? await locator.evaluate((el) => {
        const range = document.createRange();
        range.selectNodeContents(el);
        return range.getBoundingClientRect().toJSON();
      })
    : await locator.boundingBox({ timeout: 10_000 });
  if (!box) throw new Error(`${what} is not visible`);
  return box;
}

/**
 * Centre of a marker of radius r on an element's box: beside it ("left",
 * "right", "above", "below"), on a corner ("top-left", ...), or "inside" a
 * corner of large areas. "+dx,dy" at the end moves it (CSS pixels); "text-"
 * in front measures the text instead of the block it stands in.
 */
function markPoint(box, side, r) {
  const [place, shift = "0,0"] = side.replace("text-", "").split("+");
  const [dx, dy] = shift.split(",").map(Number);
  const { x, y, width: w, height: h } = box;
  const gap = r + 4;
  const points = {
    left: [x - gap, y + h / 2],
    right: [x + w + gap, y + h / 2],
    above: [x + w / 2, y - gap],
    below: [x + w / 2, y + h + gap],
    center: [x + w / 2, y + h / 2],
    "top-left": [x, y],
    "top-right": [x + w, y],
    "bottom-left": [x, y + h],
    "bottom-right": [x + w, y + h],
    "inside-top-left": [x + gap, y + gap],
    "inside-top-right": [x + w - gap, y + gap],
    "inside-right": [x + w - gap, y + h / 2],
  };
  const point = points[place];
  if (!point) throw new Error(`Unknown marker side "${side}"`);
  return [point[0] + dx, point[1] + dy];
}

async function capture(app, name, shot) {
  await app.start(shot);
  if ((shot.route ?? "/") === "/" && !shot.notice) await app.closeNotice();
  await shot.setup?.(app);
  await app.calm();
  const credit = shot.map ? await app.credit(name) : null;

  const window = { ...WINDOW, ...shot.window };
  const parts = shot.crop ? [await shot.crop(app)].flat() : [];
  let clip = { x: 0, y: 0, width: window.width, height: window.height };
  if (parts.length) {
    const boxes = [];
    for (const [i, part] of parts.entries())
      boxes.push(await boxOf(part, `${name}: crop ${i + 1}`));
    const pad =
      typeof shot.pad === "object"
        ? { top: 0, right: 0, bottom: 0, left: 0, ...shot.pad }
        : Object.fromEntries(
            ["top", "right", "bottom", "left"].map((k) => [k, shot.pad ?? 0]),
          );
    const x = Math.max(0, Math.min(...boxes.map((b) => b.x)) - pad.left);
    const y = Math.max(0, Math.min(...boxes.map((b) => b.y)) - pad.top);
    const right = Math.max(...boxes.map((b) => b.x + b.width)) + pad.right;
    const bottom = Math.max(...boxes.map((b) => b.y + b.height)) + pad.bottom;
    clip = {
      x: Math.floor(x),
      y: Math.floor(y),
      width: Math.ceil(Math.min(right, window.width) - Math.floor(x)),
      height: Math.ceil(Math.min(bottom, window.height) - Math.floor(y)),
    };
  }

  // A marker keeps its size on the page while a wide picture shrinks.
  const r = MARK_RADIUS * Math.max(1, clip.width / COLUMN);
  const marks = [];
  for (const [i, [locator, side]] of (
    (await shot.marks?.(app)) ?? []
  ).entries()) {
    const box = await boxOf(
      locator,
      `${name}: marker ${i + 1}`,
      side.startsWith("text-"),
    );
    const [px, py] = markPoint(box, side, r);
    const x = px - clip.x;
    const y = py - clip.y;
    if (x < 0 || y < 0 || x > clip.width || y > clip.height)
      throw new Error(`${name}: marker ${i + 1} lies outside the picture`);
    marks.push([
      Number(((x / clip.width) * 100).toFixed(2)),
      Number(((y / clip.height) * 100).toFixed(2)),
    ]);
  }

  const png = await app.page.screenshot({ clip, scale: "device" });
  const file = path.join(OUT, `${name}-${app.lang}.webp`);
  await sharp(png)
    .resize({ width: MAX_WIDTH, withoutEnlargement: true })
    .webp({ quality: shot.quality ?? 80, effort: 6 })
    .toFile(file);
  const kb = Math.round(fs.statSync(file).size / 1024);
  console.log(
    `${name}-${app.lang}  ${clip.width}x${clip.height}  ${kb} KB${credit == null ? "" : `  [${credit}]`}`,
  );
  // CSS pixels, not file pixels: a small panel is shown at its own size and
  // sharp on high-density screens instead of blown up to the column.
  return { w: clip.width, h: clip.height, marks };
}

/**
 * The texts of the running build. The locale files next to this script may
 * already be ahead of it.
 */
async function appTexts(page, lang) {
  const texts = await page.evaluate(async (language) => {
    const entry = document.querySelector('script[type="module"]').src;
    const exports = Object.values(await import(entry));
    return exports
      .find((value) => value?.getResourceBundle)
      ?.getResourceBundle(language, "translation");
  }, lang);
  if (!texts) throw new Error(`The app has no texts for "${lang}"`);
  return texts;
}

/** Marks of earlier runs; empty on the first one. */
function readMarks(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return {};
    throw error;
  }
}

async function main() {
  const names = process.argv.slice(2);
  const unknown = names.filter((n) => !SHOTS[n]);
  if (unknown.length)
    throw new Error(
      `Unknown shot: ${unknown.join(", ")}\nKnown: ${Object.keys(SHOTS).join(", ")}`,
    );
  const selected = names.length ? names : Object.keys(SHOTS);

  const browser = await chromium
    .connectOverCDP(`http://127.0.0.1:${PORT}`)
    .catch(() => {
      throw new Error(
        `No app on port ${PORT}. Start it as described at the top of this file.`,
      );
    });
  const page = browser
    .contexts()[0]
    .pages()
    .find((p) => p.url().startsWith("app://"));
  if (!page) throw new Error(`Port ${PORT} is not the Dealership Risk app`);
  page.setDefaultTimeout(15_000);

  const esriReachable = await page.evaluate(
    () =>
      new Promise((resolve) => {
        const img = new Image();
        img.onload = () => resolve(true);
        img.onerror = () => resolve(false);
        img.src = `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/5/10/16?${Date.now()}`;
      }),
  );
  if (esriReachable)
    throw new Error(
      "The app can load Esri imagery. Start it with --host-resolver-rules as described at the top of this file.",
    );

  const before = await page.evaluate(async () => ({
    language: (await window.api.getSettings()).language,
    storage: { ...localStorage },
  }));
  const cdp = await page.context().newCDPSession(page);
  await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });

  fs.mkdirSync(OUT, { recursive: true });
  const marksFile = path.join(OUT, "marks.json");
  const marks = readMarks(marksFile);
  const failed = [];
  try {
    for (const lang of LANGS) {
      const app = new App(page, lang, await appTexts(page, lang));
      app.cdp = cdp;
      for (const name of selected) {
        try {
          const info = await capture(app, name, SHOTS[name]);
          marks[name] = { ...marks[name], [lang]: info };
        } catch (error) {
          failed.push(`${name}-${lang}`);
          if (process.env.DRM_DOCS_DEBUG)
            await page.screenshot({
              path: path.join(
                process.env.DRM_DOCS_DEBUG,
                `${name}-${lang}.png`,
              ),
            });
          console.error(`FAILED ${name}-${lang}: ${error.message}`);
        }
        await SHOTS[name].cleanup?.(app);
      }
    }
  } finally {
    // Shots in the order of this file; a shot that is gone leaves the list.
    const ordered = Object.fromEntries(
      Object.keys(SHOTS)
        .filter((n) => marks[n])
        .map((n) => [n, marks[n]]),
    );
    const json = JSON.stringify(ordered, null, 2)
      // One marker per line.
      .replace(/\[\s+([\d.]+),\s+([\d.]+)\s+\]/g, "[$1, $2]");
    fs.writeFileSync(marksFile, `${json}\n`);
    await page.evaluate(async ({ language, storage }) => {
      await window.api.setSettings({ language });
      localStorage.clear();
      for (const [k, v] of Object.entries(storage)) localStorage.setItem(k, v);
    }, before);
    await cdp.send("Emulation.clearDeviceMetricsOverride");
    await page.reload();
    await browser.close();
  }
  if (failed.length) throw new Error(`Not captured: ${failed.join(", ")}`);
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
