import {
  cpSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import type { DrmApi } from "../src/preload";
import { RISK_MODEL_VERSION } from "../src/shared/constants";
import { dismissModelWizard, launchApp } from "./app";
import { analysedPortfolio, seedPortfolio } from "./portfolio";

/**
 * The hail engine end to end: model files in the profile, the engine
 * utilityProcess with its simulation threads, the per-site disk cache and
 * the IPC channels, on the synthetic fixture model (invented storms and
 * parameters). The numbers come from the Python reference engine.
 *
 * With HAIL_E2E_MODEL_DIR and HAIL_E2E_BOOK (local files, never part of the
 * repository) the last test also times a real book (check E7).
 */

const FIXTURE = join(__dirname, "../src/shared/hail-engine/__fixtures__");

interface Raw {
  id: string;
  lat: number;
  lon: number;
  outdoor_vehicles: number | null;
  deductible: number | null;
  max_payout: number | null;
}
interface Site {
  id: string;
  lat: number;
  lon: number;
  outdoorVehicles: number | null;
  deductibleEur: number | null;
  maxPayoutEur: number | null;
}
const toInput = (r: Raw): Site => ({
  id: r.id,
  lat: r.lat,
  lon: r.lon,
  outdoorVehicles: r.outdoor_vehicles,
  deductibleEur: r.deductible,
  maxPayoutEur: r.max_payout,
});
const close = (a: number, b: number): void =>
  expect(Math.abs(a - b)).toBeLessThanOrEqual(1e-9 * Math.max(1, Math.abs(b)));

function profileWithModel(modelDir: string): string {
  const userData = mkdtempSync(join(tmpdir(), "drm-e2e-hail-"));
  cpSync(modelDir, join(userData, "hail-model"), { recursive: true });
  return userData;
}

test("simulates the portfolio and assesses candidates like the Python engine", async () => {
  test.setTimeout(180_000);
  const expected = JSON.parse(
    readFileSync(join(FIXTURE, "expected.json"), "utf8"),
  );
  const book: Site[] = expected.book.map(toInput);
  const candidates: Site[] = expected.candidates.map(toInput);
  const userData = profileWithModel(join(FIXTURE, "model"));
  try {
    let { page, close: closeApp } = await launchApp({ userData });
    const status = await page.evaluate(() =>
      (window as unknown as { api: DrmApi }).api.hailModelStatus(),
    );
    expect(status).toMatchObject({
      installed: true,
      modelVersion: "synthetic-fixture-2",
      error: null,
    });

    const first = await page.evaluate(
      (sites) =>
        (window as unknown as { api: DrmApi }).api.hailModelPortfolio(sites),
      book,
    );
    expect(first.sites).toHaveLength(book.length);
    expect(first.offGridIds).toEqual([]);
    close(first.portfolioTailEur, expected.portfolio_tail);
    close(first.oepEur["200"], expected.return_levels["OEP 1-in-200"]);
    close(first.aepEur["200"], expected.return_levels["AEP 1-in-200"]);
    close(first.annualMeanEur, expected.return_levels["annual mean"]);
    expect(first.clusters).toHaveLength(expected.clusters.length);

    const assessed = await page.evaluate(
      (request) =>
        (window as unknown as { api: DrmApi }).api.hailModelAssess(request),
      { book, candidates },
    );
    expect(assessed.assessments.map((a) => a.light)).toEqual(
      expected.assess.map((a: { light: string }) => a.light),
    );
    assessed.assessments.forEach((a, k) =>
      close(a.lambda, expected.assess[k].lambda),
    );
    await closeApp();

    // A restart reads every site from the disk cache: same result.
    ({ page, close: closeApp } = await launchApp({ userData }));
    const again = await page.evaluate(
      (sites) =>
        (window as unknown as { api: DrmApi }).api.hailModelPortfolio(sites),
      book,
    );
    expect(again.portfolioTailEur).toBe(first.portfolioTailEur);
    expect(again.clusters).toEqual(first.clusters);
    await closeApp();
  } finally {
    rmSync(userData, { recursive: true, force: true });
  }
});

test("rejects a model whose files do not match the manifest", async () => {
  const userData = profileWithModel(join(FIXTURE, "model"));
  // One flipped byte in the storm factors.
  const file = join(userData, "hail-model", "storm_Z.f64");
  const bytes = readFileSync(file);
  bytes[0] ^= 1;
  writeFileSync(file, bytes);
  try {
    const { page, close: closeApp } = await launchApp({ userData });
    await expect(
      page.evaluate(() =>
        (window as unknown as { api: DrmApi }).api.hailModelPortfolio([
          { id: "a", lat: 48.5, lon: 9.5, outdoorVehicles: 10 },
        ]),
      ),
    ).rejects.toThrow(/checksum/);
    await closeApp();
  } finally {
    rmSync(userData, { recursive: true, force: true });
  }
});

test("shows the accumulation and the candidates on the dashboard", async () => {
  const testInfo = test.info();
  test.setTimeout(180_000);
  const expected = JSON.parse(
    readFileSync(join(FIXTURE, "expected.json"), "utf8"),
  );
  const rows: Raw[] = [...expected.book, ...expected.candidates];
  const base = analysedPortfolio(rows.length + 1) as Record<string, unknown>[];
  // The fixture's sites as analysed locations: existing business first,
  // then the candidates; the car count as a reviewed count (none: unknown).
  const dealerships = rows.map((r, k) => {
    const d = base[k];
    const detection = d.detection as Record<string, unknown>;
    return {
      ...d,
      id: r.id,
      name: `Fixture ${r.id}`,
      lat: r.lat,
      lon: r.lon,
      insured: k < expected.book.length,
      deductibleEur: r.deductible ?? undefined,
      productLimitEur: r.max_payout ?? undefined,
      detection:
        r.outdoor_vehicles == null
          ? { ...detection, vehicleCount: 0 }
          : { ...detection, manualVehicleCount: r.outdoor_vehicles },
    };
  });
  // Existing business abroad, at the coordinates of a fixture site: only the
  // missing German postcode keeps it out, so the results stay the same.
  const abroad: Record<string, unknown> = {
    ...base[rows.length],
    id: "abroad",
    name: "Fixture abroad",
    address: "Teststrasse 1, 1010 Wien, Österreich",
    lat: rows[0].lat,
    lon: rows[0].lon,
    insured: true,
  };
  delete abroad.hailZone;
  delete abroad.hailRiskTier;
  const userData = profileWithModel(join(FIXTURE, "model"));
  try {
    const { app, page, close: closeApp } = await launchApp({ userData });
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0]?.setSize(1600, 1000),
    );
    await dismissModelWizard(page);
    await expect(page.getByRole("link", { name: "Dashboard" })).toBeVisible();
    await seedPortfolio(page, [...dealerships, abroad]);
    await page.getByRole("link", { name: "Dashboard" }).first().click();
    await expect(
      page.getByText("Hagelkumulation (Sturmmodell)").first(),
    ).toBeVisible();
    await expect(
      page.getByText("1 Standort ohne bekannte deutsche Postleitzahl"),
    ).toBeVisible();
    await page.getByRole("button", { name: "Kumulation berechnen" }).click();
    await expect(
      page.getByText("Neugeschäft gegen das Bestandsgeschäft"),
    ).toBeVisible({
      timeout: 120_000,
    });
    const word = { red: "rot", amber: "gelb", green: "grün" } as const;
    for (const [k, c] of expected.candidates.entries()) {
      const row = page
        .getByRole("region", { name: "Neugeschäft gegen das Bestandsgeschäft" })
        .getByRole("row")
        .filter({ hasText: `Fixture ${c.id}` });
      await expect(row).toContainText(
        word[expected.assess[k].light as keyof typeof word],
      );
    }
    await page
      .locator('[data-slot="card"]')
      .filter({ hasText: "Hagelkumulation (Sturmmodell)" })
      .screenshot({ path: testInfo.outputPath("hail-engine-tile.png") });
    await page
      .getByRole("region", { name: "Neugeschäft gegen das Bestandsgeschäft" })
      .screenshot({ path: testInfo.outputPath("hail-engine-candidates.png") });
    await closeApp();
  } finally {
    rmSync(userData, { recursive: true, force: true });
  }
});

