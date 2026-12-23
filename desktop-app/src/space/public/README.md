---
title: Vehicle counter for aerial images
emoji: 🚗
colorFrom: gray
colorTo: yellow
sdk: static
app_file: index.html
pinned: false
thumbnail: https://huggingface.co/JanisKre/dealer-vehicles-obb/resolve/main/example.jpg
license: agpl-3.0
short_description: Count vehicles in an aerial image, in your browser
models:
  - JanisKre/dealer-vehicles-obb
tags:
  - vehicle-counting
  - aerial-imagery
  - oriented-object-detection
---

# Vehicle counter for aerial images

Counts vehicles in an aerial image with
[Dealer Vehicles OBB](https://huggingface.co/JanisKre/dealer-vehicles-obb).
The model runs in the browser. The image is not uploaded.

- Made for German state orthophotos: images taken straight down, 10 to 20 cm
  per pixel. The scale has to be right, otherwise the count is wrong.
- The count is an estimate for screening. The model counts slightly too few
  vehicles and misses those under roofs or trees. Accuracy, test method and
  limits are on the model page.
- The first count downloads the model and its runtime (about 55 MB); the
  browser keeps the model for the next visit.

The page is built from the
[source code of Dealership Risk Mapping](https://github.com/JanisKre/DealerShipRiskMappingApp/tree/main/desktop-app/src/space)
and uses the same counting code as the app. Licence: AGPL-3.0 (`LICENSE`);
licences of the bundled packages: `THIRD_PARTY_LICENSES.md`.

Example image: Geoportal Berlin / Digitale farbige TrueOrthophotos 2024,
dl-de/zero-2-0.
