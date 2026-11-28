# Flagsmith: complete guide (Hinglish)

## 1. Flagsmith kya hai

Flagsmith ek **open source feature flag aur remote config platform** hai.

**Feature flag** ek on/off switch hai jo code ke bahar, dashboard se control hota hai. Code deploy ho jata hai, lekin feature tabhi dikhta hai jab aap flag ON karte ho.

```js
if (flagsmith.hasFeature('new_checkout')) {
  showNewCheckout();
} else {
  showOldCheckout();
}
```

**Remote config** matlab flag ke saath ek value bhi (text, number, JSON). Example: `banner_text = "Diwali Sale"`. Dashboard se badlo, redeploy nahi karna padta.

### Kis kaam aata hai

| Use case | Matlab |
|---|---|
| Deploy aur release alag | Code production me hai, feature band hai |
| Kill switch | Feature me bug aaya to turant OFF, rollback nahi |
| Gradual rollout | Pehle 5% users, phir 50%, phir 100% |
| Beta access | Sirf selected users ya group ko feature |
| A/B testing | Alag users ko alag variant |
| Environment control | Dev me ON, Production me OFF |
| Trunk-based development | Adhura code bhi main branch me, flag ke peeche |

## 2. Core concepts

Hierarchy: **Organisation → Project → Environment**

| Concept | Matlab |
|---|---|
| Organisation | Aapki company ya team |
| Project | Ek application. Flags project level par bante hain |
| Environment | Development, Production waghera. Har environment me flag ki state aur value alag |
| Feature / Flag | `enabled` (true/false) + optional value |
| Identity | Ek specific user, unique identifier se |
| Trait | User ki property: `plan=premium`, `country=IN`, `age=21` |
| Segment | Traits par based user group, jaise "premium users from India" |
| Segment override | Us group ke liye flag ki alag state ya value |
| Identity override | Sirf ek user ke liye alag state ya value |
| Multivariate flag | Ek flag ke kai values, percentage split ke saath (A/B test) |

**Priority (upar wala jeetega):**

1. Identity override
2. Segment override
3. Environment default

Multivariate flag me percentage split identity ke hisaab se lagta hai, isliye usko test karne ke liye identity chahiye.

## 3. Kaise kaam karta hai

```
Dashboard (aap flag toggle karte ho)
        |
        v
Flagsmith API  (database: PostgreSQL)
        |
        v
SDK (aapki app me)  -->  flag check  -->  feature dikhao ya chhupao
```

Do tarah ki keys hoti hain:

| Key | Kahan use hoti hai | Secret? |
|---|---|---|
| Client-side Environment Key | Browser, mobile app | Nahi, public ho sakti hai |
| Server-side Environment Key (`ser.` se shuru) | Backend | **Haan, kabhi expose ya commit mat karo** |

## 4. Setup

### Option A: Cloud (sabse fast)

1. https://app.flagsmith.com/signup par account banao.
2. Organisation aur Project banao. Development aur Production environments milte hain.
3. **Features → Create Feature**. ID do, jaise `new_checkout`, aur ON/OFF set karo.
4. Environment ke **SDK Keys** section se key copy karo.
5. App me SDK lagao (section 5).

### Option B: Self-host (Docker)

Docker installed aur chalu hona chahiye.

```bash
curl -o docker-compose.yml https://raw.githubusercontent.com/Flagsmith/flagsmith/main/docker-compose.yml
docker compose -f docker-compose.yml up
```

- Dashboard: `http://localhost:8000`
- API URL: `http://localhost:8000/api/v1/`
- Pehli baar "Welcome to Flagsmith" screen par **Get Started** dabao. Isse admin account aur pehli organisation banti hai.
- Extra superuser: `docker compose exec flagsmith flagsmith createsuperuser`

Self-host me har SDK ko apna API URL dena zaroori hai, warna wo cloud se baat karega.

## 5. Code me use kaise kare