test("installing, replacing and removing a model asks for a recalculation each time", async () => {
  test.setTimeout(120_000);
  const expected = JSON.parse(
    readFileSync(join(FIXTURE, "expected.json"), "utf8"),
  );
  const {
    severity_eur_per_car_and_event: atReference,
    severity_lot_size: lot,
  } = JSON.parse(readFileSync(join(FIXTURE, "model", "manifest.json"), "utf8"));
  // The loss per vehicle falls with the number of vehicles on the lot.
  const severityAt = (vehicles: number): Record<"S" | "M" | "L", number> => {
    const n = Math.min(lot.max_vehicles, Math.max(lot.min_vehicles, vehicles));
    const scale = (n / lot.reference_vehicles) ** lot.exponent;
    return {
      S: atReference.S * scale,
      M: atReference.M * scale,
      L: atReference.L * scale,
    };
  };
  const book: Raw[] = expected.book.slice(0, 3);
  const base = analysedPortfolio(book.length) as Record<string, unknown>[];
  const dealerships = book.map((r, k) => ({
    ...base[k],
    id: r.id,
    name: `Fixture ${r.id}`,
    lat: r.lat,
    lon: r.lon,
    insured: true,
    detection: {
      ...(base[k].detection as Record<string, unknown>),
      manualVehicleCount: r.outdoor_vehicles,
    },
    // Scored by this version of the app, before a model was installed.
    risk: {
      ...(base[k].risk as Record<string, unknown>),
      modelVersion: RISK_MODEL_VERSION,
    },
  }));
  const userData = mkdtempSync(join(tmpdir(), "drm-e2e-hail-"));
  try {
    const { app, page, close: closeApp } = await launchApp({ userData });
    await dismissModelWizard(page);
    await expect(page.getByRole("link", { name: "Dashboard" })).toBeVisible();
    await seedPortfolio(page, dealerships);
    await page.getByRole("link", { name: "Dashboard" }).first().click();
    const install = page.getByRole("button", {
      name: "Hagelmodell installieren",
    });
    await expect(install).toBeVisible();
    const prompt = page.getByText("ohne das installierte Hagelmodell");
    await expect(prompt).toHaveCount(0);

    // The folder dialog is native: answer it with the fixture model.
    await app.evaluate(
      ({ dialog }, dir) => {
        dialog.showOpenDialog = () =>
          Promise.resolve({ canceled: false, filePaths: [dir] });
      },
      join(FIXTURE, "model"),
    );
    await install.click();
    await expect(prompt).toBeVisible();
    await page
      .locator('[data-slot="alert"]')
      .filter({ hasText: "ohne das installierte Hagelmodell" })
      .getByRole("button", { name: "Neu berechnen" })
      .click();
    await expect(prompt).toHaveCount(0);

    for (const [k, r] of book.entries()) {
      const risk = await page.evaluate(
        ({ lat, lon, detection }) =>
          (window as unknown as { api: DrmApi }).api.scoreRisk(
            lat,
            lon,
            0,
            detection as never,
            undefined,
            undefined,
            undefined,
            3,
          ),
        dealerships[k],
      );
      const s = expected.sites[k];
      const detail = risk.ealBreakdown?.hailDetail;
      expect(detail?.frequencySource).toBe("hailModel");
      const severity = severityAt(r.outdoor_vehicles ?? 0);
      for (const c of ["S", "M", "L"] as const)
        expect(detail?.hailModel?.severityEur[c]).toBeCloseTo(severity[c], 6);
      const perCar =
        s.lookup_lambda_S * severity.S +
        s.lookup_lambda_M * severity.M +
        s.lookup_lambda_L * severity.L;
      expect(risk.eal).toBeCloseTo((r.outdoor_vehicles ?? 0) * perCar, 1);
    }

    // Replaced from the tile's menu: the results are of the older model.
    const other = join(userData, "other-model");
    cpSync(join(FIXTURE, "model"), other, { recursive: true });
    const manifestFile = join(other, "manifest.json");
    writeFileSync(
      manifestFile,
      JSON.stringify({
        ...JSON.parse(readFileSync(manifestFile, "utf8")),
        modelVersion: "synthetic-fixture-3",
      }),
    );
    await app.evaluate(({ dialog }, dir) => {
      dialog.showOpenDialog = () =>
        Promise.resolve({ canceled: false, filePaths: [dir] });
    }, other);
    const menu = page.getByRole("button", { name: "Hagelmodell verwalten" });
    await menu.click();
    await page.getByRole("menuitem", { name: "Hagelmodell ersetzen" }).click();
    await expect(prompt).toContainText("synthetic-fixture-3");

    // Removed: results of a model that is gone ask for a recalculation too,
    // and then come from the app's own values.
    await menu.click();
    await page.getByRole("menuitem", { name: "Hagelmodell entfernen" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("synthetic-fixture-3");
    await dialog.getByRole("button", { name: "Entfernen" }).click();
    await expect(install).toBeVisible();
    const removed = page
      .locator('[data-slot="alert"]')
      .filter({ hasText: "das nicht mehr installiert ist" });
    await expect(removed).toBeVisible();
    await removed.getByRole("button", { name: "Neu berechnen" }).click();
    await expect(removed).toHaveCount(0);
    const without = await page.evaluate(
      ({ lat, lon, detection }) =>
        (window as unknown as { api: DrmApi }).api.scoreRisk(
          lat,
          lon,
          0,
          detection as never,
          undefined,
          undefined,
          undefined,
          3,
        ),
      dealerships[0],
    );
    expect(without.ealBreakdown?.hailDetail?.frequencySource).not.toBe(
      "hailModel",
    );
    expect(without.ealBreakdown?.hailDetail?.hailModelVersion).toBeUndefined();
    await closeApp();
  } finally {
    rmSync(userData, { recursive: true, force: true });
  }
});

const realModel = process.env.HAIL_E2E_MODEL_DIR;
const realBook = process.env.HAIL_E2E_BOOK;

test("E7: times a real book and candidates (local only)", async () => {
  test.skip(!realModel || !realBook, "no local model and book given");
  test.setTimeout(3_600_000);
  const sample = JSON.parse(readFileSync(realBook!, "utf8"));
  const book: Site[] = sample.book.map(toInput);
  const candidates: Site[] = (sample.candidates ?? []).map(toInput);
  const userData = profileWithModel(realModel!);
  try {
    const { page, close: closeApp } = await launchApp({ userData });
    const t0 = Date.now();
    const pf = await page.evaluate(
      (sites) =>
        (window as unknown as { api: DrmApi }).api.hailModelPortfolio(sites),
      book,
    );
    const tBook = (Date.now() - t0) / 1000;
    const t1 = Date.now();
    await page.evaluate(
      (sites) =>
        (window as unknown as { api: DrmApi }).api.hailModelPortfolio(sites),
      book,
    );
    const tCached = (Date.now() - t1) / 1000;
    const times: number[] = [];
    for (const c of candidates) {
      const t = Date.now();
      await page.evaluate(
        (request) =>
          (window as unknown as { api: DrmApi }).api.hailModelAssess(request),
        {
          book,
          candidates: [c],
        },
      );
      times.push((Date.now() - t) / 1000);
    }
    console.info(
      `E7: book of ${book.length} built in ${tBook.toFixed(0)} s, again ${tCached.toFixed(1)} s; ` +
        `candidates ${times.map((s) => s.toFixed(1)).join(", ")} s; ` +
        `portfolio tail ${Math.round(pf.portfolioTailEur)}, OEP 1-in-200 ${Math.round(pf.oepEur["200"])}`,
    );
    for (const s of times) expect(s).toBeLessThanOrEqual(10);
    // Full-book parity of the assessments with the Python engine.
    const all = await page.evaluate(
      (request) =>
        (window as unknown as { api: DrmApi }).api.hailModelAssess(request),
      { book, candidates },
    );
    const reference = sample.python?.assess ?? [];
    all.assessments.forEach((a, k) => {
      const e = reference[k];
      if (!e) return;
      close(a.lambda, e.lambda);
      close(a.clusterShareOfPortfolio, e.cluster_share_of_portfolio);
      expect(
        Math.abs(a.portfolioOep200ChangeEur - e.portfolio_oep200_change),
      ).toBeLessThanOrEqual(
        1e-6 * Math.max(1, Math.abs(e.portfolio_oep200_change)),
      );
      expect([a.clusterClassBefore, a.clusterClassAfter, a.light]).toEqual([
        e.cluster_class_before,
        e.cluster_class_after,
        e.light,
      ]);
    });
    await closeApp();
  } finally {
    rmSync(userData, { recursive: true, force: true });
  }
});
