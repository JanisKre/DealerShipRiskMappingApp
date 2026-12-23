import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { DealershipInputSchema } from "@shared/types";
import {
  cellToString,
  HEADER_ALIASES,
  parseCsvWithReport,
  parseXlsxWithReport,
  postcodesLostLeadingZero,
} from "./csv.service";

describe("portfolio import report", () => {
  it("reports mappings, duplicates, and invalid numeric cells", () => {
    const result = parseCsvWithReport(
      [
        "name,address,lat,lon",
        "Berlin Motors,Main Street 1,52.5,13.4",
        "Berlin Motors,Main Street 1,52.5,13.4",
        "Hamburg Cars,Harbour Road 2,nope,10.0",
      ].join("\n"),
    );

    expect(result.rows).toHaveLength(2);
    expect(result.report.totalRows).toBe(3);
    expect(result.report.importedRows).toBe(2);
    expect(result.report.duplicateRows).toBe(1);
    expect(result.report.columnMapping.lat).toBe("lat");
    expect(result.report.issues.some((issue) => issue.field === "lat")).toBe(
      true,
    );
  });

  it("records missing names as skipped errors", () => {
    const result = parseCsvWithReport("name,address\n,Somewhere\nValid,Else");

    expect(result.rows).toHaveLength(1);
    expect(result.report.skippedRows).toBe(1);
    expect(result.report.issues[0]).toMatchObject({
      row: 2,
      field: "name",
      severity: "error",
    });
  });

  it("ignores ZÜRS flood columns: the app models hail only", () => {
    const result = parseCsvWithReport(
      [
        "name,address,lat,lon,ZÜRS Hochwasserklasse,Starkregenklasse,Bachzone,ZÜRS Version",
        "Berlin Motors,Main Street 1,52.5,13.4,4,3,ja,2026",
      ].join("\n"),
    );

    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]).not.toHaveProperty("natCat");
    expect(result.rows[0].address).toBe("Main Street 1");
    expect(result.report.columnMapping).not.toHaveProperty("zuersFloodClass");
    expect(result.report.issues).toEqual([]);
  });

  it("maps 'Dealership Name' and joins split address columns", () => {
    // Synthetic rows in the layout of a typical OSM dealership export.
    const csv = [
      '\ufeff"ID","Dealership Name","Street","House Number","Postal Code","City","Brand","Latitude","Longitude"',
      '"1","Autohaus Muster GmbH","Industriestraße","12-14","04564","Musterstadt","Audi;Seat","51.2","12.4"',
      '"2","Beispiel Automobile","Hauptstraße","","10115","Berlin","","52.5","13.4"',
    ].join("\n");
    const result = parseCsvWithReport(csv);
    expect(result.rows.map((r) => [r.name, r.address, r.lat, r.lon])).toEqual([
      [
        "Autohaus Muster GmbH",
        "Industriestraße 12-14, 04564 Musterstadt",
        51.2,
        12.4,
      ],
      ["Beispiel Automobile", "Hauptstraße, 10115 Berlin", 52.5, 13.4],
    ]);
    expect(result.report.columnMapping.name).toBe("Dealership Name");
    expect(result.report.columnMapping.address).toBe(
      "Street + House Number + Postal Code + City",
    );
  });

  it("never names locations after an ID column", () => {
    const result = parseCsvWithReport(
      "Nr;Firma XY Kennung;lat;lon\n7;Autohaus A;50;8",
    );
    expect(result.rows[0].name).toBe("Autohaus A");
  });

  it("recognises German headers with umlauts", () => {
    const result = parseCsvWithReport(
      "Händler;Straße;PLZ;Ort;Breite;Länge\nAutohaus B;Ringweg 3;80331;München;48.1;11.5",
    );
    expect(result.rows[0]).toMatchObject({
      name: "Autohaus B",
      address: "Ringweg 3, 80331 München",
      lat: 48.1,
      lon: 11.5,
    });
  });
});

describe("website column", () => {
  it("marks a website from the file as imported, not as typed", () => {
    const result = parseCsvWithReport(
      [
        "Name;Adresse;Website",
        "Autohaus Nord;Hauptstr. 1, Hamburg;www.autohaus-nord.de",
        "Autohaus Süd;Ringstr. 2, München;",
      ].join("\n"),
    );

    expect(result.rows[0]).toMatchObject({
      website: "https://www.autohaus-nord.de/",
      websiteSource: "import",
    });
    expect(result.rows[1].website).toBeUndefined();
    expect(result.rows[1].websiteSource).toBeUndefined();
  });
});

