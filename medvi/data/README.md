# Medicine reference data

**Not reviewed by a pharmacist or doctor.** This is a small starter list
(123 brand names, 31 interaction rules) made for a prototype. Empty or missing
results never mean medicines are safe together. Before any real use, replace it
with professionally reviewed, commercially licensed data.

Known simplifications:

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
