# OjasFit team rules

Read this first. These are the owner's decisions; no skill or best practice overrides them.

**Product.** OjasFit is an athletic bodyweight coach for the Indian mass market, not aimed at one age
group. React + Vite PWA at https://ojasfit.co.in, going to Google Play as a Trusted Web Activity.
Everything in English and Hindi: every new string needs both (`src/lib/i18n.js`).

**Decided**
- v1 launches free. No paywall, prices or "Plus" wording in the app (`PAYMENTS.mode = 'free'`).
- Sign-in by email is required before the first workout; name and mobile number are asked once.
- Indigo and coral palette. Names: Peaks with Base Camp / Ridge / Summit, and Tatva drills.
- Default sessions 45 to 60 minutes (beginners 30). Six skill ladders with a goal per rung.
- Feedback after a workout must visibly change the next one. After training, Today shows that day's
  summary; later days show their planned workouts.
- Photos are the owner's own model. They must never be cropped, off-centre, or change size or
  brightness between frames.

**Limits**
- Free tools and services only.
- Original work: never copy Freeletics or any other app's names, workouts, text or design.
- No invented reviews, user counts, results or endorsements, anywhere. No medical or guaranteed
  weight-loss claims.
- Collect no new personal data and add no trackers without the owner's approval; the privacy policy
  and Play data-safety answers must stay true.
- Never change `src/config.js` FIREBASE, `firestore.rules`, `public/.well-known/assetlinks.json`,
  the package id, or anything that could lose saved progress, without flagging it to the lead.
- This repository is public. Business strategy, pricing plans and personal details do not go in it.
- Never post, email, publish, merge or push. The lead does that with the owner's approval.

**Done means** `npm test` and `npm run build` pass, the change was seen working in a browser at 360 and
390 px wide, in English and Hindi, and claims are backed by what was actually observed.