describe("contract number column", () => {
  it("reads a contract number or site ID from common headers", () => {
    for (const header of ["Vertragsnummer", "Policy Number", "Standort-ID"]) {
      const result = parseCsvWithReport(
        [
          `Name;Adresse;${header}`,
          "Autohaus Nord;Hauptstr. 1, Hamburg; V-1001 ",
          "Autohaus Süd;Ringstr. 2, München;",
        ].join("\n"),
      );
      expect(result.rows[0].contractId).toBe("V-1001");
      expect(result.rows[1].contractId).toBeUndefined();
      expect(result.report.columnMapping.contractId).toBe(header);
    }
  });

  it("does not take the column for the location name", () => {
    const result = parseCsvWithReport(
      ["Vertragsnummer;Adresse", "V-7;Hauptstr. 1, Hamburg"].join("\n"),
    );
    expect(result.rows[0].contractId).toBe("V-7");
  });
});

describe("portfolio terms and business type", () => {
  it("imports maximum indemnity and deductible from German headers", () => {
    const result = parseCsvWithReport(
      [
        "Händler;Adresse;Höchstentschädigung;Selbstbehalt;Geschäftsart",
        "Autohaus Nord;Hauptstr. 1, Hamburg;1.250.000,00 €;2.500;Bestand",
        "Autohaus Süd;Ringstr. 2, München;750000;1000 EUR;Neugeschäft",
      ].join("\n"),
    );

    expect(result.report.columnMapping).toMatchObject({
      productLimitEur: "Höchstentschädigung",
      deductibleEur: "Selbstbehalt",
      insured: "Geschäftsart",
    });
    expect(result.rows[0]).toMatchObject({
      productLimitEur: 1_250_000,
      deductibleEur: 2_500,
      insured: true,
    });
    expect(result.rows[1]).toMatchObject({
      productLimitEur: 750_000,
      deductibleEur: 1_000,
      insured: false,
    });
  });

  it("recognises English headers and thousands separators", () => {
    const result = parseCsvWithReport(
      [
        "name\tmax indemnity\tdeductible\tbusiness type",
        "Dealer A\t1,500,000.00\t5,000\texisting business",
        "Dealer B\t250.000\t1250,50\tnew business",
      ].join("\n"),
    );

    expect(result.rows.map((r) => r.productLimitEur)).toEqual([
      1_500_000, 250_000,
    ]);
    expect(result.rows.map((r) => r.deductibleEur)).toEqual([5_000, 1_250.5]);
    expect(result.rows.map((r) => r.insured)).toEqual([true, false]);
  });

  it("leaves unknown business types unclassified and reports them", () => {
    const result = parseCsvWithReport(
      ["name,status", "Dealer A,vielleicht", "Dealer B,", "Dealer C,ja"].join(
        "\n",
      ),
    );

    expect(result.rows.map((r) => r.insured)).toEqual([
      undefined,
      undefined,
      true,
    ]);
    expect(result.report.issues).toContainEqual(
      expect.objectContaining({
        row: 2,
        field: "insured",
        severity: "warning",
      }),
    );
  });

  it("rejects negative or malformed amounts with a warning", () => {
    const result = parseCsvWithReport(
      ["name,limit,deductible", "Dealer A,-5,abc"].join("\n"),
    );

    expect(result.rows[0].productLimitEur).toBeUndefined();
    expect(result.rows[0].deductibleEur).toBeUndefined();
    expect(
      result.report.issues.filter((i) => i.severity === "warning"),
    ).toHaveLength(2);
  });
});

