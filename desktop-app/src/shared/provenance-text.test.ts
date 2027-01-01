import { describe, expect, it } from "vitest";
import {
  evidenceText,
  hasProvenanceText,
  limitationText,
  provenanceText,
} from "./provenance-text";

/** French numbers are grouped with a narrow no-break space. */
const spaced = (text: string): string => text.replace(/[\u202f\u00a0]/g, " ");

describe("provenanceText", () => {
  it("words the boundary cascade's account without its stage number (VB-2)", () => {
    const stored = "stage 1: parcel at the point, 5668 m² with 25 vehicles";
    expect(provenanceText(stored, "de")).toBe(
      "Grenzermittlung: Flurstück am Punkt, 5.668 m², Fahrzeuge darauf: 25",
    );
    expect(spaced(provenanceText(stored, "fr"))).toBe(
      "Détermination de la limite : parcelle au point, 5 668 m², véhicules dessus : 25",
    );
    expect(provenanceText(stored, "en")).toBe(
      "Boundary: parcel at the point, 5,668 m², vehicles on it: 25",
    );
  });

  it("words every note of a joined stage reason", () => {
    expect(
      provenanceText(
        "stage 1: the point lies on a road parcel; the plot beside it (12 vehicles) + 3 adjacent parcel(s) (1 enclosed), 8200 m² with 40 vehicles; 2 building(s) across the parcel line kept whole; in doubt: 1200 m² left out at 35% (borderOfParcel +1.1, addressOther −0.5)",
        "de",
      ),
    ).toBe(
      "Grenzermittlung: der Punkt liegt auf einem Straßenflurstück; das Flurstück daneben (12 Fahrzeuge) mit Nachbarflurstücken (3, davon 1 umschlossen), 8.200 m², Fahrzeuge darauf: 40; Gebäude über der Flurstücksgrenze ganz einbezogen: 2; fraglich: 1.200 m² weggelassen (Zugehörigkeit 35 %; gemeinsame Grenze +1,1, andere Adresse −0,5)",
    );
  });

  it("words the image line without the selection code", () => {
    const stored =
      "Vehicles counted on DOP20 Bayern (2026-05-23, 0.2 m, z19; selection: only-option)";
    expect(provenanceText(stored, "de")).toBe(
      "Fahrzeuge gezählt auf DOP20 Bayern (Aufnahme 23.05.2026, Auflösung 0,2 m, einzige geeignete Bildquelle)",
    );
    expect(provenanceText(stored, "fr")).toBe(
      "Véhicules comptés sur DOP20 Bayern (prise de vue 23/05/2026, résolution 0,2 m, seule source d’image adaptée)",
    );
  });

  it("names the sources tried before the one counted on", () => {
    const stored =
      "Vehicles counted on Esri World Imagery (Vivid Advanced) (2025-06-18, 0.5 m, z19; selection: no-sharp-source)" +
      '; own source "Amt "A"" has no image at this location (not reachable)' +
      '; tried first: "DOP20 Baden-Württemberg" (blank tile, outside its coverage), "DOP20 Baden-Württemberg" second endpoint (image incomplete here)';
    expect(provenanceText(stored, "de")).toBe(
      "Fahrzeuge gezählt auf Esri World Imagery (Vivid Advanced) (Aufnahme 18.06.2025, Auflösung 0,5 m, keine ausreichend scharfe Quelle)" +
        '; die eigene Quelle „Amt "A"“ hat hier kein Bild (nicht erreichbar)' +
        "; zuerst versucht: DOP20 Baden-Württemberg (leeres Bild, außerhalb der Abdeckung), DOP20 Baden-Württemberg, zweiter Zugang (Bild hier unvollständig)",
    );
    expect(provenanceText(stored, "fr")).toMatch(
      / ; essayé d’abord : DOP20 Baden-Württemberg \(image vide, hors de la couverture\), DOP20 Baden-Württemberg, second accès \(image incomplète ici\)$/,
    );
  });

  it("names blank tiles of a state service and a missing part of the image", () => {
    const stored =
      "Vehicles counted on DOP20 Bayern (unknown capture date, 0.2 m, z19; selection: undated-state)" +
      '; tried first: "DOP20 Baden-Württemberg" (blank tiles)';
    expect(provenanceText(stored, "de")).toBe(
      "Fahrzeuge gezählt auf DOP20 Bayern (Aufnahmedatum unbekannt, Auflösung 0,2 m, amtliches Luftbild ohne bekanntes Datum, keine datierte Quelle ist scharf genug)" +
        "; zuerst versucht: DOP20 Baden-Württemberg (leere Kacheln)",
    );
    expect(provenanceText(stored, "fr")).toContain("(tuiles vides)");
    const missing =
      "48 of 120 image tiles missing (40 % of the image); the vehicle count is likely too low where the image is missing";
    expect(provenanceText(missing, "de")).toBe(
      "40 % des Bildes fehlen (48 von 120 Kacheln); wo das Bild fehlt, ist die Fahrzeugzahl wahrscheinlich zu niedrig",
    );
    expect(provenanceText(missing, "fr")).toMatch(/^40 % de l’image manquent/);
  });

  it("names sources in words, not by code (UW-10)", () => {
    expect(provenanceText("MANUAL", "de")).toBe("Manuell gezeichnet");
    expect(provenanceText("Postcode hail zones", "de")).toBe("PLZ-Hagelzonen");
    expect(provenanceText("dealer_vehicles ONNX", "de")).toBe(
      "Fahrzeugerkennung (lokales Erkennungsmodell)",
    );
    expect(provenanceText("my_model ONNX", "fr")).toBe(
      "Détection des véhicules (modèle local « my_model »)",
    );
  });

  it("translates both parts of a method with an anchor or a roof mask", () => {
    expect(
      provenanceText(
        "cascade stage 1: cadastral parcels of the site (site model); anchor: official house coordinate (ALKIS Sachsen)",
        "de",
      ),
    ).toBe(
      "Flurstücke des Betriebsgeländes (Standortmodell); Ankerpunkt: amtliche Hauskoordinate (ALKIS Sachsen)",
    );
    expect(
      provenanceText(
        "sliding-window oriented aerial vehicle detection at 0.1 m/px, hard NMS, base confidence 0.35, roof mask (OSM buildings + BKG buildings)",
        "de",
      ),
    ).toBe(
      "Fahrzeuge im Luftbild erkannt; das Bild wird dafür auf 0,1 m pro Pixel umgerechnet; Dächer ausgenommen (OSM-Gebäude + BKG-Gebäude)",
    );
  });

  it("translates a list of roof sources, also a long malformed one in no time", () => {
    expect(
      provenanceText("OSM buildings + ALKIS buildings Sachsen-Anhalt", "de"),
    ).toBe("OSM-Gebäude + ALKIS-Gebäude Sachsen-Anhalt");
    // Exponential backtracking before: 40 repetitions never came back.
    const malformed = `OSM buildings${" + ALKIS buildings a".repeat(40)} + `;
    expect(provenanceText(malformed, "de")).toBe(malformed);
  });

  it("translates the NatCat sentence, the older German one included (AK-19)", () => {
    const provider = "Munich Re Location Risk Intelligence";
    expect(
      provenanceText(
        "munichre-lri provides hazard classes/scores only; without frequency or loss data the EAL remains a screening model",
        "de",
      ),
    ).toBe(
      `${provider} liefert nur Hazard-Klassen/Scores; die EAL bleibt ohne Frequenz- oder Verlustdaten ein Screening-Modell`,
    );
    expect(
      provenanceText(
        "munichre-lri liefert Hazard-Klassen/Scores; die EAL bleibt ohne Frequenz- oder Verlustdaten ein Screening-Modell",
        "en",
      ),
    ).toBe(
      `${provider} provides hazard classes/scores only; without frequency or loss data the EAL remains a screening model`,
    );
    expect(
      provenanceText(
        "Selected hail source munichre-lri failed (Munich Re Location Risk Intelligence request failed (503)); the screening model scored hail instead",
        "de",
      ),
    ).toContain(`${provider} ist ausgefallen (Anfrage fehlgeschlagen (503))`);
  });

  it("shows an unknown line as stored, and the unknown part of a joined one", () => {
    const old = "Parcel may include neighbouring land";
    expect(provenanceText(old, "de")).toBe(old);
    expect(hasProvenanceText(old)).toBe(false);
    expect(provenanceText(`stage 1: ${old}; parcel union failed`, "de")).toBe(
      `Grenzermittlung: ${old}; die Flurstücke ließen sich nicht zusammenfassen`,
    );
  });
});

describe("lines around the stored text", () => {
  it("says when a doubted boundary was confirmed afterwards", () => {
    const line = "Boundary sources do not sufficiently agree";
    expect(limitationText({}, line, "de")).toBe(
      "Grenzquellen stimmen nicht ausreichend überein",
    );
    expect(
      limitationText({ boundary: { source: "manual" } } as never, line, "de"),
    ).toContain("danach von Hand bestätigt");
  });

  it("marks a fallback in the language", () => {
    expect(
      evidenceText(
        {
          source: "SYNTHETIC",
          method: "synthetic radius fallback",
          fallbackUsed: true,
        },
        "de",
      ),
    ).toBe(
      "Geschätzte Grenze (Kreis): Geschätzte Grenze (Kreis um den Adresspunkt) · Ersatzverfahren",
    );
  });
});
