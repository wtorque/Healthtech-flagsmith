# Flagsmith setup for OxicareOS

OxicareOS evaluates every flag on the **backend** with the Flagsmith Node.js SDK
(`@flagsmith/nodejs` 9.5). The browser never talks to Flagsmith and never sees a key. It
receives already-evaluated on/off results from `GET /api/v1/features`.

Until `FLAGSMITH_SERVER_KEY` is set, every flag uses its fallback value (see the table
below). The report-access experiment then shows everyone the control (Variant A) and
records nothing.

## 1. Create the project

1. Sign up at <https://app.flagsmith.com/signup> and create an organisation.
2. Create a project named `OxicareOS`. You get `Development` and `Production` environments.
3. In **Development → SDK Keys**, create a **server-side environment key** (it starts with `ser.`).

## 2. Create the features

Create each feature with **exactly** these IDs (Features → Create Feature):

| Feature ID | Type | Default state | Fallback if Flagsmith is unreachable | Purpose |
|---|---|---|---|---|
| `patient_report_access_experiment` | **Multivariate** | ON | OFF: control, not tracked | A/B experiment (see below) |
| `patient_ai_assistant` | Standard | OFF, then roll out | OFF | Patient AI assistant page |
| `doctor_ai_summary` | Standard | OFF | OFF | AI summary card in the doctor workspace |
| `diagnostic_booking` | Standard | ON | ON | Patients book sample-collection times |
| `pharmacy_ordering` | Standard | ON | ON | Patients request prescribed medicines |
| `symptom_chat` | Standard | ON | OFF | Public symptom check (environment flag, no identity) |
| `symptom_chat_voice` | Standard | ON | OFF | On-device voice input in the symptom check |
| `patient_signup` | Standard | ON | OFF | Patient self sign-up |

### The experiment flag

`patient_report_access_experiment` → **Multivariate**:

- Control value: `A`
- Add a variation with value `B`
- Split: **A 50% / B 50%**
- Leave the flag **enabled**. Turning it **off** stops the experiment: everyone gets
  Variant A and no more events are recorded.

OxicareOS accepts `A`/`B` (or `control`/`treatment`, `traditional`/`guided`) as values.
Any other value is treated as misconfigured, and those users get the control, untracked.

If you also create a **Flagsmith Experiment** on this feature (Experimentation, beta),
OxicareOS honours its enrolment: identities Flagsmith marks as not in the experiment get
the control and are not tracked.

### Optional: gradual rollout of the AI assistant

1. Create a segment `patients`, with rule trait `user_type` = `patient`.
2. Add a segment override on `patient_ai_assistant`: ON for `patients`, then use the
   percentage split (10% → 50% → 100%).

## 3. Configure the backend

In `backend/.env`:

```bash
FLAGSMITH_SERVER_KEY="ser.xxxxxxxxxxxxxxxxxxxx"   # never commit, never expose to the browser
FLAGSMITH_IDENTITY_SALT="<long random string>"    # set once per environment; changing it re-buckets everyone
FLAGSMITH_ENABLE_EVENTS=true                       # mirror exposures/conversions to Flagsmith's events API
# FLAGSMITH_API_URL="http://localhost:8000/api/v1/" # only for self-hosted Flagsmith
```

Restart the backend. `GET /api/v1/features` should now report `"source": "FLAGSMITH"`.

## 4. What Flagsmith receives

| Sent | Example | Notes |
|---|---|---|
| Identity identifier | `sub_3f9c…` | HMAC-SHA256 of the user ID with `FLAGSMITH_IDENTITY_SALT`. Stable per user; not reversible without the salt. |
| `user_type` trait | `patient` | Role only |
| `platform` trait | `web` | Allowlisted values only |
| `experiment_cohort` trait | `real` / `synthetic` | Lets you exclude demo accounts in Flagsmith segments |
| Exposure events | `$flag_exposure` for `patient_report_access_experiment`, value `A`/`B` | Sent when the variant UI is actually on screen |
| Conversion events | `report_access_completed`, `report_access_failed`, … | Metadata: experiment key, version, variant, synthetic flag |

Never sent: names, emails, patient IDs, report names, results, symptoms, or any other
health data. `backend/tests/privacy.test.ts` and `backend/tests/api.test.ts` enforce this.

## 5. Forcing a variant for the demo

The admin **Experiments** page lists each **synthetic** demo account with its Flagsmith
identity. In Flagsmith → **Identities**, open that identifier (it exists after the account
first loads a page). Add an **identity override** on `patient_report_access_experiment`
with value `A` or `B`.

Assignment is sticky. Once a user has a stored assignment, OxicareOS keeps it even if
Flagsmith later says otherwise. Set the override **before** the demo account's first
visit to *My reports*. To reset a demo account, delete its row from
`experiment_assignments` (synthetic accounts only).

## 6. Live verification checklist (run once the key is set)

```bash
cd backend
npm run flagsmith:check          # all 5 features must print OK (source=FLAGSMITH)
npm run db:seed:experiment       # simulated traffic, bucketed by Flagsmith (add `-- --mirror-flagsmith` to also send events)
PORT=5050 npm run dev
```

1. **Flags resolve live.** `flagsmith:check` prints `All 5 features resolve live from Flagsmith.`
2. **Remote switching.** In Flagsmith → Identities, open a demo patient's `sub_…` identity
   (printed by `flagsmith:check`) and set an override on `patient_report_access_experiment`
   to `B`. Re-run `flagsmith:check`: the value changes, with no redeploy. Then sign in as that
   patient → *My reports* shows Variant B. The assignment is sticky after that first visit
   (see §5). To flip an already-assigned demo account, delete its row from
   `experiment_assignments`. For an instant on/off demo, toggle `patient_ai_assistant`: the
   change applies within the 15 s cache TTL.
3. **Events.** Open *My reports* and a report as that patient. Locally, *Experiments →
   Synthetic / demo* shows the exposure and `report_access_completed`. In Flagsmith, the
   identity's events/experiment view receives `$flag_exposure` and `report_access_completed`
   (batched, usually within a minute).
4. **Safe fallback.** Set `FLAGSMITH_SERVER_KEY="ser.invalid"` and restart. Patients get
   Variant A, `tracked: false`, `reason: FLAGSMITH_UNAVAILABLE`, and core features stay on.
   This was verified on 2026-11-28 with both an invalid key (401) and an unreachable API URL.

## 7. Self-hosting instead of Cloud

```bash
curl -o docker-compose.yml https://raw.githubusercontent.com/Flagsmith/flagsmith/main/docker-compose.yml
docker compose up
```

Then set `FLAGSMITH_API_URL=http://localhost:8000/api/v1/` and use that instance's server key.