describe("quoted CSV cells", () => {
  it("reads a quoted address spanning two lines as one cell of one row", () => {
    const result = parseCsvWithReport(
      [
        "name,address,lat,lon",
        '"Autohaus Nord","Hauptstr. 1',
        '80331 München",48.1,11.5',
        "Autohaus Süd,Ring 2,48.2,11.6",
      ].join("\r\n"),
    );
    expect(result.rows.map((r) => [r.name, r.address, r.lat])).toEqual([
      ["Autohaus Nord", "Hauptstr. 1, 80331 München", 48.1],
      ["Autohaus Süd", "Ring 2", 48.2],
    ]);
  });

  it("keeps row numbers of the file after a multi-line cell", () => {
    const result = parseCsvWithReport(
      [
        "name,address,lat,lon",
        '"A","Line 1',
        'Line 2",48.1,11.5',
        "B,Street,nope,11.6",
      ].join("\n"),
    );
    expect(result.report.issues).toEqual([
      expect.objectContaining({ row: 4, field: "lat" }),
    ]);
  });

  it("turns doubled quotes inside a quoted cell into one quote", () => {
    const result = parseCsvWithReport(
      ["name;address", '"Autohaus ""Max"" GmbH";"Weg 1; Hof"'].join("\n"),
    );
    expect(result.rows[0].name).toBe('Autohaus "Max" GmbH');
    expect(result.rows[0].address).toBe("Weg 1; Hof");
  });

  it("falls back to line by line when a quote is never closed", () => {
    const result = parseCsvWithReport(
      ["name,lat,lon", '"Open,48.1,11.5', "Closed,48.2,11.6"].join("\n"),
    );
    expect(result.rows.map((r) => r.name)).toContain("Closed");
  });

  it("lists every column with a type hint and the field it feeds", () => {
    const result = parseCsvWithReport(
      [
        "name,Kundennr,Breite,Laenge,PLZ Standort,Fahrzeugwert",
        "Autohaus Nord,K-1,52.52001,13.40495,10115,1.250.000",
        "Autohaus Süd,K-2,48.13743,11.57549,80331,980.000",
      ].join("\n"),
    );
    expect(result.report.columns).toEqual([
      { name: "name", hint: "text", field: "name" },
      { name: "Kundennr", hint: "text", field: null },
      { name: "Breite", hint: "latitude", field: "lat" },
      { name: "Laenge", hint: "longitude", field: "lon" },
      { name: "PLZ Standort", hint: "postcode", field: null },
      // Recognised since the November UX review (a common header).
      { name: "Fahrzeugwert", hint: "amount", field: "vehicleValueEur" },
    ]);
  });

  it("uses columns assigned by hand instead of the detection", () => {
    const csv = [
      "Firma,Ort,Wert laut Makler,Region",
      "Autohaus Nord,Berlin,1.250.000,Nord",
    ].join("\n");
    const result = parseCsvWithReport(csv, {
      assetValue: "Wert laut Makler",
      city: "Region",
      subPortfolio: "Ort",
    });
    expect(result.rows[0]).toMatchObject({
      name: "Autohaus Nord",
      assetValue: 1_250_000,
      address: "Nord",
      subPortfolio: "Berlin",
    });
    expect(result.report.columns?.map((c) => [c.name, c.field])).toEqual([
      ["Firma", "name"],
      ["Ort", "subPortfolio"],
      ["Wert laut Makler", "assetValue"],
      ["Region", "city"],
    ]);
    // A header that is not in the file changes nothing.
    expect(
      parseCsvWithReport(csv, { assetValue: "Gibt es nicht" }).rows[0]
        .assetValue,
    ).toBeUndefined();
  });
});

describe("sum-insured headers", () => {
  // UW-20 first mapped "Insured Value" and "TIV" to the maximum indemnity.
  // A sum insured (insured value) is the declared value of the stock; the
  // limit is "Höchstentschädigung" / "Max. indemnity".
  it("maps Insured Value to the declared value, not the limit", () => {
    const result = parseCsvWithReport(
      'Name,Address,Insured Value\nAutohaus,"Ring 1, Leipzig",250000',
    );
    expect(result.report.columnMapping.assetValue).toBe("Insured Value");
    expect(result.rows[0].assetValue).toBe(250000);
    expect(result.rows[0].productLimitEur).toBeUndefined();
  });

  it("fills only the declared value from a Versicherungssumme column", () => {
    const result = parseCsvWithReport(
      "Name;Adresse;Versicherungssumme\nAutohaus A;Weg 1, Dresden;2500000",
    );
    expect(result.rows[0].assetValue).toBe(2_500_000);
    // Before: the same column also filled the limit, so exposure (the
    // declared value) equalled the limit and raised "limit reached".
    expect(result.rows[0].productLimitEur).toBeUndefined();
    expect(result.report.columnMapping.assetValue).toBe("Versicherungssumme");
    expect(result.report.columnMapping.productLimitEur).toBeNull();
    expect(
      result.report.columns?.filter((c) => c.name === "Versicherungssumme"),
    ).toEqual([expect.objectContaining({ field: "assetValue" })]);
  });

  it("keeps sum insured, maximum indemnity and deductible apart", () => {
    const result = parseCsvWithReport(
      [
        "Name;Adresse;Versicherungssumme;Höchstentschädigung;Selbstbehalt",
        "Autohaus A;Weg 1, Dresden;2500000;1000000;5000",
      ].join("\n"),
    );
    expect(result.rows[0]).toMatchObject({
      assetValue: 2_500_000,
      productLimitEur: 1_000_000,
      deductibleEur: 5_000,
    });
  });

  it("names every header alias for exactly one field", () => {
    const owners = new Map<string, string[]>();
    for (const [field, aliases] of Object.entries(HEADER_ALIASES))
      for (const alias of aliases as readonly string[])
        owners.set(alias, [...(owners.get(alias) ?? []), field]);
    const shared = [...owners].filter(([, fields]) => fields.length > 1);
    expect(shared).toEqual([]);
  });
});