### JavaScript (browser)

```bash
npm i @flagsmith/flagsmith
```

```js
import flagsmith from '@flagsmith/flagsmith';

await flagsmith.init({
  environmentID: 'CLIENT_SIDE_ENVIRONMENT_KEY',
  // api: 'http://localhost:8000/api/v1/',   // sirf self-host ke liye
  cacheFlags: true,
  defaultFlags: { new_checkout: { enabled: false } },
  onChange: () => {
    const on = flagsmith.hasFeature('new_checkout');   // true / false
    const text = flagsmith.getValue('banner_text');    // value
    console.log(on, text);
  },
});

// login ke baad user identify karo
await flagsmith.identify('user_123', { plan: 'premium', country: 'IN' });

// logout par
await flagsmith.logout();
```

React Native ke liye package `@flagsmith/react-native` hai.

### React

```jsx
import flagsmith from '@flagsmith/flagsmith';
import { FlagsmithProvider, useFlags } from '@flagsmith/flagsmith/react';

export default function Root() {
  return (
    <FlagsmithProvider
      flagsmith={flagsmith}
      options={{ environmentID: 'CLIENT_SIDE_ENVIRONMENT_KEY' }}
    >
      <App />
    </FlagsmithProvider>
  );
}

function App() {
  const flags = useFlags(['new_checkout', 'banner_text']);

  return (
    <>
      <h1>{flags.banner_text.value}</h1>
      {flags.new_checkout.enabled ? <NewCheckout /> : <OldCheckout />}
    </>
  );
}
```

`NewCheckout` aur `OldCheckout` aapke apne components hain. Aur hooks: `useFlagsmith()` (instance, `identify`, `logout`) aur `useFlagsmithLoading()`.

### Node.js (backend)

Node 18+ chahiye. Purana package `flagsmith-nodejs` deprecated hai.

```bash
npm install @flagsmith/nodejs
```

```js
import { Flagsmith } from '@flagsmith/nodejs';

const flagsmith = new Flagsmith({
  environmentKey: process.env.FLAGSMITH_SERVER_KEY,
  // apiUrl: 'http://localhost:8000/api/v1/',
  defaultFlagHandler: () => ({ enabled: false, isDefault: true, value: null }),
});

// environment level flags
const flags = await flagsmith.getEnvironmentFlags();
const on = flags.isFeatureEnabled('new_checkout');
const text = flags.getFeatureValue('banner_text');

// specific user ke flags
const userFlags = await flagsmith.getIdentityFlags('user_123', { plan: 'premium' });
userFlags.isFeatureEnabled('new_checkout');

// app band karte waqt
await flagsmith.close();
```

### Python (backend)

```bash
pip install flagsmith
```

```python
import os
from flagsmith import Flagsmith
from flagsmith.models import DefaultFlag

def default_flag(feature_name: str) -> DefaultFlag:
    return DefaultFlag(enabled=False, value=None)

flagsmith = Flagsmith(
    environment_key=os.environ["FLAGSMITH_SERVER_KEY"],
    # api_url="http://localhost:8000/api/v1/",
    default_flag_handler=default_flag,
)

flags = flagsmith.get_environment_flags()
flags.is_feature_enabled("new_checkout")
flags.get_feature_value("banner_text")

user_flags = flagsmith.get_identity_flags(
    identifier="user_123",
    traits={"plan": "premium"},
)
user_flags.is_feature_enabled("new_checkout")
```

### REST API (bina SDK)

```bash
# environment ke saare flags
curl https://edge.api.flagsmith.com/api/v1/flags/ \
  -H "X-Environment-Key: YOUR_ENVIRONMENT_KEY"

# user identify karke uske flags
curl -X POST https://edge.api.flagsmith.com/api/v1/identities/ \
  -H "X-Environment-Key: YOUR_ENVIRONMENT_KEY" \
  -H "Content-Type: application/json" \
  -d '{"identifier":"user_123","traits":[{"trait_key":"plan","trait_value":"premium"}]}'
```

