# Medicine reference data

**Not reviewed by a pharmacist or doctor.** This is a small starter list
(123 brand names, 31 interaction rules) made for a prototype. Empty or missing
results never mean medicines are safe together. Before any real use, replace it
with professionally reviewed, commercially licensed data.

Known simplifications:

- Plain mineral names (`iron`, `calcium`, `magnesium`) in the starter list are treated as medicines wherever
  they appear, so a lab test called "Serum Iron" can show up as a medicine. Pairs only warn if a rule exists.

- Each brand maps to just one generic. Combiflam and Ultracet also contain
  paracetamol, Augmentin and Clavam also contain clavulanic acid, and Shelcal
  also contains vitamin D3. These ingredients are missing, so the checker can
  miss interactions.
- The brand `rablet` is left out because the one-typo matcher confuses it with
  the ordinary word "tablet".

Severity always comes from these files, never from the AI. Hindi and Telugu risk
text is stored once per rule in `risk_translations`; shared advice translations
are in `default_advice_translations`.

The web app downloads these files from `/data/` when it opens and does all
matching and interaction checks in the browser. Restart or redeploy after editing.

## `brand_map.json`

```json
{
  "brands": {
    "ExampleBrand": { "generic": "example_generic", "classes": ["example_class"] },
    "AnotherBrand": "another_generic"
  }
}
```

## `interactions.json` (placeholders, not medical advice)

```json
{
  "classes": { "example_class": ["example_generic", "other_member"] },
  "interactions": [
    {
      "drug1": "example_class",
      "drug2": "another_generic",
      "severity": "major",
      "risk": "Professionally reviewed risk text.",
      "default_advice": "Professionally reviewed advice text."
    }
  ]
}
```

`medicines: ["first", "second"]` or `pair: ["first", "second"]` may replace
`drug1`/`drug2`. Severity must be `major` or `moderate`. Class names may be
prefixed with `class:`. Class members may be arrays or `{ "members": [...] }`.
Names are compared case-insensitively with punctuation removed. Malformed data
produces an explicit error rather than a false all-clear.

No report, upload, extracted text or AI explanation belongs in this directory.


## Large brand index (`medicine_index.json.gz`)

Built by `scripts/build-medicine-index.mjs` from the open
[Indian Medicine Dataset](https://github.com/junioralive/indian-medicine-dataset) by JuniorAlive
(MIT licence, 2,53,973 products, copyright notice kept below). It maps a brand, or "brand strength",
to its active ingredients, so combination medicines are checked ingredient by ingredient.

- Used **only** for names written as prescription lines (`Tab.`, `Cap.`, `Syp.`, `Inj.`), and to complete the
  ingredient list of brands already in `brand_map.json`. Never for any word in the text.
- A brand whose versions differ (for example Ecosprin 75 vs Ecosprin AV) is left out when versions
  disagree and no strength is written. It then stays "not matched". It is never guessed.
- The dataset gives **no interaction data**. Interactions still come only from `interactions.json`.
- The dataset's own source is not stated in its repository. Check this before any commercial use.

> MIT License. Copyright (c) 2024 JuniorAlive. Permission is hereby granted, free of charge, to any person
> obtaining a copy of this software and associated documentation files, to deal in the Software without
> restriction, subject to including the above copyright notice and this permission notice in all copies or
> substantial portions of the Software. THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND.