describe("postcodes that lost their leading zero", () => {
  it("pads German postcodes stored as numbers", () => {
    expect(postcodesLostLeadingZero(["1067", "80331"])).toBe(true);
    // Dresden and Leipzig only: every padded code is a German postcode.
    expect(postcodesLostLeadingZero(["1067", "4109"])).toBe(true);
  });

  it("leaves Austrian and Swiss postcodes alone", () => {
    expect(postcodesLostLeadingZero(["1010", "8010", "6020"])).toBe(false);
    expect(postcodesLostLeadingZero(["80331", "10115"])).toBe(false);
  });

  it("restores the zero in the composed address", async () => {
    const result = await parseCsvWithReport(
      "Name;Straße;PLZ;Ort\nAutohaus A;Hauptstr. 1;1067;Dresden\nAutohaus B;Ring 2;80331;München\n",
    );
    expect(result.rows[0].address).toBe("Hauptstr. 1, 01067 Dresden");
  });
});

describe("findings of the November test run", () => {
  it("keeps branches with one name at different coordinates", () => {
    const result = parseCsvWithReport(
      [
        "Name;lat;lon",
        "BMW Niederlassung;51.05;13.74",
        "BMW Niederlassung;52.52;13.40",
        "BMW Niederlassung;48.14;11.58",
        "BMW Niederlassung;48.14;11.58",
      ].join("\n"),
    );
    expect(result.rows).toHaveLength(3);
    expect(result.report.duplicateRows).toBe(1);
  });

  it("adds postcode and city to an address column that lacks them", () => {
    const result = parseCsvWithReport(
      [
        "Name;Adresse;PLZ;Ort",
        "Autohaus X;Hauptstraße 1;1067;Dresden",
        "Autohaus Y;Hauptstraße 1;80331;München",
        "Autohaus Z;Ring 2, 80331 München;80331;München",
        "Autohaus W;;04109;Leipzig",
      ].join("\n"),
    );
    expect(result.rows.map((row) => row.address)).toEqual([
      "Hauptstraße 1, 01067 Dresden",
      "Hauptstraße 1, 80331 München",
      "Ring 2, 80331 München",
      "04109 Leipzig",
    ]);
    expect(result.report.columnMapping.address).toBe("Adresse + PLZ + Ort");
    expect(
      result.report.columns?.find((column) => column.name === "PLZ")?.field,
    ).toBe("postalCode");
  });

  it("adds a town whose name is only part of the street name", () => {
    const result = parseCsvWithReport(
      [
        "Name;Adresse;PLZ;Ort",
        "Autohaus A;Lindenstraße 5;;Linden",
        "Autohaus B;Hofer Straße 10;95030;Hof",
        "Autohaus C;Berliner Allee 3, 10115 Berlin;10115;Berlin",
        "Autohaus D;Mainzer Weg 1, Frankfurt am Main;60311;Frankfurt am Main",
      ].join("\n"),
    );
    expect(result.rows.map((row) => row.address)).toEqual([
      "Lindenstraße 5, Linden",
      "Hofer Straße 10, 95030 Hof",
      "Berliner Allee 3, 10115 Berlin",
      "Mainzer Weg 1, Frankfurt am Main, 60311",
    ]);
  });

  it("never names a location after its value column", () => {
    const result = parseCsvWithReport(
      ["Nr;Adresse;Wert", "1;Hauptstr. 1, 10115 Berlin;250000"].join("\n"),
    );
    expect(result.rows[0]).toMatchObject({
      name: "Hauptstr. 1, 10115 Berlin",
      assetValue: 250000,
    });
    expect(result.report.columnMapping.name).toBeNull();
  });

  it("does not trust coordinates split by unquoted decimal commas", () => {
    const result = parseCsvWithReport(
      [
        "Name,Adresse,Lat,Lon",
        '"Autohaus A","Weg 1, 10115 Berlin",52,12,13,4',
        '"Autohaus B","Weg 2, 10115 Berlin",52.5,13.4',
      ].join("\n"),
    );
    expect(result.rows.map((row) => [row.lat, row.lon])).toEqual([
      [undefined, undefined],
      [52.5, 13.4],
    ]);
    expect(result.report.issues).toContainEqual(
      expect.objectContaining({
        row: 2,
        severity: "warning",
        message: "Row has more cells than the header; coordinates ignored",
      }),
    );
  });

  it("reads a file with classic Mac line endings", () => {
    const result = parseCsvWithReport(
      "Name;Adresse\rAutohaus A;Weg 1, 01067 Dresden\rAutohaus B;Weg 2, 01067 Dresden\r",
    );
    expect(result.rows.map((row) => row.name)).toEqual([
      "Autohaus A",
      "Autohaus B",
    ]);
  });

  it("keeps the first row of a file without a header", () => {
    const file = [
      "Autohaus A;Weg 1, 01067 Dresden;51.05;13.74",
      "Autohaus B;Weg 2, 04109 Leipzig;51.34;12.37",
    ].join("\n");
    const result = parseCsvWithReport(file);
    expect(result.rows.map((row) => row.name)).toEqual([
      "Autohaus A",
      "Autohaus B",
    ]);
    expect(result.rowNumbers).toEqual([1, 2]);
    expect(result.report.columns?.map((column) => column.name)).toEqual([
      "A",
      "B",
      "C",
      "D",
    ]);
    expect(result.report.warnings.join(" ")).toContain("No header row");
    // The lettered columns can be assigned by hand.
    const assigned = parseCsvWithReport(file, {
      address: "B",
      lat: "C",
      lon: "D",
    });
    expect(assigned.rows[0]).toMatchObject({
      address: "Weg 1, 01067 Dresden",
      lat: 51.05,
      lon: 13.74,
    });
  });

  it("still reads an unknown header without digits as a header", () => {
    const result = parseCsvWithReport(
      "Händlerbetrieb;Sitz\nAutohaus A;Weg 1, 01067 Dresden",
    );
    expect(result.rows.map((row) => row.name)).toEqual(["Autohaus A"]);
    expect(result.report.warnings.join(" ")).not.toContain("No header row");
  });

  it("tells two columns with one name apart", () => {
    const file = "Name;Adresse;Wert;Wert\nAutohaus A;Weg 1, Dresden;100;200";
    const plain = parseCsvWithReport(file);
    expect(plain.report.columns?.map((column) => column.name)).toEqual([
      "Name",
      "Adresse",
      "Wert",
      "Wert (2)",
    ]);
    const assigned = parseCsvWithReport(file, { productLimitEur: "Wert (2)" });
    expect(assigned.rows[0]).toMatchObject({
      assetValue: 100,
      productLimitEur: 200,
    });
  });

  it("recognises French column names and oui/non", () => {
    const result = parseCsvWithReport(
      [
        "Nom;Rue;Code postal;Ville;Valeur;Franchise;Site web;Partenaire;Groupe;Assuré",
        "Garage Dupont;Rue de la Gare 1;67000;Strasbourg;500000;1000;https://example.org;Agence Est;Groupe Un;oui",
        "Garage Martin;Rue du Port 2;68100;Mulhouse;250000;500;;Agence Est;;non",
      ].join("\n"),
    );
    expect(result.rows[0]).toMatchObject({
      name: "Garage Dupont",
      address: "Rue de la Gare 1, 67000 Strasbourg",
      assetValue: 500000,
      deductibleEur: 1000,
      salesPartner: "Agence Est",
      group: "Groupe Un",
      insured: true,
    });
    expect(result.rows[1].insured).toBe(false);
  });

  it("reads rich text, dates, errors and exact numbers from sheet cells", () => {
    expect(
      cellToString({ richText: [{ text: "Auto" }, { text: "haus Rich" }] }),
    ).toBe("Autohaus Rich");
    expect(cellToString(new Date("2026-03-01T00:00:00.000Z"))).toBe(
      "2026-03-01",
    );
    expect(cellToString({ formula: "1/0", result: { error: "#DIV/0!" } })).toBe(
      "#DIV/0!",
    );
    expect(cellToString({ formula: "A1*2", result: 42 })).toBe("42");
    expect(
      cellToString({
        text: { richText: [{ text: "Home" }, { text: "page" }] },
        hyperlink: "https://example.org",
      }),
    ).toBe("Homepage");
    // 99.999 is not ninety-nine thousand.
    expect(cellToString(99.999)).toBe("99.9990");
    expect(cellToString(1234.5)).toBe("1234.5");
    expect(cellToString(250000)).toBe("250000");
  });
});