Java, .NET, Go, Ruby, PHP, Rust, Android, iOS aur Flutter ke SDK bhi hain.

## 6. Remote vs Local evaluation (server-side)

| | Remote (default) | Local |
|---|---|---|
| Flag kahan calculate hota hai | Flagsmith server par | Aapke server ke andar |
| Network | Har flags call par request | Background me polling (default 60 sec) |
| Speed | Slow | Fast |
| Change kab dikhega | Turant | Agle refresh par |
| Key | Server-side key | Server-side key zaroori |
| Limitation | Latency | Server par saved traits use nahi hote, traits aapko khud pass karne padte hain |

Enable: Python me `enable_local_evaluation=True`, Node me `enableLocalEvaluation: true`.

## 7. Practical example: gradual rollout

1. Flag `new_checkout` banao aur default **OFF** rakho.
2. Segment `beta_users` banao, rule: `plan = premium`.
3. Flag me segment override add karo: `beta_users` ke liye **ON**.
4. App me login ke baad `identify` karo aur trait `plan` bhejo.
5. Test karo. Sab sahi ho to segment rule me percentage split se rollout badhao (10% → 50%).
6. Aakhir me default **ON** karo.
7. Code se purana path aur flag dono hata do.

## 8. Best practices

- Flag ke naam saaf rakho: `checkout_new_ui`, na ki `test1`.
- Hamesha default value do, taaki Flagsmith down ho to app crash na ho.
- Server-side key ko environment variable me rakho. Git me commit mat karo.
- Client-side flags aur traits user dekh aur badal sakta hai. **Security ya permission check sirf flag ke bharose browser me mat karo.** Backend par verify karo.
- Flags ya traits me secrets ya sensitive data mat daalo.
- Purane flags delete karte raho, warna technical debt banta hai.
- Test dono state me karo: flag ON aur OFF.

## 9. Aur features

- Flag analytics (kaunsa flag kitna use ho raha hai)
- Audit logs, roles aur permissions
- Scheduled changes aur change requests / approvals (plan par depend karta hai)
- Webhooks aur integrations (Slack, Datadog, Segment waghera)
- Terraform provider aur CLI
- Edge Proxy (apne infra ke paas flags serve karne ke liye)
- OpenFeature providers
- Experimentation (beta)

## 10. Pricing aur license

- Zyadatar code open source hai, **BSD-3-Clause** license. Kuch repos MIT hain.
- Self-hosted open source build free hai.
- Enterprise governance features ke liye paid Enterprise license chahiye.
- Hosting options: Cloud, Private Cloud, Self-hosted.
- Plans aur limits badalte rehte hain: https://www.flagsmith.com/pricing

## 11. Source code (GitHub)

Repo: https://github.com/Flagsmith/flagsmith

```bash
git clone https://github.com/Flagsmith/flagsmith.git
```

Mukhya tech stack: backend **Django (Python)**, dashboard **React**, database **PostgreSQL**. Main folders `api/` (backend), `frontend/` (dashboard) aur `docs/` hain.

## 12. Alternatives

| Tool | Short note |
|---|---|
| LaunchDarkly | Popular commercial SaaS |
| Unleash | Open source feature flags |
| GrowthBook | Open source, A/B testing par focus |
| PostHog | Analytics ke saath feature flags |
| Flagsmith | Open source, flags + remote config, self-host ya cloud |

## 13. Links

- Docs: https://docs.flagsmith.com
- Server-side SDKs: https://docs.flagsmith.com/integrating-with-flagsmith/sdks/server-side
- JavaScript SDK: https://docs.flagsmith.com/integrating-with-flagsmith/sdks/client-side-sdks/javascript
- Docker hosting: https://docs.flagsmith.com/deployment-self-hosting/hosting-guides/docker
