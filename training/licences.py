"""Licences and attribution wording of everything a published model or dataset builds on.

release_candidate.py writes these into the model card and the NOTICE file; the
dataset card uses the same table. Wording follows each provider's own note
(WMS capabilities or licence page) as read on 2026-12-08; HB, MV, BY, SN and SL
were checked on the providers' own pages on 2026-12-12, ST on 2026-12-26 (see VERIFIED_FROM).
`verified` is False where the licence was taken from a secondary source and must
be checked on the provider's page before a publication. Not legal advice.

`{year}` is replaced by the year(s) the tiles were fetched (data/tile_meta.csv).
dl-de/by-2-0 requires a note that the data was changed: the tiles are resampled to
0.10 m/px and some are degraded on purpose, so every such row carries one.
"""

from __future__ import annotations

# state: (licence, attribution, licence URL, verified)
IMAGERY = {
    "NW": ("dl-de/zero-2-0", "Geobasis NRW", "https://www.govdata.de/dl-de/zero-2-0", True),
    "BE": ("dl-de/zero-2-0", "Geoportal Berlin / Digitale farbige TrueOrthophotos 2024", "https://www.govdata.de/dl-de/zero-2-0", True),
    "HE": ("dl-de/zero-2-0", "Hessische Verwaltung für Bodenmanagement und Geoinformation (HVBG)", "https://www.govdata.de/dl-de/zero-2-0", True),
    "BW": ("dl-de/by-2-0", "LGL-BW ({year}), dl-de/by-2-0, www.lgl-bw.de (Daten geändert)", "https://www.govdata.de/dl-de/by-2-0", True),
    "BB": ("dl-de/by-2-0", "© GeoBasis-DE/LGB ({year}), dl-de/by-2-0 (Daten geändert)", "https://www.govdata.de/dl-de/by-2-0", True),
    "RP": ("dl-de/by-2-0", "©GeoBasis-DE / LVermGeoRP ({year}), dl-de/by-2-0, www.lvermgeo.rlp.de [Daten bearbeitet]", "https://www.govdata.de/dl-de/by-2-0", True),
    "NI": ("CC BY 4.0", "LGLN ({year}), CC BY 4.0", "https://creativecommons.org/licenses/by/4.0/", True),
    "SH": ("CC BY 4.0", "© GeoBasis-DE/LVermGeo SH/CC BY 4.0", "https://creativecommons.org/licenses/by/4.0/", True),
    "TH": ("CC BY 4.0", "© GDI-Th, CC BY 4.0", "https://creativecommons.org/licenses/by/4.0/", True),
    "HB": ("CC BY 4.0", "© GeoBasis-DE / Landesamt GeoInformation Bremen ({year}), CC BY 4.0", "https://creativecommons.org/licenses/by/4.0/", True),
    "MV": ("CC BY 4.0", "© GeoBasis-DE/M-V {year}, CC BY 4.0", "https://creativecommons.org/licenses/by/4.0/", True),
    "BY": ("CC BY 4.0", "Bayerische Vermessungsverwaltung – www.geodaten.bayern.de, CC BY 4.0", "https://creativecommons.org/licenses/by/4.0/", True),
    "SN": ("dl-de/by-2-0", "© GeoSN ({year}), dl-de/by-2-0 (Daten geändert)", "https://www.govdata.de/dl-de/by-2-0", True),
    "SL": ("dl-de/by-2-0", "© GeoBasis DE/LVGL-SL ({year}), dl-de/by-2-0 (Daten geändert)", "https://www.govdata.de/dl-de/by-2-0", True),
    "ST": ("dl-de/by-2-0", "© GeoBasis-DE / LVermGeo ST ({year}), dl-de/by-2-0 (Daten geändert)", "https://www.govdata.de/dl-de/by-2-0", True),
}

# Where a licence was verified (provider's own page or service metadata, 2026-12-12).
VERIFIED_FROM = {
    "HB": "https://www.geo.bremen.de/sixcms/detail.php?gsid=bremen04.c.15613.de (open data from 9 June 2024, CC BY 4.0; "
    "orthophotos named on https://www.geo.bremen.de/produkte/luftbildprodukte-11703)",
    "MV": "WMS capabilities of https://www.geodaten-mv.de/dienste/adv_dop (AccessConstraints: CC BY 4.0, "
    "© GeoBasis-DE/M-V <year of the last data delivery>)",
    "BY": "https://www.geodaten.bayern.de/odd/m/3/html/nutzungsbedingungen.html and "
    "https://www.ldbv.bayern.de/produkte/nutzungsrechte_kosten/kosten.html (OpenData products: CC BY 4.0)",
    "SN": "http://www.landesvermessung.sachsen.de/allgemeine-nutzungsbedingungen-8954.html, linked from the WMS "
    "capabilities (dl-de/by-2-0, source note GeoSN)",
    "SL": "https://geoportal.saarland.de/app-article/geobasisdatenuebersicht/ (DOP20: dl-de/by-2-0, "
    "© GeoBasis DE/LVGL-SL (Jahr))",
    "ST": "https://www.lvermgeo.sachsen-anhalt.de/datei/anzeigen/id/3567,501/nutzungsbedingungen_b.pdf (version 5.0, section 2: "
    "open data under dl-de/by-2-0, provider to be named © GeoBasis-DE / LVermGeo ST; read on 2026-12-26)",
}

# Everything a model can inherit through its start weights or training data.
# research_only: may not go into a model published under an open licence.
SOURCES = {
    "state-dop": {"name": "German state orthophotos (DOP)", "licence": "per state, see the imagery table", "research_only": False},
    "osm-sites": {"name": "Site list from OpenStreetMap", "licence": "ODbL 1.0, © OpenStreetMap contributors", "research_only": False},
    "dota-pretraining": {
        "name": "Ultralytics YOLO OBB start weights, pretrained on DOTA v1",
        "licence": "weights AGPL-3.0 (Ultralytics); DOTA images and annotations: academic use only",
        "research_only": False,  # Ultralytics reads DOTA's terms as binding the dataset, not trained weights: a grey area, stated in the card
    },
    # Sites and corrections taken from the app (harvest_app.py). Not a licence question: they are
    # customers' sites, so a model that saw them, or descends from one that did, stays private.
    "app-corrections": {"name": "Vehicle corrections made in the app", "licence": "private, never published", "research_only": False, "private": True},
    "dlr-3k": {"name": "DLR 3K Munich Vehicle (DLR-MVDA)", "licence": "no licence stated by DLR; research use only", "research_only": True},
}

# Training-data labels written into manifests (export.py) → source keys above.
LABEL_TO_SOURCE = {
    "Dealership orthophoto tiles (state DOPs)": "state-dop",
    "DLR 3K Munich Vehicle": "dlr-3k",
}


# Stands in for a year nobody recorded; hub_publish.py verify refuses a NOTICE with it.
MISSING_YEAR = "year of retrieval"


def attribution(state: str, years: set[str] | None = None) -> str:
    _, text, _, _ = IMAGERY[state]
    return text.replace("{year}", "/".join(sorted(years)) if years else MISSING_YEAR)


def private(sources: list[str]) -> list[str]:
    return [s for s in sources if SOURCES.get(s, {}).get("private")]


def research_only(sources: list[str]) -> list[str]:
    return [s for s in sources if SOURCES.get(s, {}).get("research_only")]