describe("broker lists: hail protection, units, terms", () => {
  const first = (...lines: string[]): ReturnType<typeof parseCsvWithReport> =>
    parseCsvWithReport(lines.join("\n"));
  const messages = (r: ReturnType<typeof parseCsvWithReport>): string[] =>
    r.report.issues.map((i) => i.message);

  it("reads hail net, roofing and parking deck as answers from the import (VB-1)", () => {
    const result = first(
      "Betriebsstätte;Name;Anschrift;Hagelnetz;Überdachung;Parkhaus",
      "1;A;Weg 1, 01219 Dresden;ja;Nein;",
      "2;B;Weg 2, 01219 Dresden;X;0;oui",
      "3;C;Weg 3, 01219 Dresden;teilweise;1;non",
    );
    const answers = result.rows.map((r) =>
      r.siteAnswers?.map((a) => `${a.question}=${a.value}/${a.source}`),
    );
    expect(answers).toEqual([
      ["hailNet=yes/import", "canopy=no/import"],
      ["hailNet=yes/import", "canopy=no/import", "parkingStructure=yes/import"],
      ["canopy=yes/import", "parkingStructure=no/import"],
    ]);
    // Other text is a hint, not a guess.
    expect(messages(result)).toEqual([
      "Unrecognised answer 'teilweise' for hailNet ignored",
    ]);
  });

  it("lets a protection column be assigned by hand", () => {
    const result = parseCsvWithReport("Name;Schutz\nA;ja", {
      hailNet: "Schutz",
    });
    expect(result.rows[0].siteAnswers?.[0]).toMatchObject({
      question: "hailNet",
      value: "yes",
    });
  });

  it.each([
    "Vers.-Summe EUR",
    "Vers.Summe",
    "VS",
    "TIV",
    "VS (€)",
    "Versicherungssumme in EUR",
  ])("reads %s as the sum insured (VB-6)", (header) => {
    const result = first(`Name;${header}`, "A;3.600.000");
    expect(result.rows[0].assetValue).toBe(3_600_000);
    expect(result.report.issues).toEqual([]);
  });

  it.each([
    ["3,6 Mio", 3_600_000],
    ["3,6 Mio. €", 3_600_000],
    // Three decimals are still decimals next to "Mio".
    ["2,698 Mio", 2_698_000],
    ["2.698 Mio. €", 2_698_000],
    ["1.250,5 T€", 1_250_500],
    ["3.6m", 3_600_000],
    ["3,6 Millionen Euro", 3_600_000],
    ["500 T€", 500_000],
    ["1.250 TEUR", 1_250_000],
    ["500 Tsd.", 500_000],
    ["500k", 500_000],
    ["2.500.000 €", 2_500_000],
  ])("reads the explicit unit of %s", (cell, value) => {
    const result = first("Name;VS", `A;${cell}`);
    expect(result.rows[0].assetValue).toBe(value);
    expect(result.report.issues).toEqual([]);
  });

  it("reads the unit from the column name, unless the cell has its own", () => {
    const result = first(
      "Name;VS (T€);Wert je Fahrzeug in €",
      "A;3.600;25.000",
      "B;3,6 Mio;25.000",
      "C;3.600.000 €;25.000",
    );
    expect(result.rows.map((r) => r.assetValue)).toEqual([
      3_600_000, 3_600_000, 3_600_000,
    ]);
    expect(result.rows[0].vehicleValueEur).toBe(25_000);
  });

  it("reads one separator as decimal in a column counted in millions", () => {
    const result = first(
      "Name;VS (Mio. €)",
      "A;2,698",
      "B;12,5",
      "C;3.600.000 €",
    );
    expect(result.rows.map((r) => r.assetValue)).toEqual([
      2_698_000, 12_500_000, 3_600_000,
    ]);
  });

  it("names a site after the client, never after its running number", () => {
    const result = first("Lfd.;Kunde;VS", "1;Autohaus Nord;900.000");
    expect(result.rows[0].name).toBe("Autohaus Nord");
    expect(result.report.columnMapping.name).toBe("Kunde");
    // Next to a column for the site, the client is not its name.
    expect(
      first("Kunde;Standort;VS", "Nord Holding;Filiale Kiel;900.000").rows[0]
        .name,
    ).toBe("Filiale Kiel");
  });

  it("lets another column take over a recognized field", () => {
    const result = parseCsvWithReport(
      "Kunde;Standort;VS\nNord Holding;Filiale Kiel;900.000",
      { name: "Kunde" },
    );
    expect(result.rows[0].name).toBe("Nord Holding");
    expect(
      result.report.columns?.map((c) => [c.name, c.field]).slice(0, 2),
    ).toEqual([
      ["Kunde", "name"],
      ["Standort", null],
    ]);
  });

  it("warns about implausible values but keeps them", () => {
    const result = first(
      "Name;VS;Fahrzeugwert;Anzahl Fahrzeuge",
      "A;4;3.600.000;45",
      "B;900.000;35.000;1.200",
    );
    expect(result.rows[0]).toMatchObject({
      assetValue: 4,
      vehicleValueEur: 3_600_000,
      declaredVehicles: 45,
    });
    expect(result.rows[1].declaredVehicles).toBe(1200);
    expect(messages(result)).toEqual([
      "Implausible value 4 for assetValue",
      "Implausible value 3600000 for vehicleValueEur",
    ]);
    expect(DealershipInputSchema.safeParse(result.rows[0]).success).toBe(true);
  });

  it("drops a value per vehicle the site record cannot hold", () => {
    const result = first("Name;Fahrzeugwert", "A;0", "B;50.000.000");
    for (const r of result.rows) {
      expect(r.vehicleValueEur).toBeUndefined();
      expect(DealershipInputSchema.safeParse(r).success).toBe(true);
    }
    expect(result.report.issues).toHaveLength(2);
  });

  it("reports a vehicle count that is no whole number", () => {
    const result = first("Name;Anzahl Fahrzeuge", "A;12,5", "B;ca. 40");
    expect(result.rows.map((r) => r.declaredVehicles)).toEqual([
      undefined,
      undefined,
    ]);
    expect(result.report.issues).toHaveLength(2);
  });

  it("does not take a yearly limit for the limit per event (UW-13)", () => {
    const result = first("Name;Jahreshöchstentschädigung", "A;5.000.000");
    expect(result.rows[0].productLimitEur).toBeUndefined();
    expect(result.report.columns?.[1]).toMatchObject({
      field: null,
      notice: "annualLimit",
    });
    // The user may still say it applies per event; the hint is then gone.
    const assigned = parseCsvWithReport(
      "Name;Jahreshöchstentschädigung\nA;5.000.000",
      { productLimitEur: "Jahreshöchstentschädigung" },
    );
    expect(assigned.rows[0].productLimitEur).toBe(5_000_000);
    expect(assigned.report.columns?.[1].notice).toBeUndefined();
  });

  it("keeps a deductible in per cent word for word, without an amount", () => {
    const result = first(
      "Name;SB",
      "A;5 %",
      'B;"10 % des Schadens, min. 2.500 €"',
      "C;2.500 €",
      `D;10 % ${"x".repeat(200)}`,
    );
    expect(
      result.rows.map((r) => [r.deductibleEur, r.deductibleText]).slice(0, 3),
    ).toEqual([
      [undefined, "5 %"],
      [undefined, "10 % des Schadens, min. 2.500 €"],
      [2500, undefined],
    ]);
    expect(result.rows[3].deductibleText).toHaveLength(120);
    expect(messages(result)[0]).toBe(
      "Deductible '5 %' kept as text, not used in the net calculation",
    );
  });

  it("reads an Excel percentage cell as a percentage, not as 0.05 €", async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Liste");
    ws.addRow(["Name", "SB"]);
    ws.addRow(["A", 0.05]);
    ws.getCell("B2").numFmt = "0%";
    const xlsx = Buffer.from(await wb.xlsx.writeBuffer());
    const { rows } = await parseXlsxWithReport(xlsx.toString("base64"));
    expect(rows[0]).toMatchObject({ deductibleText: "5 %" });
    expect(rows[0].deductibleEur).toBeUndefined();
  });

  it("names the row a skipped duplicate repeats (QA-8)", () => {
    const result = first(
      "Name;Adresse",
      "A;Weg 1, 01219 Dresden",
      "B;Weg 2, 01219 Dresden",
      "A;Weg 1, 01219 Dresden",
    );
    expect(result.report.issues).toEqual([
      expect.objectContaining({
        row: 4,
        message: "Duplicate of row 2 skipped",
      }),
    ]);
  });

  it("does not bring an image model's answer back as the broker's", () => {
    const result = first(
      "name,siteHailNet,siteAnswerSources",
      "A,yes,underwriter",
      "B,yes,dealer model",
    );
    expect(result.rows[0].siteAnswers).toHaveLength(1);
    expect(result.rows[1].siteAnswers).toBeUndefined();
  });

  it("does not read the portfolio's default as the site's own value", () => {
    const result = first(
      "name,vehicleValueEur,vehicleValueSource",
      "A,25000,portfolio",
      "B,40000,site",
    );
    expect(result.rows.map((r) => r.vehicleValueEur)).toEqual([
      undefined,
      40_000,
    ]);
  });
});

describe("workbooks and headers from the field", () => {
  async function workbook(
    build: (wb: ExcelJS.Workbook) => void,
  ): Promise<string> {
    const wb = new ExcelJS.Workbook();
    build(wb);
    return Buffer.from(await wb.xlsx.writeBuffer()).toString("base64");
  }

  it("names every sheet with locations and reads the one asked for", async () => {
    const file = await workbook((wb) => {
      wb.addWorksheet("Hinweise").addRow(["Stand 2026"]);
      const south = wb.addWorksheet("Süd");
      south.addRow(["Name", "PLZ", "Ort", "VS"]);
      south.addRow(["A", "80331", "München", 1_000_000]);
      const north = wb.addWorksheet("Nord");
      north.addRow(["Name", "PLZ", "Ort"]);
      north.addRow(["B", "20095", "Hamburg"]);
      north.addRow(["C", "24103", "Kiel"]);
    });
    const first = await parseXlsxWithReport(file);
    expect(first.report.sheet).toEqual({
      name: "Süd",
      tables: [
        { name: "Süd", rows: 1 },
        { name: "Nord", rows: 2 },
      ],
    });
    const north = await parseXlsxWithReport(file, {}, undefined, "Nord");
    expect(north.report.sheet?.name).toBe("Nord");
    expect(north.rows.map((r) => r.name)).toEqual(["B", "C"]);
  });

  it("counts an amount in a merged cell once and says so", async () => {
    const file = await workbook((wb) => {
      const ws = wb.addWorksheet("Liste");
      ws.addRow(["Name", "Ort", "Versicherungssumme", "Anzahl Fahrzeuge"]);
      ws.addRow(["A", "Köln", 3_000_000, 90]);
      ws.addRow(["B", null, null, null]);
      ws.addRow(["C", "Bonn", 500_000, 20]);
      for (const range of ["B2:B3", "C2:C3", "D2:D3"]) ws.mergeCells(range);
    });
    const { rows, report } = await parseXlsxWithReport(file);
    expect(rows.map((r) => r.assetValue)).toEqual([
      3_000_000,
      undefined,
      500_000,
    ]);
    expect(rows.map((r) => r.declaredVehicles)).toEqual([90, undefined, 20]);
    // A merged city is meant for every row.
    expect(rows[1].address).toBe("Köln");
    expect(report.issues.map((i) => [i.row, i.message])).toEqual([
      [3, "Merged cell for assetValue counted in row 2 only"],
      [3, "Merged cell for declaredVehicles counted in row 2 only"],
    ]);
  });

  it.each([
    ["Name;Straße;Nr.;PLZ;Ort", "A;Domstr.;12;50667;Köln"],
    ["Name;Straße und Hausnummer;Postleitzahl;Ort", "A;Domstr. 12;50667;Köln"],
    ["Name;Straße / Nr.;PLZ / Ort", "A;Domstr. 12;50667 Köln"],
  ])("reads the full address from %s", (header, row) => {
    const { rows } = parseCsvWithReport(`${header}\n${row}`);
    expect(rows[0]).toMatchObject({
      name: "A",
      address: "Domstr. 12, 50667 Köln",
    });
  });

  it("keeps a leading Nr. column a running number", () => {
    const { rows, report } = parseCsvWithReport(
      "Nr.;Autohaus;Straße;PLZ;Ort;Gesamt-VS\n7;A;Domstr. 12;50667;Köln;1.500.000",
    );
    expect(rows[0]).toMatchObject({
      name: "A",
      address: "Domstr. 12, 50667 Köln",
      assetValue: 1_500_000,
    });
    expect(report.columns?.[0]).toMatchObject({ name: "Nr.", field: null });
  });
});

describe("cells with very long runs of white space", () => {
  // Patterns that can divide the run in every way took minutes on these.
  const blanks = " ".repeat(300_000);

  it("reads them as a header", { timeout: 5_000 }, () => {
    const { rows } = parseCsvWithReport(
      `Name;Adresse;Limit k${blanks}x\nAutohaus A;Weg 1, 01219 Dresden;5`,
    );
    expect(rows).toHaveLength(1);
  });

  it("reads them inside a quoted cell of two lines", { timeout: 5_000 }, () => {
    const { rows } = parseCsvWithReport(
      `Name;Adresse\nAutohaus A;"Weg 1${blanks}x \t\n  01219 Dresden"`,
    );
    expect(rows[0].address).toMatch(/^Weg 1 +x, 01219 Dresden$/);
  });

  it("still finds the unit of a column name with odd spacing", () => {
    const { rows } = parseCsvWithReport(
      "Name;Adresse;Versicherungssumme   in  T€\nAutohaus A;Weg 1, 01219 Dresden;500",
    );
    expect(rows[0].assetValue).toBe(500_000);
  });
});
